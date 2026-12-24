package com.aqwbot.panel;

import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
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
    }

    private static final String ZONE = "zone_master";
    private static final String VERSION = "157";
    private static final String GAME_VERSION = "5.31";
    private static final String NICK_PREFIX = "SPIDER#0001";
    private static final Pattern ROOM_ID_RE = Pattern.compile("r=['\"](\\d+)['\"]");

    private final String host;
    private final int port;
    private final Listener listener;
    private Socket socket;
    private OutputStream out;
    private volatile boolean connected = false;
    public volatile boolean loggedIn = false;
    private volatile boolean closedByCaller = false;
    private Thread readThread;

    public SmartFoxClient(String host, int port, Listener listener) {
        this.host = host;
        this.port = port;
        this.listener = listener;
    }

    public boolean isConnected() { return connected; }

    public void connect() throws Exception {
        closedByCaller = false;
        loggedIn = false;
        socket = new Socket();
        socket.connect(new InetSocketAddress(host, port), 15000);
        socket.setKeepAlive(true);
        socket.setTcpNoDelay(true);
        out = socket.getOutputStream();
        connected = true;

        readThread = new Thread(this::readLoop, "sfs-rx-" + host);
        readThread.setDaemon(true);
        readThread.start();

        sendRaw("<msg t='sys'><body action='verChk' r='0'><ver v='" + VERSION + "' /></body></msg>");
    }

    public synchronized boolean sendRaw(String msg) {
        if (!connected || out == null) return false;
        try {
            String frame = msg.endsWith("\0") ? msg : (msg + "\0");
            out.write(frame.getBytes(StandardCharsets.UTF_8));
            out.flush();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public String sendXt(String cmd, int roomId, Object... args) {
        StringBuilder sb = new StringBuilder();
        sb.append("%xt%zm%").append(cmd).append('%').append(roomId).append('%');
        if (args != null && args.length > 0) {
            for (Object a : args) sb.append(String.valueOf(a)).append('%');
        }
        String pkt = sb.toString();
        sendRaw(pkt);
        return pkt;
    }

    public void sendLogin(String username, String token) {
        String nick = NICK_PREFIX + "~" + username + "~" + GAME_VERSION;
        sendRaw("<msg t='sys'><body action='login' r='0'><login z='" + ZONE + "'><nick><![CDATA["
            + escapeCdata(nick) + "]]></nick><pword><![CDATA[" + escapeCdata(token) + "]]></pword></login></body></msg>");
    }

    public void destroy() {
        closedByCaller = true;
        connected = false;
        loggedIn = false;
        try { if (socket != null) socket.close(); } catch (Exception ignored) {}
    }

    private void readLoop() {
        ByteArrayOutputStream frameBuf = new ByteArrayOutputStream(4096);
        byte[] chunk = new byte[8192];
        try {
            InputStream in = socket.getInputStream();
            int n;
            while ((n = in.read(chunk)) != -1) {
                for (int i = 0; i < n; i++) {
                    byte b = chunk[i];
                    if (b == 0) {
                        if (frameBuf.size() > 0) {
                            String frame = new String(frameBuf.toByteArray(), StandardCharsets.UTF_8).trim();
                            frameBuf.reset();
                            if (!frame.isEmpty()) dispatchFrame(frame, 0);
                        }
                    } else {
                        frameBuf.write(b);
                    }
                }
            }
        } catch (Exception e) {
            if (!closedByCaller) listener.onError(e);
        } finally {
            connected = false;
            loggedIn = false;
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
            if (frame.contains("action='apiOK'") || frame.contains("action=\"apiOK\"")) listener.onApiOk();
            else if (frame.contains("action='rndK'") || frame.contains("action=\"rndK\"")) listener.onRndK();
            else if (frame.contains("action='apiKO'") || frame.contains("action=\"apiKO\"")) listener.onApiKo();
            else if (frame.contains("action='joinOK'") || frame.contains("action=\"joinOK\"")) {
                Matcher m = ROOM_ID_RE.matcher(frame);
                if (m.find()) listener.onJoinOk(Integer.parseInt(m.group(1)));
            }
            return;
        }
        if (frame.startsWith("%xt%")) {
            String[] parts = frame.split("%");
            if (parts.length >= 4) {
                String cmd = parts[2];
                String rid = parts[3];
                int end = parts.length;
                if (end > 4 && parts[end - 1].isEmpty()) end--;
                String[] args = Arrays.copyOfRange(parts, 4, Math.max(4, end));
                listener.onXt(cmd, rid, args, frame);
            }
            return;
        }
        if (frame.startsWith("{")) {
            try { listener.onJson(new JSONObject(frame)); } catch (Exception ignored) {}
        }
    }

    private static String tryInflate(String b64) {
        try {
            byte[] compressed = Base64.decode(b64, Base64.DEFAULT);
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
            ByteArrayOutputStream out = new ByteArrayOutputStream(data.length * 2);
            byte[] buf = new byte[4096];
            while (!inf.finished()) {
                int count = inf.inflate(buf);
                if (count == 0) {
                    if (inf.needsInput() || inf.needsDictionary()) break;
                }
                out.write(buf, 0, count);
            }
            return out.size() > 0 ? new String(out.toByteArray(), StandardCharsets.UTF_8) : null;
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
