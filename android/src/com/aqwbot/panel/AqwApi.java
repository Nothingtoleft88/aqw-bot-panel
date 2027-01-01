package com.aqwbot.panel;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

public final class AqwApi {
    public static final String LOGIN_URL = "https://game.aq.com/game/api/login/now";
    public static final String SERVERS_URL = "https://game.aq.com/game/api/data/servers";
    private static JSONArray cachedServers = null;
    private static long cachedAt = 0;

    public static final class ServerInfo {
        public final String name;
        public final String ip;
        public final int port;
        public final int count;
        public final int max;
        public final boolean online;
        public final boolean member;
        public final boolean muted;
        public ServerInfo(String name, String ip, int port, int count, int max, boolean online) {
            this(name, ip, port, count, max, online, false, false);
        }
        public ServerInfo(String name, String ip, int port, int count, int max, boolean online, boolean member, boolean muted) {
            this.name = name; this.ip = ip; this.port = port; this.count = count; this.max = max;
            this.online = online; this.member = member; this.muted = muted;
        }
    }

    public static final class AuthResult {
        public final String userId;
        public final String username;
        public final String token;
        public final List<ServerInfo> servers;
        public AuthResult(String userId, String username, String token, List<ServerInfo> servers) {
            this.userId = userId; this.username = username; this.token = token; this.servers = servers;
        }
    }

    public static AuthResult login(String username, String password) throws Exception {
        return login(username, password, null);
    }

    static final class LoginRequest {
        private final FutureTask<AuthResult> task;
        private volatile HttpURLConnection connection;

        LoginRequest(String username, String password) {
            task = new FutureTask<>(() -> login(username, password, this));
        }

        AuthResult execute() throws Exception {
            Thread worker = new Thread(task, "aqw-http-login");
            worker.setDaemon(true);
            worker.start();
            try {
                return task.get(35, TimeUnit.SECONDS);
            } catch (java.util.concurrent.ExecutionException e) {
                if (e.getCause() instanceof Exception) throw (Exception) e.getCause();
                throw e;
            } finally {
                cancel();
            }
        }

        void cancel() {
            if (!task.cancel(true)) return;
            HttpURLConnection active = connection;
            if (active != null) {
                Thread closer = new Thread(active::disconnect, "aqw-http-login-close");
                closer.setDaemon(true);
                closer.start();
            }
        }

        void attach(HttpURLConnection active) throws InterruptedException {
            connection = active;
            if (task.isCancelled() || Thread.currentThread().isInterrupted()) throw new InterruptedException();
        }
    }

    private static AuthResult login(String username, String password, LoginRequest request) throws Exception {
        if (username == null || username.trim().isEmpty() || password == null || password.isEmpty()) {
            throw new Exception("Username dan password AQW wajib diisi.");
        }
        HttpURLConnection conn = (HttpURLConnection) new URL(LOGIN_URL).openConnection();
        try {
            if (request != null) request.attach(conn);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AQWBotPanel/1.0");

            JSONObject body = new JSONObject();
            body.put("user", username.trim());
            body.put("pass", password);
            body.put("option", 1);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            String resp = readStream(code < 200 || code >= 300 ? conn.getErrorStream() : conn.getInputStream());
            if (code < 200 || code >= 300) throw new Exception("AQW login API HTTP " + code);

            JSONObject data = new JSONObject(resp);
            JSONObject login = data.optJSONObject("login") != null ? data.optJSONObject("login") : data;
            Object rawOk = login.opt("bSuccess");
            if (rawOk == null) rawOk = data.opt("bSuccess");
            boolean ok = "1".equals(String.valueOf(rawOk)) || Boolean.TRUE.equals(rawOk);
            if (!ok) {
                String msg = login.optString("sMsg", data.optString("sMsg", data.optString("message", "Login AQW gagal.")));
                throw new Exception(msg);
            }

            List<ServerInfo> servers = new ArrayList<>();
            JSONArray rawServers = data.optJSONArray("servers");
            if (rawServers == null) rawServers = login.optJSONArray("servers");
            if (rawServers != null) {
                for (int i = 0; i < rawServers.length(); i++) {
                    JSONObject s = rawServers.optJSONObject(i);
                    if (s == null) continue;
                    servers.add(new ServerInfo(
                        s.optString("sName", ""),
                        s.optString("sIP", "sock7.aq.com"),
                        s.optInt("iPort", 5588),
                        s.optInt("iCount", 0),
                        s.optInt("iMax", 1500),
                        s.optInt("bOnline", 1) != 0,
                        s.optInt("bUpg", 0) != 0,
                        s.optInt("iChat", 2) == 0
                    ));
                }
            }

            String uid = login.optString("userid", login.optString("UserID", data.optString("userid", "")));
            String unm = login.optString("unm", login.optString("strUsername", username.trim()));
            String tok = login.optString("sToken", login.optString("strToken", data.optString("sToken", "")));
            return new AuthResult(uid, unm, tok, servers);
        } finally {
            conn.disconnect();
        }
    }

    public static JSONObject fetchLiveServers(boolean force, JSONArray fallback) {
        long now = System.currentTimeMillis();
        try {
            if (!force && cachedServers != null && now - cachedAt < 30_000L) {
                return new JSONObject().put("servers", cachedServers).put("live", true);
            }
            HttpURLConnection conn = (HttpURLConnection) new URL(SERVERS_URL).openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AQWBotPanel/1.0");
            String resp;
            try {
                if (conn.getResponseCode() != 200) throw new Exception("HTTP " + conn.getResponseCode());
                resp = readStream(conn.getInputStream());
            } finally {
                conn.disconnect();
            }
            JSONArray raw = new JSONArray(resp);
            JSONArray out = new JSONArray();
            for (int i = 0; i < raw.length(); i++) {
                JSONObject s = raw.optJSONObject(i);
                if (s == null) continue;
                String nm = s.optString("sName", "");
                if (nm.isEmpty()) continue;
                out.put(new JSONObject()
                    .put("name", nm)
                    .put("host", s.optString("sIP", "sock7.aq.com"))
                    .put("port", s.optInt("iPort", 5588))
                    .put("count", s.optInt("iCount", 0))
                    .put("max", s.optInt("iMax", 1500))
                    .put("online", s.optInt("bOnline", 1) != 0)
                    .put("live", true)
                    .put("member", s.optInt("bUpg", 0) != 0)
                    .put("muted", s.optInt("iChat", 2) == 0));
            }
            if (out.length() > 0) {
                cachedServers = out;
                cachedAt = now;
                return new JSONObject().put("servers", out).put("live", true);
            }
        } catch (Exception ignored) {}
        try {
            return new JSONObject().put("servers", cachedServers != null ? cachedServers : fallback).put("live", cachedServers != null);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    public static JSONObject fetchSnapshot(String username, String password, String preferredServer) throws Exception {
        AuthResult auth = login(username, password);
        ServerInfo chosen = null;
        if (preferredServer != null && !preferredServer.isEmpty()) {
            for (ServerInfo s : auth.servers) {
                if (s.name.equalsIgnoreCase(preferredServer)) { chosen = s; break; }
            }
        }
        if (chosen == null) {
            for (ServerInfo s : auth.servers) { if (s.online) { chosen = s; break; } }
        }
        if (chosen == null) chosen = new ServerInfo("Artix", "sock7.aq.com", 5588, 0, 1500, true);

        final CompletableFuture<JSONObject> inventory = new CompletableFuture<>();
        final AtomicReference<String> requestedUser = new AtomicReference<>();
        final AtomicLong inventoryAfterBatch = new AtomicLong(Long.MAX_VALUE);
        final AtomicReference<Integer> playerLevel = new AtomicReference<>();
        final AtomicReference<Long> playerExp = new AtomicReference<>();
        final AtomicReference<Long> playerExpToLevel = new AtomicReference<>();
        final SmartFoxClient[] active = new SmartFoxClient[1];
        SmartFoxClient client = new SmartFoxClient(chosen.ip, chosen.port, new SmartFoxClient.Listener() {
            @Override public void onApiOk() {}
            @Override public void onRndK() {}
            @Override public void onApiKo() {}
            @Override public void onJoinOk(int roomId) {}
            @Override public void onXt(String cmd, String roomId, String[] args, String raw) {}
            @Override public void onJson(JSONObject json) {
                JSONObject obj = SmartFoxClient.payload(json);
                if (obj != null) {
                    String cmd = obj.optString("cmd", "");
                    if ("initUserData".equals(cmd) || "retrieveUserData".equals(cmd)) {
                        JSONObject d = obj.optJSONObject("data") != null ? obj.optJSONObject("data") : obj;
                        Integer lvl = intField(d, "intLevel", "iLvl");
                        if (lvl != null && lvl > 0) playerLevel.set(lvl);
                        if (d.has("intExp") || d.has("xp")) {
                            long e = d.optLong("intExp", d.optLong("xp", -1));
                            if (e >= 0) playerExp.set(e);
                        }
                        if (d.has("intExpToLevel")) {
                            long nx = d.optLong("intExpToLevel", -1);
                            if (nx > 0) playerExpToLevel.set(nx);
                        }
                    }
                }
                String user = requestedUser.get();
                if (user != null && active[0].frameAfter(inventoryAfterBatch.get()) && isInventorySnapshot(obj, user)) inventory.complete(obj);
            }
            @Override public void onError(Exception e) { inventory.completeExceptionally(e); }
            @Override public void onClose(boolean byCaller) {
                inventory.completeExceptionally(new java.io.IOException("Socket terputus saat membaca inventory."));
            }
        });

        active[0] = client;
        try {
            client.connect();
            String userId = client.authenticate(auth.username, auth.token, auth.userId);
            int room = client.firstJoin();
            inventoryAfterBatch.set(client.receivedBatch());
            requestedUser.set(userId);
            if (!client.sendXtChecked("retrieveInventory", room, userId)) throw new java.io.IOException("Gagal meminta inventory.");
            client.sendXt("retrieveUserData", room, userId);
            JSONObject obj = SmartFoxClient.await(inventory, 12, "inventory/class dari " + chosen.name);
            Integer invLvl = intField(obj, "intLevel", "iLvl");
            if (invLvl != null && invLvl > 0) playerLevel.set(invLvl);
            if (obj.has("intExp")) {
                long e = obj.optLong("intExp", -1);
                if (e >= 0) playerExp.set(e);
            }
            if (obj.has("intExpToLevel")) {
                long nx = obj.optLong("intExpToLevel", -1);
                if (nx > 0) playerExpToLevel.set(nx);
            }
            JSONArray rawItems = itemArray(obj, "items");
            if (rawItems == null) rawItems = new JSONArray();
            JSONArray items = new JSONArray();
            JSONArray classes = new JSONArray();
            for (int i = 0; i < rawItems.length(); i++) {
                JSONObject raw = rawItems.optJSONObject(i);
                if (raw == null || raw.optInt("bTemp", raw.optInt("bTempItem", 0)) != 0) continue;
                JSONObject norm = BotSession.normalizeItem(raw, i);
                items.put(norm);
                if ("Class".equals(norm.optString("type")) || "ar".equalsIgnoreCase(norm.optString("slot"))) {
                    classes.put(ConditionEngine.normalizeClassProgress(
                        norm.optString("name"),
                        norm.optLong("quantity", 0L),
                        norm.optBoolean("equipped"),
                        0L));
                }
            }
            JSONArray rep = new JSONArray();
            JSONArray rawFac = obj.optJSONArray("factions");
            if (rawFac != null) {
                for (int i = 0; i < rawFac.length(); i++) {
                    rep.put(BotSession.normalizeFaction(rawFac.optJSONObject(i)));
                }
            }
            JSONObject out = new JSONObject();
            out.put("username", auth.username);
            out.put("server", chosen.name);
            out.put("gold", obj.optLong("iGold", 0));
            out.put("acs", obj.optLong("iCoins", 0));
            out.put("player_level", playerLevel.get() != null ? playerLevel.get() : JSONObject.NULL);
            out.put("player_exp", playerExp.get() != null ? playerExp.get() : JSONObject.NULL);
            out.put("player_exp_to_level", playerExpToLevel.get() != null ? playerExpToLevel.get() : JSONObject.NULL);
            out.put("items", items);
            out.put("classes", classes);
            out.put("reputation", rep);
            return out;
        } finally {
            client.destroy();
        }
    }

    public static JSONObject fetchShopSnapshot(String username, String password, String preferredServer, int shopId) throws Exception {
        if (shopId <= 0) throw new IllegalArgumentException("Shop ID tidak valid.");
        AuthResult auth = login(username, password);
        ServerInfo chosen = null;
        if (preferredServer != null && !preferredServer.isEmpty()) {
            for (ServerInfo s : auth.servers) {
                if (s.name.equalsIgnoreCase(preferredServer)) { chosen = s; break; }
            }
        }
        if (chosen == null) {
            for (ServerInfo s : auth.servers) { if (s.online) { chosen = s; break; } }
        }
        if (chosen == null) chosen = new ServerInfo("Artix", "sock7.aq.com", 5588, 0, 1500, true);

        final CompletableFuture<JSONObject> shopFut = new CompletableFuture<>();
        final AtomicLong afterBatch = new AtomicLong(0L);
        final SmartFoxClient[] active = new SmartFoxClient[1];
        SmartFoxClient client = new SmartFoxClient(chosen.ip, chosen.port, new SmartFoxClient.Listener() {
            @Override public void onApiOk() {}
            @Override public void onRndK() {}
            @Override public void onApiKo() {}
            @Override public void onJoinOk(int roomId) {}
            @Override public void onXt(String cmd, String roomId, String[] args, String raw) {}
            @Override public void onJson(JSONObject json) {
                JSONObject obj = SmartFoxClient.payload(json);
                if (obj != null && "loadShop".equals(obj.optString("cmd")) && obj.optJSONObject("shopinfo") != null) {
                    if (active[0].frameAfter(afterBatch.get())) {
                        JSONObject info = obj.optJSONObject("shopinfo");
                        if (info.optInt("ShopID", 0) == shopId || info.optJSONArray("items") != null) {
                            shopFut.complete(info);
                        }
                    }
                }
            }
            @Override public void onError(Exception e) { shopFut.completeExceptionally(e); }
            @Override public void onClose(boolean byCaller) {
                shopFut.completeExceptionally(new java.io.IOException("Socket terputus saat memuat shop."));
            }
        });
        active[0] = client;
        try {
            client.connect();
            client.authenticate(auth.username, auth.token, auth.userId);
            int room = client.firstJoin();
            afterBatch.set(client.receivedBatch());
            if (!client.sendXtChecked("loadShop", room, shopId)) throw new java.io.IOException("Gagal mengirim loadShop.");
            return SmartFoxClient.await(shopFut, 10, "shop #" + shopId + " dari " + chosen.name);
        } finally {
            client.destroy();
        }
    }

    static boolean isInventorySnapshot(JSONObject obj, String userId) {
        if (obj == null) return false;
        String cmd = obj.optString("cmd");
        if (!"loadInventoryBig".equals(cmd) && !"loadInventory".equals(cmd)) return false;
        if (obj.optJSONArray("items") == null && obj.optJSONObject("items") == null) return false;
        String responseUserId = obj.optString("UserID", obj.optString("userId", ""));
        return responseUserId.isEmpty() || responseUserId.equals(userId);
    }

    static JSONArray bankItems(JSONObject obj) {
        JSONArray items = itemArray(obj, "bankItems");
        if (items != null) return items;
        return "loadBank".equals(obj.optString("cmd")) ? itemArray(obj, "items") : null;
    }

    static boolean isOwnUserData(JSONObject data, String username, String userId) {
        String responseName = data.optString("strUsername", data.optString("username", data.optString("strName", "")));
        if (!responseName.isEmpty()) return responseName.equalsIgnoreCase(username);
        String responseId = data.optString("UserID", data.optString("userId", ""));
        return !responseId.isEmpty() && responseId.equals(userId);
    }

    static Long balance(JSONObject data, String shortKey, String longKey) {
        long value = data.optLong(shortKey, data.optLong(longKey, -1));
        return value < 0 ? null : Long.valueOf(value);
    }

    static Integer intField(JSONObject data, String... keys) {
        if (data == null) return null;
        for (String key : keys) {
            if (!data.has(key) || data.isNull(key)) continue;
            long val = data.optLong(key, Long.MIN_VALUE);
            if (val != Long.MIN_VALUE && val <= Integer.MAX_VALUE && val >= Integer.MIN_VALUE) {
                return Integer.valueOf((int) val);
            }
        }
        return null;
    }

    static JSONArray itemArray(JSONObject payload, String name) {
        JSONArray array = payload.optJSONArray(name);
        if (array != null) return array;
        JSONObject map = payload.optJSONObject(name);
        if (map == null) return null;
        JSONArray items = new JSONArray();
        for (java.util.Iterator<String> keys = map.keys(); keys.hasNext();) {
            JSONObject entry = map.optJSONObject(keys.next());
            if (entry != null) items.put(entry);
        }
        return items;
    }

    public static String readStream(InputStream in) {
        if (in == null) return "";
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
