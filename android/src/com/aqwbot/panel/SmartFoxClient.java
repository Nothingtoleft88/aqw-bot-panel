package com.aqwbot.panel;

import java.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.Inflater;
import org.json.JSONObject;

public final class SmartFoxClient {
    public interface Listener {
        void onApiOk();
        void onRndK();
        void onApiKo();
        void onJoinOk(int roomId);
        void onXt(String cmd, String roomId, String[] args, String raw);
        void onJson(JSONObject json);
        void onError(Exception e);
        void onClose(boolean byCaller);
        default void onTx(String packet) {}
    }

    private static final int MAX_FRAME_BYTES = 4 * 1024 * 1024;
    private static final Pattern SYSTEM_BODY = Pattern.compile("^<msg\\s+[^>]*\\bt=['\"]sys['\"][^>]*>\\s*<body\\s+([^>]*)>");
    private static final Pattern ACTION = Pattern.compile("(?:^|\\s)action=['\"]([^'\"]+)['\"]");
    private static final String ZONE = "zone_master";
    private static final String VERSION = "157";
    private static final String GAME_VERSION = "5.31";
    private static final String NICK_PREFIX = "SPIDER#0001";
    private static final Pattern ROOM_ID_RE = Pattern.compile("(?:^|\\s)r=['\"](\\d+)['\"]");

    private final String host;
    private final int port;
    private final Listener listener;
    private final Socket socket = new Socket();
    private volatile OutputStream out;
    private final CompletableFuture<Boolean> versionResponse = new CompletableFuture<>();
    private final CompletableFuture<String> loginResponse = new CompletableFuture<>();
    private final CompletableFuture<Integer> initialRoom = new CompletableFuture<>();
    private volatile boolean versionRequested;
    private volatile long loginAfterBatch = Long.MAX_VALUE;
    private volatile long firstJoinAfterBatch = Long.MAX_VALUE;
    private volatile long readBatch;
    private long frameBatch;
    private boolean connectStarted;
    private volatile boolean connected = false;
    public volatile boolean loggedIn = false;
    private volatile boolean closedByCaller = false;

    public SmartFoxClient(String host, int port, Listener listener) {
        this.host = host;
        this.port = port;
        this.listener = listener;
    }

    public boolean isConnected() { return connected && !socket.isClosed(); }

    public void connect() throws Exception {
        synchronized (this) {
            if (connectStarted || closedByCaller) throw new IllegalStateException("Socket sudah dipakai atau ditutup.");
            connectStarted = true;
        }
        try {
            socket.connect(new InetSocketAddress(host, port), 15000);
            socket.setKeepAlive(true);
            socket.setTcpNoDelay(true);
            out = socket.getOutputStream();
            connected = true;
            if (closedByCaller || socket.isClosed()) throw new java.io.IOException("Socket ditutup.");
            versionRequested = true;
            if (!sendRaw("<msg t='sys'><body action='verChk' r='0'><ver v='" + VERSION + "' /></body></msg>")) {
                throw new java.io.IOException("Gagal mengirim verChk.");
            }
            Thread readThread = new Thread(this::readLoop, "sfs-rx-" + host);
            readThread.setDaemon(true);
            readThread.start();
        } catch (Exception error) {
            destroy();
            throw error;
        }
    }

    public String authenticate(String username, String token, String fallbackUserId) throws Exception {
        if (token == null || token.trim().isEmpty()) throw new java.io.IOException("Token login AQW kosong.");
        if (!await(versionResponse, 15, "versi SmartFox")) throw new java.io.IOException("Server menolak versi client (apiKO).");
        loginAfterBatch = readBatch;
        if (!sendLogin(username, token)) throw new java.io.IOException("Gagal mengirim login SmartFox.");
        String id = await(loginResponse, 15, "loginResponse");
        if (id.isEmpty()) id = fallbackUserId;
        if (id == null || !id.matches("[1-9][0-9]*")) throw new java.io.IOException("User ID AQW tidak valid.");
        if (!isConnected()) throw new java.io.IOException("Socket terputus saat login.");
        loggedIn = true;
        return id;
    }

    public int firstJoin() throws Exception {
        if (!loggedIn) throw new java.io.IOException("Login SmartFox belum selesai.");
        firstJoinAfterBatch = readBatch;
        if (!sendXtChecked("firstJoin", 1)) throw new java.io.IOException("Gagal mengirim firstJoin.");
        return await(initialRoom, 10, "room awal");
    }

    long receivedBatch() { return readBatch; }

    boolean frameAfter(long batch) { return frameBatch > batch; }

    static <T> T await(CompletableFuture<T> result, int seconds, String response) throws Exception {
        try {
            return result.get(seconds, TimeUnit.SECONDS);
        } catch (java.util.concurrent.TimeoutException e) {
            throw new java.io.IOException("Timeout menunggu " + response + ".", e);
        } catch (ExecutionException e) {
            if (e.getCause() instanceof Exception) throw (Exception) e.getCause();
            throw e;
        }
    }

    public synchronized boolean sendRaw(String msg) {
        if (!isConnected() || out == null) return false;
        try {
            if (!msg.contains("<pword>")) listener.onTx(msg);
            String frame = msg.endsWith("\0") ? msg : (msg + "\0");
            out.write(frame.getBytes(StandardCharsets.UTF_8));
            out.flush();
            return true;
        } catch (Exception e) {
            closeSocket(e);
            return false;
        }
    }

    public String sendXt(String cmd, int roomId, Object... args) {
        String packet = buildXt(cmd, roomId, args);
        sendRaw(packet);
        return packet;
    }

    public boolean sendXtChecked(String cmd, int roomId, Object... args) {
        return sendRaw(buildXt(cmd, roomId, args));
    }

    private static String buildXt(String cmd, int roomId, Object... args) {
        StringBuilder sb = new StringBuilder();
        sb.append("%xt%zm%").append(cmd).append('%').append(roomId).append('%');
        if (args != null && args.length > 0) {
            for (Object a : args) sb.append(String.valueOf(a)).append('%');
        }
        return sb.toString();
    }

    private boolean sendLogin(String username, String token) {
        String nick = NICK_PREFIX + "~" + username + "~" + GAME_VERSION;
        return sendRaw("<msg t='sys'><body action='login' r='0'><login z='" + ZONE + "'><nick><![CDATA["
            + escapeCdata(nick) + "]]></nick><pword><![CDATA[" + escapeCdata(token) + "]]></pword></login></body></msg>");
    }

    public void destroy() {
        closedByCaller = true;
        closeSocket(new java.io.IOException("Socket ditutup."));
    }

    private void closeSocket(Exception error) {
        connected = false;
        loggedIn = false;
        try { socket.close(); } catch (java.io.IOException ignored) {}
        versionResponse.completeExceptionally(error);
        loginResponse.completeExceptionally(error);
        initialRoom.completeExceptionally(error);
    }

    private void readLoop() {
        ByteArrayOutputStream frameBuf = new ByteArrayOutputStream(4096);
        byte[] chunk = new byte[8192];
        try {
            InputStream in = socket.getInputStream();
            int n;
            while (isConnected() && (n = in.read(chunk)) != -1) {
                long batch = ++readBatch;
                for (int i = 0; i < n && isConnected(); i++) {
                    byte b = chunk[i];
                    if (b == 0) {
                        if (frameBuf.size() > 0) {
                            String frame = new String(frameBuf.toByteArray(), StandardCharsets.UTF_8).trim();
                            frameBuf.reset();
                            if (!frame.isEmpty()) dispatchFrame(frame, 0);
                        }
                    } else {
                        if (frameBuf.size() == 0) frameBatch = batch;
                        if (frameBuf.size() >= MAX_FRAME_BYTES) throw new java.io.IOException("Frame SmartFox terlalu besar.");
                        frameBuf.write(b);
                    }
                }
            }
        } catch (Exception e) {
            closeSocket(e);
            if (!closedByCaller) listener.onError(e);
        } finally {
            closeSocket(new java.io.IOException("Socket SmartFox terputus."));
            listener.onClose(closedByCaller);
        }
    }

    private void dispatchFrame(String frame, int depth) {
        if (depth == 0 && frame.length() > 4 && frame.charAt(0) == 'Z') {
            String inflated = tryInflate(frame.substring(1));
            if (inflated != null && !inflated.isEmpty()) {
                dispatchFrame(inflated, depth + 1);
                return;
            }
        }
        if (frame.startsWith("<")) {
            Matcher body = SYSTEM_BODY.matcher(frame);
            if (!body.find()) return;
            Matcher action = ACTION.matcher(body.group(1));
            if (!action.find()) return;
            if ("apiOK".equals(action.group(1)) && versionRequested) {
                versionResponse.complete(true);
                listener.onApiOk();
            } else if ("rndK".equals(action.group(1)) && versionRequested) {
                versionResponse.complete(true);
                listener.onRndK();
            } else if ("apiKO".equals(action.group(1)) && versionRequested) {
                versionResponse.complete(false);
                listener.onApiKo();
            } else if ("joinOK".equals(action.group(1)) && frameAfter(firstJoinAfterBatch)) {
                Matcher room = ROOM_ID_RE.matcher(body.group(1));
                if (room.find()) {
                    try {
                        int joined = Integer.parseInt(room.group(1));
                        if (joined > 0 && initialRoom.complete(joined)) listener.onJoinOk(joined);
                    } catch (NumberFormatException ignored) {}
                }
            }
            return;
        }
        if (frame.startsWith("%xt%")) {
            String[] parts = frame.split("%", -1);
            if (parts.length >= 4) {
                String cmd = parts[2];
                String rid = parts[3];
                int end = parts.length;
                if (end > 4 && parts[end - 1].isEmpty()) end--;
                String[] args = Arrays.copyOfRange(parts, 4, Math.max(4, end));
                if ("loginResponse".equals(cmd)) {
                    if (frameAfter(loginAfterBatch) && args.length > 0) {
                        if ("true".equals(args[0]) || "1".equals(args[0])) {
                            String id = args.length > 1 && args[1].matches("[1-9][0-9]*") ? args[1] : "";
                            loginResponse.complete(id);
                        } else if ("false".equals(args[0]) || "0".equals(args[0])) {
                            loginResponse.completeExceptionally(new java.io.IOException("loginResponse ditolak server."));
                        }
                    }
                } else if (frameAfter(firstJoinAfterBatch)) {
                    listener.onXt(cmd, rid, args, frame);
                }
            }
            return;
        }
        if (frame.startsWith("{")) {
            JSONObject json;
            try { json = new JSONObject(frame); } catch (org.json.JSONException ignored) { return; }
            if (!frameAfter(firstJoinAfterBatch)) return;
            JSONObject obj = payload(json);
            int areaId = obj == null ? 0 : obj.optInt("areaId", 0);
            if (obj != null && "moveToArea".equals(obj.optString("cmd")) && areaId > 0 && !obj.optString("areaName").trim().isEmpty()) {
                listener.onJson(json);
                initialRoom.complete(areaId);
            } else {
                listener.onJson(json);
            }
        }
    }

    static JSONObject payload(JSONObject json) {
        JSONObject body = json.optJSONObject("b");
        return body == null ? json : body.optJSONObject("o");
    }

    private static String tryInflate(String b64) {
        try {
            byte[] compressed = Base64.getDecoder().decode(b64);
            String res = inflateWith(compressed, false);
            if (res == null) res = inflateWith(compressed, true);
            if (res == null) return null;
            return res.replaceAll("\\x00+$", "").trim();
        } catch (Exception e) {
            return null;
        }
    }

    private static String inflateWith(byte[] data, boolean nowrap) {
        Inflater inf = new Inflater(nowrap);
        try {
            inf.setInput(data);
            ByteArrayOutputStream out = new ByteArrayOutputStream(Math.min(data.length, 8192));
            byte[] buf = new byte[4096];
            while (!inf.finished()) {
                int count = inf.inflate(buf);
                if (count == 0 && !inf.finished()) return null;
                if (count > MAX_FRAME_BYTES - out.size()) return null;
                out.write(buf, 0, count);
            }
            if (inf.getRemaining() != 0 || out.size() == 0) return null;
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        } finally {
            inf.end();
        }
    }

    private static String escapeCdata(String s) {
        return s == null ? "" : s.replace("]]>", "]]]]><![CDATA[>");
    }
}
