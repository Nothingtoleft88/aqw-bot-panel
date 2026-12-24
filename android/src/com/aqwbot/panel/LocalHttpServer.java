package com.aqwbot.panel;

import android.content.ContentValues;
import android.content.Context;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public final class LocalHttpServer {
    public static final int PORT = 3100;
    private static final String COOKIE_NAME = "aqw_panel_session";
    private final Context ctx;
    private final PanelDb db;
    private final Runnable onSessionCountChanged;
    private final Map<Long, BotSession> sessions = new ConcurrentHashMap<>();
    private final long startedAt = System.currentTimeMillis();
    private volatile boolean running = false;
    private volatile Scheduler scheduler;
    private ServerSocket serverSocket;
    private ExecutorService pool;

    public void setScheduler(Scheduler s) { this.scheduler = s; }

    public LocalHttpServer(Context ctx, PanelDb db, Runnable onSessionCountChanged) {
        this.ctx = ctx.getApplicationContext();
        this.db = db;
        this.onSessionCountChanged = onSessionCountChanged;
    }

    public int activeBotCount() { return sessions.size(); }

    public void start() throws Exception {
        if (running) return;
        serverSocket = new ServerSocket(PORT, 50, InetAddress.getByName("127.0.0.1"));
        pool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "aqw-http");
            t.setDaemon(true);
            return t;
        });
        running = true;
        Thread accept = new Thread(() -> {
            while (running) {
                try {
                    Socket s = serverSocket.accept();
                    pool.execute(() -> handleClient(s));
                } catch (Exception e) {
                    if (!running) break;
                }
            }
        }, "aqw-http-accept");
        accept.setDaemon(true);
        accept.start();
    }

    public void stopAllBots(String reason) {
        for (Map.Entry<Long, BotSession> e : sessions.entrySet()) {
            e.getValue().stop(reason);
        }
        sessions.clear();
        if (onSessionCountChanged != null) onSessionCountChanged.run();
    }

    public void stop() {
        running = false;
        stopAllBots("App shutdown");
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) {}
        if (pool != null) pool.shutdownNow();
    }

    private static final class Req {
        String method;
        String path;
        Map<String, String> query = new HashMap<>();
        Map<String, String> headers = new HashMap<>();
        String body = "";
    }

    private void handleClient(Socket socket) {
        try {
            socket.setSoTimeout(30_000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            Req req = parseRequest(in);
            if (req == null) { socket.close(); return; }

            if (req.path.startsWith("/api/")) {
                handleApi(req, out, socket);
            } else {
                serveStatic(req.path, out);
            }
        } catch (Exception ignored) {
        } finally {
            try { socket.close(); } catch (Exception ignored) {}
        }
    }

    private Req parseRequest(InputStream in) throws Exception {
        ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
        int prev3 = 0, prev2 = 0, prev1 = 0, b;
        while ((b = in.read()) != -1) {
            headerBuf.write(b);
            if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') break;
            if (headerBuf.size() > 32768) return null;
            prev3 = prev2; prev2 = prev1; prev1 = b;
        }
        if (headerBuf.size() == 0) return null;
        String raw = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
        String[] lines = raw.split("\\r\\n");
        if (lines.length == 0) return null;
        String[] first = lines[0].split(" ");
        if (first.length < 2) return null;
        Req req = new Req();
        req.method = first[0].toUpperCase();
        String fullTarget = first[1];
        int qIdx = fullTarget.indexOf('?');
        if (qIdx >= 0) {
            req.path = fullTarget.substring(0, qIdx);
            String qs = fullTarget.substring(qIdx + 1);
            for (String pair : qs.split("&")) {
                int eq = pair.indexOf('=');
                if (eq > 0) req.query.put(URLDecoder.decode(pair.substring(0, eq), "UTF-8"), URLDecoder.decode(pair.substring(eq + 1), "UTF-8"));
            }
        } else {
            req.path = fullTarget;
        }
        int contentLen = 0;
        for (int i = 1; i < lines.length; i++) {
            int col = lines[i].indexOf(':');
            if (col <= 0) continue;
            String k = lines[i].substring(0, col).trim().toLowerCase();
            String v = lines[i].substring(col + 1).trim();
            req.headers.put(k, v);
            if ("content-length".equals(k)) {
                try { contentLen = Integer.parseInt(v); } catch (Exception ignored) {}
            }
        }
        if (contentLen > 0 && contentLen < 8 * 1024 * 1024) {
            byte[] body = new byte[contentLen];
            int read = 0;
            while (read < contentLen) {
                int r = in.read(body, read, contentLen - read);
                if (r < 0) break;
                read += r;
            }
            req.body = new String(body, 0, read, StandardCharsets.UTF_8);
        }
        return req;
    }

    private void handleApi(Req req, OutputStream out, Socket socket) throws Exception {
        String p = req.path;
        String m = req.method;

        if ("GET".equals(m) && "/api/health".equals(p)) {
            sendJson(out, 200, new JSONObject().put("ok", true).put("engine_mode", "live").put("platform", "android").put("uptime", (System.currentTimeMillis() - startedAt) / 1000L));
            return;
        }
        if ("GET".equals(m) && "/api/auth/config".equals(p)) {
            sendJson(out, 200, new JSONObject()
                .put("allow_register", false)
                .put("engine_mode", "live")
                .put("demo_hint", new JSONObject().put("username", "operator").put("password", "changeme123")));
            return;
        }
        if ("POST".equals(m) && "/api/auth/login".equals(p)) {
            JSONObject body = parseJson(req.body);
            String identity = body.optString("identity", body.optString("username", body.optString("email", ""))).trim();
            String pw = body.optString("password", "");
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)", new String[]{identity, identity})) {
                if (!c.moveToFirst() || !CryptoUtil.verifyPassword(pw, c.getString(c.getColumnIndexOrThrow("password_hash")))) {
                    sendJson(out, 401, new JSONObject().put("error", "Username atau password salah."));
                    return;
                }
                long uid = c.getLong(c.getColumnIndexOrThrow("id"));
                String token = CryptoUtil.createSessionToken();
                long exp = System.currentTimeMillis() + 14L * 24 * 60 * 60 * 1000L;
                ContentValues sv = new ContentValues();
                sv.put("user_id", uid); sv.put("token_hash", CryptoUtil.hashToken(token));
                sv.put("expires_at", exp); sv.put("created_at", PanelDb.nowIso());
                db.getWritableDatabase().insert("sessions", null, sv);
                String cookie = COOKIE_NAME + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600";
                sendJson(out, 200, new JSONObject().put("user", userFromCursor(c)), cookie);
            }
            return;
        }
        if ("POST".equals(m) && "/api/auth/logout".equals(p)) {
            String tok = extractToken(req);
            if (!tok.isEmpty()) db.getWritableDatabase().delete("sessions", "token_hash = ?", new String[]{CryptoUtil.hashToken(tok)});
            sendJson(out, 200, new JSONObject().put("ok", true), COOKIE_NAME + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
            return;
        }

        JSONObject user = authenticate(req);
        if (user == null) {
            sendJson(out, 401, new JSONObject().put("error", "Belum login."));
            return;
        }
        long userId = user.getLong("id");

        if ("GET".equals(m) && "/api/auth/me".equals(p)) {
            sendJson(out, 200, new JSONObject().put("user", user));
            return;
        }
        if ("PATCH".equals(m) && "/api/auth/profile".equals(p)) {
            JSONObject body = parseJson(req.body);
            ContentValues cv = new ContentValues();
            cv.put("name", body.optString("name", user.optString("name")).trim());
            cv.put("email", body.optString("email", user.optString("email")).trim().toLowerCase());
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("users", cv, "id = ?", new String[]{String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("user", getUserById(userId)));
            return;
        }
        if ("PATCH".equals(m) && "/api/auth/password".equals(p)) {
            JSONObject body = parseJson(req.body);
            String curPw = body.optString("current_password", "");
            String newPw = body.optString("new_password", "");
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT password_hash FROM users WHERE id = ?", new String[]{String.valueOf(userId)})) {
                if (!c.moveToFirst() || !CryptoUtil.verifyPassword(curPw, c.getString(0))) {
                    sendJson(out, 400, new JSONObject().put("error", "Password lama tidak cocok."));
                    return;
                }
            }
            if (newPw.length() < 6) {
                sendJson(out, 400, new JSONObject().put("error", "Password baru minimal 6 karakter."));
                return;
            }
            ContentValues cv = new ContentValues();
            cv.put("password_hash", CryptoUtil.hashPassword(newPw));
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("users", cv, "id = ?", new String[]{String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("ok", true));
            return;
        }
        if ("GET".equals(m) && "/api/servers".equals(p)) {
            boolean force = "1".equals(req.query.get("refresh")) || "true".equals(req.query.get("refresh"));
            sendJson(out, 200, AqwApi.fetchLiveServers(force, db.defaultServers));
            return;
        }

        // === BOTS ===
        if ("GET".equals(m) && "/api/bots".equals(p)) {
            JSONArray arr = new JSONArray();
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT * FROM bots WHERE user_id = ? ORDER BY id ASC", new String[]{String.valueOf(userId)})) {
                while (c.moveToNext()) arr.put(db.botRowToJson(c));
            }
            sendJson(out, 200, new JSONObject().put("bots", arr).put("engine_mode", "live"));
            return;
        }
        if ("POST".equals(m) && "/api/bots".equals(p)) {
            JSONObject body = parseJson(req.body);
            String label = body.optString("label", "Bot").trim();
            String now = PanelDb.nowIso();
            ContentValues cv = new ContentValues();
            cv.put("user_id", userId); cv.put("label", label.isEmpty() ? "Bot" : label);
            cv.put("status", "stopped"); cv.put("server", body.optString("server", "Artix"));
            if (!body.isNull("script_id") && body.optLong("script_id", 0) > 0) cv.put("script_id", body.optLong("script_id"));
            if (!body.isNull("character_id") && body.optLong("character_id", 0) > 0) cv.put("character_id", body.optLong("character_id"));
            cv.put("auto_reconnect", body.optBoolean("auto_reconnect", true) ? 1 : 0);
            cv.put("loop_script", body.optBoolean("loop_script", true) ? 1 : 0);
            cv.put("created_at", now); cv.put("updated_at", now);
            long id = db.getWritableDatabase().insert("bots", null, cv);
            sendJson(out, 201, new JSONObject().put("bot", db.buildBotPayload(id)));
            return;
        }
        if (p.matches("/api/bots/\\d+")) {
            long botId = Long.parseLong(p.substring("/api/bots/".length()));
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            if ("GET".equals(m)) {
                JSONObject srvs = AqwApi.fetchLiveServers(false, db.defaultServers);
                sendJson(out, 200, new JSONObject()
                    .put("bot", bot)
                    .put("servers", srvs.optJSONArray("servers"))
                    .put("servers_live", srvs.optBoolean("live"))
                    .put("scripts", listScripts(userId))
                    .put("characters", listCharactersWithClasses(userId))
                    .put("categories", db.defaultCategories));
                return;
            }
            if ("PATCH".equals(m)) {
                JSONObject b = parseJson(req.body);
                ContentValues cv = new ContentValues();
                if (b.has("label")) cv.put("label", b.optString("label"));
                if (b.has("server")) cv.put("server", b.optString("server"));
                if (b.has("script_id")) { if (b.isNull("script_id")) cv.putNull("script_id"); else cv.put("script_id", b.optLong("script_id")); }
                if (b.has("character_id")) { if (b.isNull("character_id")) cv.putNull("character_id"); else cv.put("character_id", b.optLong("character_id")); }
                if (b.has("auto_reconnect")) cv.put("auto_reconnect", b.optBoolean("auto_reconnect") ? 1 : 0);
                if (b.has("loop_script")) cv.put("loop_script", b.optBoolean("loop_script") ? 1 : 0);
                if (b.has("drop_mode")) cv.put("drop_mode", "whitelist".equals(b.optString("drop_mode")) ? "whitelist" : "all");
                if (b.has("drop_whitelist")) cv.put("drop_whitelist", b.optString("drop_whitelist"));
                if (b.has("drop_blacklist")) cv.put("drop_blacklist", b.optString("drop_blacklist"));
                if (b.has("auto_bank_ac")) cv.put("auto_bank_ac", b.optBoolean("auto_bank_ac") ? 1 : 0);
                if (b.has("watchdog_timeout_sec")) cv.put("watchdog_timeout_sec", Math.max(30, b.optInt("watchdog_timeout_sec", 180)));
                if (b.has("auto_server_hop")) cv.put("auto_server_hop", b.optBoolean("auto_server_hop") ? 1 : 0);
                cv.put("updated_at", PanelDb.nowIso());
                db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                sendJson(out, 200, new JSONObject().put("bot", db.buildBotPayload(botId)));
                return;
            }
            if ("DELETE".equals(m)) {
                BotSession bs = sessions.remove(botId);
                if (bs != null) bs.stop("Bot dihapus");
                db.getWritableDatabase().delete("bots", "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                sendJson(out, 200, new JSONObject().put("ok", true));
                return;
            }
        }
        if (p.matches("/api/bots/\\d+/start") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            try {
                JSONObject updated = startBotInternal(userId, botId, parseJson(req.body));
                sendJson(out, 200, new JSONObject().put("bot", updated));
            } catch (Exception e) {
                sendJson(out, 502, new JSONObject().put("error", e.getMessage()));
            }
            return;
        }
        if (p.matches("/api/bots/\\d+/stop") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            String reason = parseJson(req.body).optString("reason", "Dihentikan oleh operator");
            BotSession bs = sessions.remove(botId);
            if (bs != null) bs.stop(reason);
            else {
                ContentValues cv = new ContentValues(); cv.put("status", "stopped"); cv.put("updated_at", PanelDb.nowIso());
                db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
            }
            if (onSessionCountChanged != null) onSessionCountChanged.run();
            sendJson(out, 200, new JSONObject().put("bot", db.buildBotPayload(botId)));
            return;
        }
        if (p.matches("/api/bots/\\d+/live") && "GET".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            JSONObject latest = bot.optJSONObject("latest_run");
            long after = parseLong(req.query.get("after"), 0);
            JSONArray lines = new JSONArray();
            long next = after;
            if (latest != null) {
                long runId = latest.getLong("id");
                try (Cursor c = db.getReadableDatabase().rawQuery("SELECT seq, text, time FROM bot_logs WHERE run_id = ? AND seq > ? ORDER BY seq ASC LIMIT 200", new String[]{String.valueOf(runId), String.valueOf(after)})) {
                    while (c.moveToNext()) {
                        long seq = c.getLong(0);
                        lines.put(new JSONObject().put("seq", seq).put("text", c.getString(1)).put("time", c.getString(2)));
                        next = seq;
                    }
                }
            }
            sendJson(out, 200, new JSONObject().put("bot", bot).put("lines", lines).put("next", next));
            return;
        }
        if (p.matches("/api/bots/\\d+/stream") && "GET".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            handleSseStream(botId, bot, out, socket);
            return;
        }
        if (p.matches("/api/bots/\\d+/classes") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject body = parseJson(req.body);
            String un = body.optString("username", "").trim();
            String pw = body.optString("password", "");
            String srv = body.optString("server", "Artix");
            boolean saveVault = body.optBoolean("save_to_vault", false);
            if (un.isEmpty() || pw.isEmpty()) {
                sendJson(out, 400, new JSONObject().put("error", "Isi username dan password AQW."));
                return;
            }
            try {
                JSONObject snap = AqwApi.fetchSnapshot(un, pw, srv);
                long chId = upsertCharacter(userId, snap, saveVault ? pw : "");
                ContentValues cv = new ContentValues(); cv.put("character_id", chId); cv.put("updated_at", PanelDb.nowIso());
                db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                sendJson(out, 200, new JSONObject()
                    .put("live", true).put("character_id", chId).put("username", snap.optString("username"))
                    .put("server", snap.optString("server")).put("gold", snap.optLong("gold")).put("acs", snap.optLong("acs"))
                    .put("items_count", snap.optJSONArray("items").length()).put("classes", snap.optJSONArray("classes")));
            } catch (Exception e) {
                sendJson(out, 502, new JSONObject().put("error", "Gagal login/ambil class dari AQW: " + e.getMessage()));
            }
            return;
        }
        if (p.matches("/api/bots/\\d+/inventory") && "GET".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            sendJson(out, 200, getInventoryJson(userId, bot.isNull("character_id") ? null : bot.optLong("character_id")));
            return;
        }
        if (p.matches("/api/bots/\\d+/refresh-inventory") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            BotSession bs = sessions.get(botId);
            sendJson(out, 200, new JSONObject().put("ok", true).put("worker_notified", bs != null && bs.refreshInventory()));
            return;
        }
        if (p.matches("/api/bots/\\d+/bank") && "GET".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            sendJson(out, 200, getBankJson(userId, bot.isNull("character_id") ? null : bot.optLong("character_id")));
            return;
        }
        if (p.matches("/api/bots/\\d+/bank-action") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject b = parseJson(req.body);
            String action = b.optString("action", "");
            BotSession bs = sessions.get(botId);
            if (bs != null) {
                if ("load_bank".equals(action)) sendJson(out, 200, new JSONObject().put("ok", bs.requestBankLoad()).put("live", true));
                else if ("to_bank".equals(action)) sendJson(out, 200, new JSONObject().put("ok", bs.moveToBank(b.optString("item_id"), b.optString("char_item_id"))).put("live", true));
                else if ("to_inv".equals(action)) sendJson(out, 200, new JSONObject().put("ok", bs.moveToInv(b.optString("item_id"), b.optString("char_item_id"))).put("live", true));
                else if ("auto_bank_ac".equals(action)) sendJson(out, 200, new JSONObject().put("ok", true).put("moved", bs.autoBankAcItems()).put("live", true));
                else sendJson(out, 400, new JSONObject().put("error", "Aksi bank tidak dikenal."));
            } else {
                sendJson(out, 200, performOfflineBankAction(userId, botId, action, b.optString("item_id"), b.optString("char_item_id")));
            }
            return;
        }

        // === SCRIPTS ===
        if ("GET".equals(m) && "/api/scripts".equals(p)) {
            sendJson(out, 200, new JSONObject().put("scripts", listScripts(userId)));
            return;
        }
        if ("POST".equals(m) && ("/api/scripts/validate".equals(p) || "/api/scripts/check".equals(p))) {
            try {
                GbotParser.ParsedScript ps = GbotParser.parse(parseJson(req.body).optString("raw_content", ""));
                sendJson(out, 200, new JSONObject().put("ok", true).put("format", ps.format).put("command_count", ps.commands.length()).put("commands", ps.commands).put("preview", ps.commands));
            } catch (Exception e) {
                sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
            }
            return;
        }
        if (p.matches("/api/scripts/\\d+")) {
            long sid = Long.parseLong(p.split("/")[3]);
            if ("GET".equals(m)) {
                JSONObject sc = getScriptById(userId, sid);
                if (sc == null) { sendJson(out, 404, new JSONObject().put("error", "Script tidak ditemukan.")); return; }
                sendJson(out, 200, new JSONObject().put("script", sc));
                return;
            }
            if ("PATCH".equals(m)) {
                JSONObject b = parseJson(req.body);
                JSONObject cur = getScriptById(userId, sid);
                if (cur == null) { sendJson(out, 404, new JSONObject().put("error", "Script tidak ditemukan.")); return; }
                try {
                    String raw = b.has("raw_content") ? b.optString("raw_content") : cur.optString("raw_content");
                    GbotParser.ParsedScript ps = GbotParser.parse(raw);
                    ContentValues cv = new ContentValues();
                    cv.put("name", b.optString("name", cur.optString("name")).trim());
                    cv.put("description", b.optString("description", cur.optString("description")).trim());
                    cv.put("category", b.optString("category", cur.optString("category")).trim());
                    cv.put("raw_content", raw);
                    cv.put("source_format", ps.format);
                    cv.put("commands_json", ps.commands.toString());
                    cv.put("command_count", ps.commands.length());
                    cv.put("updated_at", PanelDb.nowIso());
                    db.getWritableDatabase().update("scripts", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
                    sendJson(out, 200, new JSONObject().put("script", getScriptById(userId, sid)));
                } catch (Exception e) {
                    sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
                }
                return;
            }
            if ("DELETE".equals(m)) {
                db.getWritableDatabase().delete("scripts", "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
                sendJson(out, 200, new JSONObject().put("ok", true));
                return;
            }
        }
        if ("POST".equals(m) && "/api/scripts".equals(p)) {
            JSONObject b = parseJson(req.body);
            try {
                GbotParser.ParsedScript ps = GbotParser.parse(b.optString("raw_content", ""));
                String nm = b.optString("name", "Custom Script").trim();
                String desc = b.optString("description", "").trim();
                String cat = b.optString("category", "").trim();
                if (cat.isEmpty()) cat = GbotParser.inferCategory(nm, desc);
                String now = PanelDb.nowIso();
                ContentValues cv = new ContentValues();
                cv.put("user_id", userId); cv.put("name", nm); cv.put("category", cat);
                cv.put("description", desc); cv.put("source_format", ps.format);
                cv.put("raw_content", b.optString("raw_content"));
                cv.put("commands_json", ps.commands.toString()); cv.put("command_count", ps.commands.length());
                cv.put("created_at", now); cv.put("updated_at", now);
                long id = db.getWritableDatabase().insert("scripts", null, cv);
                sendJson(out, 201, new JSONObject().put("script", getScriptById(userId, id)));
            } catch (Exception e) {
                sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
            }
            return;
        }

        // === CHARACTERS ===
        if ("GET".equals(m) && "/api/characters".equals(p)) {
            sendJson(out, 200, new JSONObject().put("characters", listCharactersWithClasses(userId)));
            return;
        }
        if ("POST".equals(m) && "/api/characters".equals(p)) {
            JSONObject b = parseJson(req.body);
            String un = b.optString("username", "").trim();
            if (un.isEmpty()) { sendJson(out, 400, new JSONObject().put("error", "Username wajib diisi.")); return; }
            String now = PanelDb.nowIso();
            ContentValues cv = new ContentValues();
            cv.put("user_id", userId); cv.put("username", un);
            cv.put("password_enc", CryptoUtil.encryptSecret(b.optString("password", "")));
            cv.put("note", b.optString("note", ""));
            cv.put("reputation_json", db.defaultFactions.toString());
            cv.put("created_at", now); cv.put("updated_at", now);
            long id = db.getWritableDatabase().insert("characters", null, cv);
            sendJson(out, 201, new JSONObject().put("character", new JSONObject().put("id", id).put("username", un)));
            return;
        }
        if (p.matches("/api/characters/\\d+") && "DELETE".equals(m)) {
            long cid = Long.parseLong(p.split("/")[3]);
            db.getWritableDatabase().delete("characters", "id = ? AND user_id = ?", new String[]{String.valueOf(cid), String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("ok", true));
            return;
        }

        // === SCHEDULES ===
        if ("GET".equals(m) && "/api/schedules".equals(p)) {
            sendJson(out, 200, new JSONObject().put("schedules", listSchedules(userId)));
            return;
        }
        if ("POST".equals(m) && "/api/schedules".equals(p)) {
            JSONObject b = parseJson(req.body);
            String type = b.optString("schedule_type", "daily");
            String runTime = b.optString("run_time", "05:00");
            Integer dow = "weekly".equals(type) ? b.optInt("day_of_week", 1) : null;
            Integer mins = "interval".equals(type) ? Math.max(5, b.optInt("interval_minutes", 60)) : null;
            String now = PanelDb.nowIso();
            ContentValues cv = new ContentValues();
            cv.put("user_id", userId); cv.put("bot_id", b.optLong("bot_id"));
            if (!b.isNull("script_id") && b.optLong("script_id", 0) > 0) cv.put("script_id", b.optLong("script_id"));
            cv.put("name", b.optString("name", "Jadwal").trim());
            cv.put("schedule_type", type); cv.put("run_time", runTime);
            if (dow != null) cv.put("day_of_week", dow);
            if (mins != null) cv.put("interval_minutes", mins);
            cv.put("enabled", b.optBoolean("enabled", true) ? 1 : 0);
            cv.put("next_run_at", Scheduler.computeNextRunAt(type, runTime, dow, mins, System.currentTimeMillis()));
            cv.put("created_at", now); cv.put("updated_at", now);
            long id = db.getWritableDatabase().insert("schedules", null, cv);
            sendJson(out, 201, new JSONObject().put("schedule", getScheduleById(userId, id)));
            return;
        }
        if (p.matches("/api/schedules/\\d+") && "PATCH".equals(m)) {
            long sid = Long.parseLong(p.split("/")[3]);
            JSONObject b = parseJson(req.body);
            ContentValues cv = new ContentValues();
            if (b.has("enabled")) cv.put("enabled", b.optBoolean("enabled") ? 1 : 0);
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("schedules", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("schedule", getScheduleById(userId, sid)));
            return;
        }
        if (p.matches("/api/schedules/\\d+/run-now") && "POST".equals(m)) {
            long sid = Long.parseLong(p.split("/")[3]);
            JSONObject result = scheduler != null ? scheduler.runSchedule(sid, true) : new JSONObject().put("ok", false).put("error", "Scheduler tidak aktif.");
            JSONObject sc = getScheduleById(userId, sid);
            if (sc != null) result.put("schedule", sc);
            sendJson(out, 200, result);
            return;
        }
        if (p.matches("/api/schedules/\\d+") && "DELETE".equals(m)) {
            long sid = Long.parseLong(p.split("/")[3]);
            db.getWritableDatabase().delete("schedules", "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("ok", true));
            return;
        }

        // === NOTIFICATIONS ===
        if ("GET".equals(m) && "/api/settings/notifications".equals(p)) {
            sendJson(out, 200, new JSONObject().put("settings", db.getPublicNotificationSettings(userId)));
            return;
        }
        if ("PUT".equals(m) && "/api/settings/notifications".equals(p)) {
            JSONObject b = parseJson(req.body);
            JSONObject cur = db.getRawNotificationSettings(userId);
            String dUrl = cur.optString("discord_webhook_url", "");
            String tgTok = cur.optString("telegram_bot_token", "");
            String tgChat = cur.optString("telegram_chat_id", "");
            if (b.optBoolean("clear_discord", false)) dUrl = "";
            else if (!b.optString("discord_webhook_url", "").trim().isEmpty()) {
                String cand = b.optString("discord_webhook_url").trim();
                if (!cand.matches("(?i)^https://(discord\\.com|discordapp\\.com|canary\\.discord\\.com|ptb\\.discord\\.com)/api/webhooks/.*")) {
                    sendJson(out, 400, new JSONObject().put("error", "URL Discord Webhook tidak valid."));
                    return;
                }
                dUrl = cand;
            }
            if (b.optBoolean("clear_telegram", false)) { tgTok = ""; tgChat = ""; }
            else {
                if (!b.optString("telegram_bot_token", "").trim().isEmpty()) tgTok = b.optString("telegram_bot_token").trim();
                if (b.has("telegram_chat_id")) tgChat = b.optString("telegram_chat_id", "").trim();
            }
            JSONObject ev = b.optJSONObject("events") != null ? b.optJSONObject("events") : cur.optJSONObject("events");
            ContentValues cv = new ContentValues();
            cv.put("user_id", userId);
            cv.put("discord_webhook_enc", CryptoUtil.encryptSecret(dUrl));
            cv.put("telegram_token_enc", CryptoUtil.encryptSecret(tgTok));
            cv.put("telegram_chat_id", tgChat);
            cv.put("events_json", ev == null ? "{}" : ev.toString());
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().insertWithOnConflict("notification_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
            sendJson(out, 200, new JSONObject().put("settings", db.getPublicNotificationSettings(userId)));
            return;
        }
        if ("POST".equals(m) && "/api/settings/notifications/test".equals(p)) {
            JSONObject res = Notifier.notifyEvent(db, userId, "test", "Test Alert — AQW Bot Android", "Koneksi webhook dari APK Android berhasil!", "Android Test", 0);
            sendJson(out, 200, res);
            return;
        }

        sendJson(out, 404, new JSONObject().put("error", "Endpoint tidak ditemukan."));
    }

    public JSONObject startBotInternal(long userId, long botId, JSONObject opts) throws Exception {
        JSONObject bot = db.buildBotPayload(botId);
        if (bot == null || bot.optLong("user_id") != userId) throw new Exception("Bot tidak ditemukan.");

        String rawUser = opts.optString("username", "").trim();
        String rawPass = opts.optString("password", "");
        boolean saveVault = opts.optBoolean("save_to_vault", false);
        Long charId = (!opts.isNull("character_id") && opts.optLong("character_id", 0) > 0)
            ? opts.optLong("character_id")
            : (bot.isNull("character_id") ? null : bot.optLong("character_id"));
        String now = PanelDb.nowIso();

        if (!rawUser.isEmpty()) {
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, password_enc FROM characters WHERE user_id = ? AND lower(username) = lower(?)", new String[]{String.valueOf(userId), rawUser})) {
                if (c.moveToFirst()) {
                    charId = c.getLong(0);
                    if (saveVault && !rawPass.isEmpty()) {
                        ContentValues cv = new ContentValues(); cv.put("password_enc", CryptoUtil.encryptSecret(rawPass)); cv.put("updated_at", now);
                        db.getWritableDatabase().update("characters", cv, "id = ?", new String[]{String.valueOf(charId)});
                    }
                } else {
                    ContentValues cv = new ContentValues();
                    cv.put("user_id", userId); cv.put("username", rawUser);
                    cv.put("password_enc", (saveVault && !rawPass.isEmpty()) ? CryptoUtil.encryptSecret(rawPass) : "");
                    cv.put("note", "Dari APK Android");
                    cv.put("reputation_json", db.defaultFactions.toString());
                    cv.put("created_at", now); cv.put("updated_at", now);
                    charId = db.getWritableDatabase().insert("characters", null, cv);
                }
            }
        }

        String resolvedUser = rawUser;
        String resolvedPass = rawPass;
        if (charId != null) {
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT username, password_enc FROM characters WHERE id = ?", new String[]{String.valueOf(charId)})) {
                if (c.moveToFirst()) {
                    if (resolvedUser.isEmpty()) resolvedUser = c.getString(0);
                    if (resolvedPass.isEmpty()) resolvedPass = CryptoUtil.decryptSecret(c.getString(1));
                }
            }
        }
        if (resolvedUser.isEmpty() || resolvedPass.isEmpty()) {
            throw new Exception("Isi Username & Password AQW dulu di form Start.");
        }

        JSONArray commands;
        String scriptName;
        String scriptCat = "";
        Long scriptId = (!opts.isNull("script_id") && opts.optLong("script_id", 0) > 0)
            ? opts.optLong("script_id")
            : (bot.isNull("script_id") ? null : bot.optLong("script_id"));
        if (!opts.optString("inline_raw_content", "").isEmpty()) {
            GbotParser.ParsedScript ps = GbotParser.parse(opts.optString("inline_raw_content"));
            commands = ps.commands;
            scriptName = opts.optString("inline_filename", "Uploaded.gbot").replaceAll("(?i)\\.(gbot|json|txt)$", "");
            scriptId = null;
        } else if (scriptId != null) {
            JSONObject sc = getScriptById(userId, scriptId);
            if (sc == null) throw new Exception("Script tidak ditemukan.");
            commands = sc.optJSONArray("commands");
            scriptName = sc.optString("name");
            scriptCat = sc.optString("category");
        } else {
            throw new Exception("Pilih script dulu.");
        }

        boolean forceLoop = "Reputation".equals(scriptCat) || "Class".equals(scriptCat);
        BotSession prev = sessions.remove(botId);
        if (prev != null) prev.stop("Restarted");

        ContentValues bv = new ContentValues();
        bv.put("status", "running");
        bv.put("server", opts.optString("server", bot.optString("server", "Artix")));
        if (scriptId != null) bv.put("script_id", scriptId); else bv.putNull("script_id");
        if (charId != null) bv.put("character_id", charId);
        bv.put("loop_script", forceLoop ? 1 : (opts.optBoolean("loop_script", bot.optBoolean("loop_script", true)) ? 1 : 0));
        bv.put("auto_reconnect", forceLoop ? 1 : (opts.optBoolean("auto_reconnect", bot.optBoolean("auto_reconnect", true)) ? 1 : 0));
        bv.put("selected_class", opts.optString("selected_class", bot.optString("selected_class", "")));
        bv.put("combat_mode", opts.optString("combat_mode", bot.optString("combat_mode", "auto")));
        bv.put("auto_enhance", opts.optBoolean("auto_enhance", bot.optBoolean("auto_enhance", false)) ? 1 : 0);
        bv.put("enhance_type", opts.optString("enhance_type", bot.optString("enhance_type", "auto")));
        bv.put("stop_item", opts.optString("stop_item", bot.optString("stop_item", "")));
        bv.put("stop_qty", Math.max(1, opts.optInt("stop_qty", bot.optInt("stop_qty", 1))));
        bv.put("drop_mode", opts.optString("drop_mode", bot.optString("drop_mode", "all")));
        bv.put("drop_whitelist", opts.optString("drop_whitelist", bot.optString("drop_whitelist", "")));
        bv.put("drop_blacklist", opts.optString("drop_blacklist", bot.optString("drop_blacklist", "")));
        bv.put("auto_bank_ac", opts.optBoolean("auto_bank_ac", bot.optBoolean("auto_bank_ac", false)) ? 1 : 0);
        bv.put("watchdog_timeout_sec", Math.max(30, opts.optInt("watchdog_timeout_sec", bot.optInt("watchdog_timeout_sec", 180))));
        bv.put("auto_server_hop", opts.optBoolean("auto_server_hop", bot.optBoolean("auto_server_hop", true)) ? 1 : 0);
        bv.put("updated_at", now);
        db.getWritableDatabase().update("bots", bv, "id = ?", new String[]{String.valueOf(botId)});

        ContentValues rv = new ContentValues();
        rv.put("bot_id", botId); rv.put("script_name", scriptName);
        rv.put("aqw_user", resolvedUser); rv.put("server", bv.getAsString("server"));
        rv.put("state", "running"); rv.put("summary_json", "{}");
        rv.put("started_at", now); rv.put("created_at", now); rv.put("updated_at", now);
        long runId = db.getWritableDatabase().insert("bot_runs", null, rv);

        JSONObject updatedBot = db.buildBotPayload(botId);
        BotSession session = new BotSession(db, updatedBot, runId, scriptName, scriptCat, commands, resolvedUser, resolvedPass, () -> {
            sessions.remove(botId);
            if (onSessionCountChanged != null) onSessionCountChanged.run();
        });
        sessions.put(botId, session);
        if (onSessionCountChanged != null) onSessionCountChanged.run();
        session.start();
        SseHub.emit(botId, "status", "{\"bot\":" + updatedBot.toString() + "}");
        return updatedBot;
    }

    private void handleSseStream(long botId, JSONObject bot, OutputStream out, Socket socket) throws Exception {
        socket.setSoTimeout(0);
        String headers = "HTTP/1.1 200 OK\r\n"
            + "Content-Type: text/event-stream; charset=utf-8\r\n"
            + "Cache-Control: no-cache, no-transform\r\n"
            + "Connection: keep-alive\r\n"
            + "Transfer-Encoding: chunked\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.flush();

        JSONArray lines = new JSONArray();
        long next = 0;
        JSONObject latest = bot.optJSONObject("latest_run");
        if (latest != null) {
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT seq, text, time FROM bot_logs WHERE run_id = ? ORDER BY seq DESC LIMIT 200", new String[]{String.valueOf(latest.getLong("id"))})) {
                JSONArray rev = new JSONArray();
                while (c.moveToNext()) rev.put(new JSONObject().put("seq", c.getLong(0)).put("text", c.getString(1)).put("time", c.getString(2)));
                for (int i = rev.length() - 1; i >= 0; i--) {
                    JSONObject item = rev.getJSONObject(i);
                    lines.put(item);
                    next = item.getLong("seq");
                }
            }
        }
        JSONObject snap = new JSONObject().put("bot", bot).put("lines", lines).put("next", next);
        out.write(SseHub.formatSseChunk("snapshot", snap.toString()));
        out.flush();

        SseHub.subscribe(botId, out);
        try {
            while (running && !socket.isClosed()) {
                Thread.sleep(25_000L);
                synchronized (out) {
                    out.write(SseHub.formatPingChunk());
                    out.flush();
                }
            }
        } catch (Exception ignored) {
        } finally {
            SseHub.unsubscribe(botId, out);
        }
    }

    private void serveStatic(String reqPath, OutputStream out) throws Exception {
        String clean = reqPath == null || "/".equals(reqPath) ? "index.html" : reqPath.replaceFirst("^/+", "");
        if (clean.contains("..")) clean = "index.html";
        AssetManager am = ctx.getAssets();
        byte[] data = readAssetBytes(am, "www/" + clean);
        String mime = guessMime(clean);
        if (data == null) {
            data = readAssetBytes(am, "www/index.html");
            mime = "text/html; charset=utf-8";
        }
        if (data == null) {
            sendText(out, 404, "text/plain", "Asset not found");
            return;
        }
        String hdr = "HTTP/1.1 200 OK\r\nContent-Type: " + mime + "\r\nContent-Length: " + data.length + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
        out.write(hdr.getBytes(StandardCharsets.US_ASCII));
        out.write(data);
        out.flush();
    }

    private byte[] readAssetBytes(AssetManager am, String path) {
        try (InputStream is = am.open(path); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192]; int n;
            while ((n = is.read(buf)) != -1) baos.write(buf, 0, n);
            return baos.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    private static String guessMime(String p) {
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private JSONObject authenticate(Req req) {
        String tok = extractToken(req);
        if (tok.isEmpty()) return null;
        String hash = CryptoUtil.hashToken(tok);
        try (Cursor c = db.getReadableDatabase().rawQuery(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
            new String[]{hash, String.valueOf(System.currentTimeMillis())}
        )) {
            if (!c.moveToFirst()) return null;
            return userFromCursor(c);
        } catch (Exception e) {
            return null;
        }
    }

    private JSONObject getUserById(long uid) {
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT * FROM users WHERE id = ?", new String[]{String.valueOf(uid)})) {
            if (c.moveToFirst()) return userFromCursor(c);
        }
        return null;
    }

    private static JSONObject userFromCursor(Cursor c) {
        try {
            return new JSONObject()
                .put("id", c.getLong(c.getColumnIndexOrThrow("id")))
                .put("username", c.getString(c.getColumnIndexOrThrow("username")))
                .put("email", c.getString(c.getColumnIndexOrThrow("email")))
                .put("name", c.getString(c.getColumnIndexOrThrow("name")))
                .put("is_admin", c.getInt(c.getColumnIndexOrThrow("is_admin")) != 0);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private String extractToken(Req req) {
        String auth = req.headers.get("authorization");
        if (auth != null && auth.startsWith("Bearer ")) return auth.substring(7).trim();
        String cookie = req.headers.get("cookie");
        if (cookie == null) return "";
        for (String part : cookie.split(";")) {
            int eq = part.indexOf('=');
            if (eq > 0 && COOKIE_NAME.equals(part.substring(0, eq).trim())) return part.substring(eq + 1).trim();
        }
        return "";
    }

    private long upsertCharacter(long userId, JSONObject snap, String plainPw) {
        String un = snap.optString("username");
        String now = PanelDb.nowIso();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, password_enc FROM characters WHERE user_id = ? AND lower(username) = lower(?)", new String[]{String.valueOf(userId), un})) {
            ContentValues cv = new ContentValues();
            cv.put("username", un);
            cv.put("gold", snap.optLong("gold", 0));
            cv.put("acs", snap.optLong("acs", 0));
            cv.put("inventory_json", snap.optJSONArray("items").toString());
            cv.put("reputation_json", snap.optJSONArray("reputation").toString());
            cv.put("updated_at", now);
            if (c.moveToFirst()) {
                long id = c.getLong(0);
                if (!plainPw.isEmpty()) cv.put("password_enc", CryptoUtil.encryptSecret(plainPw));
                db.getWritableDatabase().update("characters", cv, "id = ?", new String[]{String.valueOf(id)});
                return id;
            }
            cv.put("user_id", userId);
            cv.put("password_enc", plainPw.isEmpty() ? "" : CryptoUtil.encryptSecret(plainPw));
            cv.put("note", "Sinkron otomatis dari AQW");
            cv.put("created_at", now);
            return db.getWritableDatabase().insert("characters", null, cv);
        }
    }

    private JSONArray listScripts(long userId) {
        JSONArray out = new JSONArray();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, name, category, description, source_format, command_count, commands_json, updated_at FROM scripts WHERE user_id = ? ORDER BY category ASC, name ASC", new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) {
                try {
                    out.put(new JSONObject()
                        .put("id", c.getLong(0)).put("name", c.getString(1)).put("category", c.getString(2))
                        .put("description", c.getString(3)).put("source_format", c.getString(4))
                        .put("command_count", c.getInt(5)).put("commands", new JSONArray(c.getString(6)))
                        .put("updated_at", c.getString(7)));
                } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private JSONObject getScriptById(long userId, long sid) {
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, name, category, description, source_format, command_count, commands_json, raw_content, updated_at FROM scripts WHERE id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)})) {
            if (c.moveToFirst()) {
                try {
                    return new JSONObject().put("id", c.getLong(0)).put("name", c.getString(1)).put("category", c.getString(2))
                        .put("description", c.getString(3)).put("source_format", c.getString(4))
                        .put("command_count", c.getInt(5)).put("commands", new JSONArray(c.getString(6)))
                        .put("raw_content", c.getString(7)).put("updated_at", c.getString(8));
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private JSONArray listCharactersWithClasses(long userId) {
        JSONArray out = new JSONArray();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, username, note, gold, acs, password_enc, inventory_json, updated_at FROM characters WHERE user_id = ? ORDER BY username ASC", new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) {
                try {
                    JSONArray inv = new JSONArray(c.getString(6));
                    JSONArray classes = new JSONArray();
                    for (int i = 0; i < inv.length(); i++) {
                        JSONObject it = inv.optJSONObject(i);
                        if (it != null && ("Class".equals(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot")))) {
                            classes.put(new JSONObject().put("name", it.optString("name")).put("equipped", it.optBoolean("equipped")).put("rank", it.optInt("quantity", 1)));
                        }
                    }
                    String dec = CryptoUtil.decryptSecret(c.getString(5));
                    out.put(new JSONObject().put("id", c.getLong(0)).put("username", c.getString(1)).put("note", c.getString(2))
                        .put("gold", c.getLong(3)).put("acs", c.getLong(4)).put("has_password", !dec.isEmpty())
                        .put("classes", classes).put("updated_at", c.getString(7)));
                } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private JSONObject getInventoryJson(long userId, Long charId) throws Exception {
        if (charId == null) return new JSONObject().put("gold", 0).put("acs", 0).put("items", new JSONArray()).put("reputation", new JSONArray()).put("username", JSONObject.NULL);
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT username, gold, acs, inventory_json, reputation_json FROM characters WHERE id = ? AND user_id = ?", new String[]{String.valueOf(charId), String.valueOf(userId)})) {
            if (!c.moveToFirst()) return new JSONObject().put("gold", 0).put("acs", 0).put("items", new JSONArray()).put("reputation", new JSONArray());
            return new JSONObject().put("username", c.getString(0)).put("gold", c.getLong(1)).put("acs", c.getLong(2))
                .put("items", new JSONArray(c.getString(3))).put("reputation", new JSONArray(c.getString(4)));
        }
    }

    private JSONObject getBankJson(long userId, Long charId) throws Exception {
        if (charId == null) return new JSONObject().put("gold", 0).put("gold_cap", ConditionEngine.GOLD_CAP).put("acs", 0).put("bag_slots", 60).put("bank_slots", 100).put("items", new JSONArray()).put("bank", new JSONArray()).put("temp_inventory", new JSONArray()).put("near_gold_cap", false).put("near_bag_full", false);
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT username, gold, acs, bag_slots, bank_slots, inventory_json, bank_json, temp_inventory_json FROM characters WHERE id = ? AND user_id = ?", new String[]{String.valueOf(charId), String.valueOf(userId)})) {
            if (!c.moveToFirst()) return new JSONObject().put("gold", 0).put("gold_cap", ConditionEngine.GOLD_CAP).put("items", new JSONArray()).put("bank", new JSONArray()).put("temp_inventory", new JSONArray());
            JSONArray items = new JSONArray(c.getString(5));
            int slots = c.getInt(3);
            long g = c.getLong(1);
            return new JSONObject().put("username", c.getString(0)).put("gold", g).put("gold_cap", ConditionEngine.GOLD_CAP)
                .put("acs", c.getLong(2)).put("bag_slots", slots).put("bank_slots", c.getInt(4))
                .put("items", items).put("bank", new JSONArray(c.getString(6))).put("temp_inventory", new JSONArray(c.getString(7)))
                .put("near_gold_cap", ConditionEngine.isNearGoldCap(g)).put("near_bag_full", ConditionEngine.isBagNearFull(items.length(), slots));
        }
    }

    private JSONObject performOfflineBankAction(long userId, long botId, String action, String itemId, String charItemId) throws Exception {
        if ("load_bank".equals(action)) return new JSONObject().put("ok", true).put("live", false).put("message", "Menampilkan cache Bank lokal.");
        JSONObject bot = db.buildBotPayload(botId);
        if (bot == null || bot.isNull("character_id")) return new JSONObject().put("ok", false).put("error", "Bot belum punya karakter.");
        long charId = bot.getLong("character_id");
        JSONArray inv, bank;
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT inventory_json, bank_json FROM characters WHERE id = ? AND user_id = ?", new String[]{String.valueOf(charId), String.valueOf(userId)})) {
            if (!c.moveToFirst()) return new JSONObject().put("ok", false);
            inv = new JSONArray(c.getString(0));
            bank = new JSONArray(c.getString(1));
        }
        int moved = 0;
        if ("to_bank".equals(action)) {
            JSONArray next = new JSONArray();
            for (int i = 0; i < inv.length(); i++) {
                JSONObject it = inv.optJSONObject(i);
                if (it != null && !it.optBoolean("equipped") && (charItemId.equals(it.optString("char_item_id")) || itemId.equals(it.optString("item_id")))) {
                    bank.put(it); moved++;
                } else next.put(it);
            }
            inv = next;
        } else if ("to_inv".equals(action)) {
            JSONArray next = new JSONArray();
            for (int i = 0; i < bank.length(); i++) {
                JSONObject it = bank.optJSONObject(i);
                if (it != null && (charItemId.equals(it.optString("char_item_id")) || itemId.equals(it.optString("item_id")))) {
                    inv.put(it); moved++;
                } else next.put(it);
            }
            bank = next;
        } else if ("auto_bank_ac".equals(action)) {
            JSONArray next = new JSONArray();
            for (int i = 0; i < inv.length(); i++) {
                JSONObject it = inv.optJSONObject(i);
                if (it != null && it.optBoolean("ac") && !it.optBoolean("equipped") && !"Class".equals(it.optString("type"))) {
                    bank.put(it); moved++;
                } else next.put(it);
            }
            inv = next;
        }
        ContentValues cv = new ContentValues();
        cv.put("inventory_json", inv.toString()); cv.put("bank_json", bank.toString()); cv.put("updated_at", PanelDb.nowIso());
        db.getWritableDatabase().update("characters", cv, "id = ?", new String[]{String.valueOf(charId)});
        return new JSONObject().put("ok", true).put("live", false).put("moved", moved);
    }

    private JSONArray listSchedules(long userId) {
        JSONArray out = new JSONArray();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id FROM schedules WHERE user_id = ? ORDER BY id DESC", new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) out.put(getScheduleById(userId, c.getLong(0)));
        }
        return out;
    }

    private JSONObject getScheduleById(long userId, long id) {
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT * FROM schedules WHERE id = ? AND user_id = ?", new String[]{String.valueOf(id), String.valueOf(userId)})) {
            if (!c.moveToFirst()) return null;
            long botId = c.getLong(c.getColumnIndexOrThrow("bot_id"));
            JSONObject bot = db.buildBotPayload(botId);
            int si = c.getColumnIndexOrThrow("script_id");
            String scName = "(script aktif bot)";
            if (!c.isNull(si)) {
                JSONObject sc = getScriptById(userId, c.getLong(si));
                if (sc != null) scName = sc.optString("name", scName);
            }
            return new JSONObject()
                .put("id", id).put("bot_id", botId).put("bot_label", bot != null ? bot.optString("label") : ("Bot #" + botId))
                .put("script_id", c.isNull(si) ? JSONObject.NULL : c.getLong(si)).put("script_name", scName)
                .put("name", c.getString(c.getColumnIndexOrThrow("name")))
                .put("schedule_type", c.getString(c.getColumnIndexOrThrow("schedule_type")))
                .put("run_time", c.getString(c.getColumnIndexOrThrow("run_time")))
                .put("day_of_week", c.isNull(c.getColumnIndexOrThrow("day_of_week")) ? JSONObject.NULL : c.getInt(c.getColumnIndexOrThrow("day_of_week")))
                .put("interval_minutes", c.isNull(c.getColumnIndexOrThrow("interval_minutes")) ? JSONObject.NULL : c.getInt(c.getColumnIndexOrThrow("interval_minutes")))
                .put("enabled", c.getInt(c.getColumnIndexOrThrow("enabled")) != 0)
                .put("last_run_at", c.isNull(c.getColumnIndexOrThrow("last_run_at")) ? JSONObject.NULL : c.getString(c.getColumnIndexOrThrow("last_run_at")))
                .put("next_run_at", c.isNull(c.getColumnIndexOrThrow("next_run_at")) ? JSONObject.NULL : c.getString(c.getColumnIndexOrThrow("next_run_at")))
                .put("last_status", c.isNull(c.getColumnIndexOrThrow("last_status")) ? JSONObject.NULL : c.getString(c.getColumnIndexOrThrow("last_status")));
        } catch (Exception e) {
            return null;
        }
    }

    private static JSONObject parseJson(String raw) {
        try { return (raw == null || raw.trim().isEmpty()) ? new JSONObject() : new JSONObject(raw); } catch (Exception e) { return new JSONObject(); }
    }
    private static long parseLong(String s, long def) { try { return Long.parseLong(s); } catch (Exception e) { return def; } }

    private static void sendJson(OutputStream out, int code, JSONObject obj) throws Exception { sendJson(out, code, obj, null); }
    private static void sendJson(OutputStream out, int code, JSONObject obj, String setCookie) throws Exception {
        byte[] bytes = obj.toString().getBytes(StandardCharsets.UTF_8);
        String reason = code == 200 ? "OK" : code == 201 ? "Created" : code == 400 ? "Bad Request" : code == 401 ? "Unauthorized" : code == 404 ? "Not Found" : "Error";
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(code).append(' ').append(reason).append("\r\n")
            .append("Content-Type: application/json; charset=utf-8\r\n")
            .append("Content-Length: ").append(bytes.length).append("\r\n")
            .append("Cache-Control: no-store\r\n");
        if (setCookie != null) sb.append("Set-Cookie: ").append(setCookie).append("\r\n");
        sb.append("Connection: close\r\n\r\n");
        out.write(sb.toString().getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }

    private static void sendText(OutputStream out, int code, String mime, String text) throws Exception {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        String hdr = "HTTP/1.1 " + code + " Error\r\nContent-Type: " + mime + "\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n";
        out.write(hdr.getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }
}
