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
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;

public final class LocalHttpServer {
    public static final int PORT = 3100;
    static final String APP_LOGIN_COOKIE = "aqw_android_login";
    static final String APP_LOGIN_TOKEN = CryptoUtil.createSessionToken();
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
    private ExecutorService streamPool;
    private final Set<Socket> clients = ConcurrentHashMap.newKeySet();
    private final Object lifecycle = new Object();

    private static ThreadPoolExecutor boundedPool(int threads, int queue, String name) {
        return new ThreadPoolExecutor(threads, threads, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(queue), job -> {
            Thread thread = new Thread(job, name);
            thread.setDaemon(true);
            return thread;
        });
    }

    private static void closeSocket(Socket socket) {
        try { socket.close(); } catch (java.io.IOException ignored) { /* Already closing. */ }
    }

    public void setScheduler(Scheduler s) { this.scheduler = s; }

    public LocalHttpServer(Context ctx, PanelDb db, Runnable onSessionCountChanged) {
        this.ctx = ctx.getApplicationContext();
        this.db = db;
        this.onSessionCountChanged = onSessionCountChanged;
    }

    public int activeBotCount() { return sessions.size(); }

    public int pausedBotCount() {
        int n = 0;
        for (BotSession s : sessions.values()) if (s.isPaused()) n++;
        return n;
    }

    public void togglePauseAll() {
        boolean anyRunningUnpaused = false;
        for (BotSession s : sessions.values()) {
            if (!s.isPaused()) { anyRunningUnpaused = true; break; }
        }
        for (BotSession s : sessions.values()) {
            if (anyRunningUnpaused) s.pause();
            else s.resume();
        }
        if (onSessionCountChanged != null) onSessionCountChanged.run();
    }

    public JSONObject notificationSummary() {
        JSONObject out = new JSONObject();
        try {
            out.put("active", sessions.size()).put("paused", pausedBotCount());
            for (BotSession s : sessions.values()) {
                JSONObject sum = s.getSummarySnapshot();
                out.put("bot_label", s.getBotLabel())
                    .put("step", sum.optInt("step", 1))
                    .put("steps", sum.optInt("steps", 1))
                    .put("stage", sum.optString("stage", ""))
                    .put("exp", sum.optLong("exp", 0))
                    .put("is_paused", s.isPaused());
                break;
            }
        } catch (Exception ignored) {}
        return out;
    }

    public void resolvePurchaseDecisionFromNotification(long botId, String purchaseId, boolean approve) {
        BotSession s = sessions.get(botId);
        if (s == null && purchaseId != null && !purchaseId.isEmpty()) {
            for (BotSession candidate : sessions.values()) {
                JSONObject p = candidate.getPendingPurchase();
                if (p != null && purchaseId.equals(p.optString("purchase_id"))) { s = candidate; break; }
            }
        }
        if (s != null) s.resolvePurchaseDecision(purchaseId == null ? "" : purchaseId, approve);
    }

    JSONObject pendingPurchase() {
        for (BotSession session : sessions.values()) {
            JSONObject pending = session.getPendingPurchase();
            if (pending != null) return pending;
        }
        return null;
    }

    public void start() throws Exception {
        if (running) return;
        serverSocket = new ServerSocket(PORT, 50, InetAddress.getByName("127.0.0.1"));
        pool = boundedPool(12, 24, "aqw-http");
        streamPool = boundedPool(6, 1, "aqw-sse");
        running = true;
        Thread accept = new Thread(() -> {
            while (running) {
                try {
                    Socket socket = serverSocket.accept();
                    clients.add(socket);
                    if (!running) {
                        clients.remove(socket);
                        closeSocket(socket);
                        break;
                    }
                    try { pool.execute(() -> handleClient(socket)); }
                    catch (RejectedExecutionException e) { clients.remove(socket); closeSocket(socket); }
                } catch (java.io.IOException e) {
                    if (running) Log.w("AqwPanel", "Loopback accept failed", e);
                    break;
                }
            }
        }, "aqw-http-accept");
        accept.setDaemon(true);
        accept.start();
    }

    public boolean isBotActive(long botId) { return sessions.containsKey(botId); }

    public void stopAllBots(String reason) {
        synchronized (lifecycle) {
            BotSession[] stopping = sessions.values().toArray(new BotSession[0]);
            for (BotSession session : stopping) {
                try { session.stop(reason); }
                catch (RuntimeException e) { Log.w("AqwPanel", "Bot shutdown failed: " + e.getClass().getSimpleName()); }
            }
            long deadline = android.os.SystemClock.elapsedRealtime() + 3000;
            for (BotSession session : stopping) {
                try {
                    if (!session.awaitFinished(deadline - android.os.SystemClock.elapsedRealtime())) {
                        Log.w("AqwPanel", "Bot shutdown is still finishing.");
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
        if (onSessionCountChanged != null) onSessionCountChanged.run();
    }

    public void closeHttp() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); }
        catch (java.io.IOException ignored) { /* Already closing. */ }
        for (Socket socket : clients) closeSocket(socket);
        clients.clear();
        if (pool != null) pool.shutdownNow();
        if (streamPool != null) streamPool.shutdownNow();
    }

    public void stop() {
        closeHttp();
        stopAllBots("App shutdown");
    }

    private void handleClient(Socket socket) {
        boolean handedOff = false;
        try {
            socket.setSoTimeout(5000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            try {
                PanelHttpRequest req = PanelHttpRequest.read(in);
                if (req == null || !running) return;
                if (req.path.startsWith("/internal/akiwek/")) {
                    handleAkiwekBridgeRequest(req, out);
                } else if (req.path.startsWith("/api/")) {
                    if ("GET".equals(req.method) && req.path.matches("/api/bots/\\d+/stream")) {
                        JSONObject user = authenticate(req);
                        if (user == null) throw new PanelHttpRequest.Invalid(401, "Belum login.");
                        long botId = Long.parseLong(req.path.split("/")[3]);
                        JSONObject bot = db.buildBotPayload(botId);
                        if (bot == null || bot.optLong("user_id") != user.getLong("id")) {
                            throw new PanelHttpRequest.Invalid(404, "Bot tidak ditemukan.");
                        }
                        try {
                            streamPool.execute(() -> {
                                try { handleSseStream(botId, out, socket); }
                                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                                catch (Exception e) { if (running && !socket.isClosed()) Log.d("AqwPanel", "SSE disconnected"); }
                                finally { clients.remove(socket); closeSocket(socket); }
                            });
                            handedOff = true;
                        } catch (RejectedExecutionException e) {
                            throw new PanelHttpRequest.Invalid(503, "Koneksi monitor penuh.");
                        }
                    } else {
                        handleApi(req, out);
                    }
                } else {
                    serveStatic(req, out);
                }
            } catch (PanelHttpRequest.Invalid e) {
                sendJson(out, e.status, new JSONObject().put("error", e.getMessage()));
            } catch (SocketTimeoutException e) {
                sendJson(out, 408, new JSONObject().put("error", "Request HTTP timeout."));
            } catch (org.json.JSONException | NumberFormatException e) {
                sendJson(out, 400, new JSONObject().put("error", "Data request tidak valid."));
            } catch (android.database.sqlite.SQLiteConstraintException e) {
                sendJson(out, 409, new JSONObject().put("error", "Data bentrok atau relasi tidak valid."));
            } catch (java.io.IOException e) {
                if (running && !socket.isClosed()) Log.d("AqwPanel", "HTTP client disconnected");
            } catch (Exception e) {
                Log.w("AqwPanel", "HTTP request failed: " + e.getClass().getSimpleName());
                sendJson(out, 500, new JSONObject().put("error", "Operasi panel gagal."));
            }
        } catch (Exception e) {
            if (running && !socket.isClosed()) Log.d("AqwPanel", "HTTP response closed");
        } finally {
            if (!handedOff) {
                clients.remove(socket);
                closeSocket(socket);
            }
        }
    }

    private void handleApi(PanelHttpRequest req, OutputStream out) throws Exception {
        String p = req.path;
        String m = req.method;

        if ("GET".equals(m) && "/api/health".equals(p)) {
            sendJson(out, 200, new JSONObject().put("ok", true).put("engine_mode", "live").put("platform", "android").put("uptime", (System.currentTimeMillis() - startedAt) / 1000L));
            return;
        }
        if ("GET".equals(m) && "/api/auth/config".equals(p)) {
            JSONObject config = new JSONObject().put("allow_register", false).put("engine_mode", "live")
                .put("quest_verifier", true).put("android_updater", true)
                .put("app_update", ApkUpdater.getStatusSnapshot());
            if (db.bootstrapUserId() > 0 && isNativeLogin(req)) {
                config.put("demo_hint", new JSONObject().put("username", "operator").put("password", PanelDb.INITIAL_PIN));
            }
            sendJson(out, 200, config);
            return;
        }
        if ("POST".equals(m) && "/api/auth/login".equals(p)) {
            JSONObject body = parseJson(req.body);
            String identity = body.optString("identity", body.optString("username", body.optString("email", ""))).trim();
            String pw = body.optString("password", "");
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT * FROM users WHERE lower(username) = lower(?) OR lower(email) = lower(?)", new String[]{identity, identity})) {
                if (!c.moveToFirst()
                        || ((PanelDb.INITIAL_PIN.equals(pw) || db.bootstrapUserId() == c.getLong(c.getColumnIndexOrThrow("id"))) && !isNativeLogin(req))
                        || !CryptoUtil.verifyPassword(pw, c.getString(c.getColumnIndexOrThrow("password_hash")))) {
                    sendJson(out, 401, new JSONObject().put("error", "Username atau password salah."));
                    return;
                }
                long uid = c.getLong(c.getColumnIndexOrThrow("id"));
                String token = CryptoUtil.createSessionToken();
                long exp = System.currentTimeMillis() + 14L * 24 * 60 * 60 * 1000L;
                ContentValues sv = new ContentValues();
                sv.put("user_id", uid); sv.put("token_hash", CryptoUtil.hashToken(token));
                sv.put("expires_at", exp); sv.put("created_at", PanelDb.nowIso());
                db.getWritableDatabase().insertOrThrow("sessions", null, sv);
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
            SQLiteDatabase writable = db.getWritableDatabase();
            writable.beginTransaction();
            try {
                writable.update("users", cv, "id = ?", new String[]{String.valueOf(userId)});
                writable.delete("sessions", "user_id = ? AND token_hash != ?",
                    new String[]{String.valueOf(userId), CryptoUtil.hashToken(extractToken(req))});
                writable.setTransactionSuccessful();
            } finally { writable.endTransaction(); }
            db.clearBootstrapPassword(userId);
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
            long id;
            synchronized (lifecycle) {
                validateLinks(userId, body);
                id = db.getWritableDatabase().insertOrThrow("bots", null, cv);
            }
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
                    .put("categories", db.defaultCategories)
                    .put("story_sagas", db.defaultStorySagas)
                    .put("category_groups", db.defaultCategoryGroups));
                return;
            }
            if ("PATCH".equals(m)) {
                JSONObject b = parseJson(req.body);
                synchronized (lifecycle) {
                    validateLinks(userId, b);
                    if (sessions.containsKey(botId) && (b.has("script_id") || b.has("character_id"))) {
                        throw new PanelHttpRequest.Invalid(409, "Hentikan bot sebelum mengganti script atau karakter.");
                    }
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
                    if (b.has("auto_boost_xp")) cv.put("auto_boost_xp", b.optBoolean("auto_boost_xp") ? 1 : 0);
                    if (b.has("auto_boost_gold")) cv.put("auto_boost_gold", b.optBoolean("auto_boost_gold") ? 1 : 0);
                    if (b.has("auto_boost_rep")) cv.put("auto_boost_rep", b.optBoolean("auto_boost_rep") ? 1 : 0);
                    if (b.has("auto_boost_cp")) cv.put("auto_boost_cp", b.optBoolean("auto_boost_cp") ? 1 : 0);
                    if (b.has("pull_boost_from_bank")) cv.put("pull_boost_from_bank", b.optBoolean("pull_boost_from_bank") ? 1 : 0);
                    if (b.has("auto_potion")) cv.put("auto_potion", b.optBoolean("auto_potion") ? 1 : 0);
                    if (b.has("potion_name")) cv.put("potion_name", b.optString("potion_name", ""));
                    if (b.has("potion_hp_percent")) cv.put("potion_hp_percent", Math.max(10, Math.min(95, b.optInt("potion_hp_percent", 55))));
                    if (b.has("potion_cooldown_sec")) cv.put("potion_cooldown_sec", Math.max(3, Math.min(120, b.optInt("potion_cooldown_sec", 15))));
                    if (b.has("reactive_combat")) cv.put("reactive_combat", b.optBoolean("reactive_combat") ? 1 : 0);
                    if (b.has("heal_hp_percent")) cv.put("heal_hp_percent", Math.max(10, Math.min(95, b.optInt("heal_hp_percent", 60))));
                    if (b.has("pause_on_reflect")) cv.put("pause_on_reflect", b.optBoolean("pause_on_reflect") ? 1 : 0);
                    if (b.has("combat_rules_json")) {
                        Object rawRules = b.opt("combat_rules_json");
                        cv.put("combat_rules_json", rawRules instanceof JSONArray ? rawRules.toString() : b.optString("combat_rules_json", "[]"));
                    } else if (b.has("combat_rules") && b.optJSONArray("combat_rules") != null) {
                        cv.put("combat_rules_json", b.optJSONArray("combat_rules").toString());
                    }
                    if (b.has("packet_sniffer")) {
                        boolean sn = b.optBoolean("packet_sniffer");
                        cv.put("packet_sniffer", sn ? 1 : 0);
                        BotSession live = sessions.get(botId);
                        if (live != null) live.setSniffer(sn);
                    }
                    if (b.has("room_mode")) {
                        String rm = b.optString("room_mode", "private").toLowerCase(Locale.ROOT);
                        cv.put("room_mode", ("public".equals(rm) || "auto".equals(rm)) ? rm : "private");
                    }
                    if (b.has("private_room_number")) {
                        String rn = b.optString("private_room_number", "99999").replaceAll("[^0-9]", "");
                        cv.put("private_room_number", rn.isEmpty() ? "99999" : rn);
                    }
                    if (b.has("pacing_jitter_ms")) cv.put("pacing_jitter_ms", Math.max(0, Math.min(2500, b.optInt("pacing_jitter_ms", 0))));
                    if (b.has("anti_afk")) cv.put("anti_afk", b.optBoolean("anti_afk") ? 1 : 0);
                    if (b.has("safe_room_evade")) cv.put("safe_room_evade", b.optBoolean("safe_room_evade") ? 1 : 0);
                    if (b.has("safe_room_threshold")) cv.put("safe_room_threshold", Math.max(1, b.optInt("safe_room_threshold", 3)));
                    if (b.has("target_level")) cv.put("target_level", Math.min(100, Math.max(0, b.optInt("target_level", 0))));
                    if (b.has("stop_on_target_level")) cv.put("stop_on_target_level", b.optBoolean("stop_on_target_level") ? 1 : 0);
                    if (b.has("resume_from_checkpoint")) cv.put("resume_from_checkpoint", b.optBoolean("resume_from_checkpoint") ? 1 : 0);
                    if (b.has("task_queue_json")) {
                        Object tq = b.opt("task_queue_json");
                        cv.put("task_queue_json", tq instanceof JSONArray ? tq.toString() : b.optString("task_queue_json", "[]"));
                    } else if (b.has("task_queue") && b.optJSONArray("task_queue") != null) {
                        cv.put("task_queue_json", b.optJSONArray("task_queue").toString());
                    }
                    cv.put("updated_at", PanelDb.nowIso());
                    db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                    sendJson(out, 200, new JSONObject().put("bot", db.buildBotPayload(botId)));
                    return;
                }
            }
            if ("DELETE".equals(m)) {
                synchronized (lifecycle) {
                    stopBotLocked(botId, "Bot dihapus");
                    db.getWritableDatabase().delete("bots", "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                }
                sendJson(out, 200, new JSONObject().put("ok", true));
                return;
            }
        }
        if (p.matches("/api/bots/\\d+/start") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            try {
                JSONObject updated = startBotInternal(userId, botId, parseJson(req.body));
                sendJson(out, 200, new JSONObject().put("bot", updated));
            } catch (PanelHttpRequest.Invalid e) { throw e; }
            catch (Exception e) {
                sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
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
            long currentRun = latest == null ? 0 : latest.getLong("id");
            if (currentRun != parseLong(req.query.get("run"), 0)) after = 0;
            long next = after;
            if (latest != null) {
                long runId = currentRun;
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
        if (p.matches("/api/bots/\\d+/classes") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            JSONObject body = parseJson(req.body);
            String[] credentials = gameCredentials(userId, body);
            String un = credentials[0];
            String pw = credentials[1];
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
                synchronized (lifecycle) {
                    if (!sessions.containsKey(botId)) {
                        db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
                    }
                }
                JSONArray snapClasses = snap.optJSONArray("classes");
                JSONObject activeCls = null;
                if (snapClasses != null) {
                    for (int ci = 0; ci < snapClasses.length(); ci++) {
                        JSONObject ce = snapClasses.optJSONObject(ci);
                        if (ce != null && (ce.optBoolean("equipped") || activeCls == null)) activeCls = ce;
                    }
                }
                sendJson(out, 200, new JSONObject()
                    .put("live", true).put("character_id", chId).put("username", snap.optString("username"))
                    .put("server", snap.optString("server")).put("gold", snap.optLong("gold")).put("acs", snap.optLong("acs"))
                    .put("player_level", snap.isNull("player_level") ? JSONObject.NULL : snap.opt("player_level"))
                    .put("player_exp", snap.isNull("player_exp") ? JSONObject.NULL : snap.opt("player_exp"))
                    .put("player_exp_to_level", snap.isNull("player_exp_to_level") ? JSONObject.NULL : snap.opt("player_exp_to_level"))
                    .put("active_class", activeCls != null ? activeCls : JSONObject.NULL)
                    .put("items_count", snap.optJSONArray("items").length()).put("classes", snapClasses));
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
            requireOwnedBot(userId, botId);
            BotSession bs = sessions.get(botId);
            boolean refreshed = bs != null && bs.refreshInventory();
            if (!refreshed) throw new PanelHttpRequest.Invalid(409, "Refresh inventory belum dikonfirmasi AQW. Coba lagi tanpa menghentikan bot.");
            sendJson(out, 200, new JSONObject().put("ok", true).put("worker_notified", true));
            return;
        }
        if (p.matches("/api/bots/\\d+/bank") && "GET".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            sendJson(out, 200, getBankJson(userId, positiveId(bot, "character_id")));
            return;
        }
        if (p.matches("/api/bots/\\d+/purchase-decision") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            JSONObject b = parseJson(req.body);
            BotSession bs = sessions.get(botId);
            if (bs == null || bs.isStopping()) throw new PanelHttpRequest.Invalid(409, "Bot tidak sedang berjalan.");
            JSONObject res = bs.resolvePurchaseDecision(b.optString("purchase_id", ""), b.optBoolean("approve", false));
            if (!res.optBoolean("ok", false)) throw new PanelHttpRequest.Invalid(409, res.optString("error", "Keputusan pembelian gagal."));
            sendJson(out, 200, res);
            return;
        }
        if (p.matches("/api/bots/\\d+/bank-action") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            JSONObject b = parseJson(req.body);
            String action = b.optString("action", "");
            BotSession bs = sessions.get(botId);
            if (bs != null) {
                boolean confirmed;
                switch (action) {
                    case "load_bank": confirmed = bs.requestBankLoad(); break;
                    case "load_house": confirmed = bs.requestHouseLoad(); break;
                    case "to_bank": confirmed = bs.moveToBank(b.optString("item_id"), b.optString("char_item_id")); break;
                    case "to_inv": confirmed = bs.moveToInv(b.optString("item_id"), b.optString("char_item_id")); break;
                    case "house_to_bank": confirmed = bs.moveHouseToBank(b.optString("item_id"), b.optString("char_item_id")); break;
                    case "bank_to_house": confirmed = bs.moveBankToHouse(b.optString("item_id"), b.optString("char_item_id")); break;
                    case "auto_bank_ac":
                        sendJson(out, 200, new JSONObject().put("ok", true).put("moved", bs.autoBankAcItems()).put("live", true));
                        return;
                    default: throw new PanelHttpRequest.Invalid(400, "Aksi bank/house tidak dikenal.");
                }
                if (!confirmed) throw new PanelHttpRequest.Invalid(409, "Operasi bank/house belum dikonfirmasi AQW.");
                sendJson(out, 200, new JSONObject().put("ok", true).put("live", true));
            } else if ("load_bank".equals(action) || "load_house".equals(action)) {
                sendJson(out, 200, new JSONObject().put("ok", true).put("live", false).put("message", "Menampilkan cache lokal."));
            } else {
                throw new PanelHttpRequest.Invalid(409, "Nyalakan bot untuk memindahkan item di AQW.");
            }
            return;
        }
        if (p.matches("/api/bots/\\d+/sniffer") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            boolean enabled = parseJson(req.body).optBoolean("enabled", false);
            ContentValues cv = new ContentValues();
            cv.put("packet_sniffer", enabled ? 1 : 0);
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("bots", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
            BotSession bs = sessions.get(botId);
            if (bs != null) bs.setSniffer(enabled);
            sendJson(out, 200, new JSONObject().put("ok", true).put("packet_sniffer", enabled));
            return;
        }
        if (p.matches("/api/bots/\\d+/shop") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || bot.optLong("user_id") != userId) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            int shopId = parseJson(req.body).optInt("shop_id", 0);
            if (shopId <= 0) throw new PanelHttpRequest.Invalid(400, "Shop ID tidak valid.");
            Long charId = positiveId(bot, "character_id");
            if (charId == null) throw new PanelHttpRequest.Invalid(400, "Hubungkan bot ke karakter AQW lebih dulu.");
            BotSession bs = sessions.get(botId);
            JSONObject shopinfo;
            if (bs != null) {
                shopinfo = bs.loadShopLive(shopId);
            } else {
                String[] creds = gameCredentials(userId, new JSONObject().put("character_id", charId));
                if (creds[0].isEmpty() || creds[1].isEmpty()) throw new PanelHttpRequest.Invalid(400, "Password karakter tidak tersedia untuk memuat shop offline.");
                shopinfo = AqwApi.fetchShopSnapshot(creds[0], creds[1], bot.optString("server", ""), shopId);
            }
            if (shopinfo == null) throw new PanelHttpRequest.Invalid(502, "Gagal memuat Shop #" + shopId);
            JSONObject chJson = getBankJson(userId, charId);
            JSONArray inv = chJson.optJSONArray("items");
            JSONArray bank = chJson.optJSONArray("bank");
            JSONArray tempArr = chJson.optJSONArray("temp_inventory");
            Map<String, Integer> tempMap = new HashMap<>();
            if (tempArr != null) {
                for (int i = 0; i < tempArr.length(); i++) {
                    JSONObject te = tempArr.optJSONObject(i);
                    if (te != null) tempMap.put(ConditionEngine.itemKey(te.optString("name")), te.optInt("quantity", 0));
                }
            }
            long gold = chJson.optLong("gold", 0);
            long acs = chJson.optLong("acs", 0);
            JSONArray rawItems = shopinfo.optJSONArray("items");
            JSONArray normItems = new JSONArray();
            if (rawItems != null) {
                for (int i = 0; i < rawItems.length(); i++) {
                    JSONObject it = rawItems.optJSONObject(i);
                    if (it == null) continue;
                    JSONArray rawTurnin = it.optJSONArray("turnin");
                    JSONArray turnin = new JSONArray();
                    JSONArray missing = new JSONArray();
                    if (rawTurnin != null) {
                        for (int j = 0; j < rawTurnin.length(); j++) {
                            JSONObject t = rawTurnin.optJSONObject(j);
                            if (t == null) continue;
                            String tName = t.optString("sName", t.optString("name", "")).trim();
                            long need = Math.max(1L, t.optLong("iQty", t.optLong("qty", 1L)));
                            long haveInv = ConditionEngine.getScopedQty(inv, bank, tempMap, null, tName, "available");
                            long haveTotal = ConditionEngine.getScopedQty(inv, bank, tempMap, null, tName, "total");
                            long shortfall = Math.max(0L, need - haveInv);
                            JSONObject tj = new JSONObject().put("item_id", t.optString("ItemID", t.optString("item_id", "")))
                                .put("name", tName).put("need", need).put("have_inv", haveInv).put("have_total", haveTotal).put("shortfall", shortfall);
                            turnin.put(tj);
                            if (shortfall > 0) missing.put(tj);
                        }
                    }
                    long cost = Math.max(0L, it.optLong("iCost", it.optLong("cost", 0L)));
                    boolean isAc = it.optInt("bCoins", it.optInt("ac", 0)) != 0;
                    boolean affordable = isAc ? acs >= cost : gold >= cost;
                    normItems.put(new JSONObject()
                        .put("item_id", it.optString("ItemID", it.optString("item_id", "")))
                        .put("shop_item_id", it.optString("ShopItemID", it.optString("shop_item_id", "")))
                        .put("name", it.optString("sName", it.optString("name", "Unknown")))
                        .put("type", it.optString("sType", it.optString("type", "Item")))
                        .put("cost", cost).put("ac", isAc)
                        .put("upgrade", it.optInt("bUpg", 0) != 0)
                        .put("qty", Math.max(1, it.optInt("iQty", 1)))
                        .put("turnin", turnin).put("missing", missing)
                        .put("can_craft", missing.length() == 0 && affordable)
                        .put("affordable", affordable));
                }
            }
            sendJson(out, 200, new JSONObject().put("shop", new JSONObject()
                .put("shop_id", shopinfo.optInt("ShopID", shopId))
                .put("name", shopinfo.optString("sName", "Shop #" + shopId))
                .put("items", normItems)));
            return;
        }
        if (p.matches("/api/bots/\\d+/pause") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            BotSession bs = sessions.get(botId);
            if (bs == null || bs.isStopping()) throw new PanelHttpRequest.Invalid(409, "Bot tidak sedang berjalan.");
            boolean ok = bs.pause();
            sendJson(out, 200, new JSONObject().put("ok", ok).put("paused", bs.isPaused()));
            return;
        }
        if (p.matches("/api/bots/\\d+/resume") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            BotSession bs = sessions.get(botId);
            if (bs == null || bs.isStopping()) throw new PanelHttpRequest.Invalid(409, "Bot tidak sedang berjalan.");
            boolean ok = bs.resume();
            sendJson(out, 200, new JSONObject().put("ok", ok).put("paused", bs.isPaused()));
            return;
        }
        if (p.matches("/api/bots/\\d+/readiness") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            JSONObject bot = requireOwnedBot(userId, botId);
            JSONObject b = parseJson(req.body);
            Long sid = b.has("script_id") ? positiveId(b, "script_id") : positiveId(bot, "script_id");
            Long cid = b.has("character_id") ? positiveId(b, "character_id") : positiveId(bot, "character_id");
            JSONArray cmds = new JSONArray();
            String sName = "";
            boolean isAkiwek = false;
            if (!b.optString("inline_raw_content", "").isEmpty()) {
                String rawIn = b.optString("inline_raw_content");
                String fn = b.optString("inline_filename", "Uploaded");
                if (isAkiwekSource(rawIn, fn)) {
                    isAkiwek = true;
                    sName = fn;
                } else {
                    try {
                        cmds = GbotParser.parse(rawIn).commands;
                        sName = fn;
                    } catch (Exception ignored) {}
                }
            } else if (sid != null) {
                JSONObject sc = getScriptById(userId, sid);
                if (sc != null) {
                    isAkiwek = "akiwek-cs".equals(sc.optString("source_format"));
                    cmds = sc.optJSONArray("commands");
                    sName = sc.optString("name");
                }
            }
            JSONObject invSnap = getBankJson(userId, cid);
            Map<String, Integer> tempMap = new HashMap<>();
            JSONArray tempArr = invSnap.optJSONArray("temp_inventory");
            if (tempArr != null) {
                for (int i = 0; i < tempArr.length(); i++) {
                    JSONObject te = tempArr.optJSONObject(i);
                    if (te != null) tempMap.put(ConditionEngine.itemKey(te.optString("name")), te.optInt("quantity", 0));
                }
            }
            int lvl = 0;
            if (cid != null) {
                try (Cursor c = db.getReadableDatabase().rawQuery("SELECT level FROM characters WHERE id = ? AND user_id = ?", new String[]{String.valueOf(cid), String.valueOf(userId)})) {
                    if (c.moveToFirst() && !c.isNull(0)) lvl = c.getInt(0);
                }
            }
            JSONArray checks = ConditionEngine.buildPreStartReadiness(
                cmds, sName, invSnap.optJSONArray("items"), invSnap.optJSONArray("bank"),
                tempMap, invSnap.optJSONArray("reputation"), invSnap.optLong("gold", 0L),
                b.optString("stop_item", bot.optString("stop_item", "")),
                b.optInt("stop_qty", bot.optInt("stop_qty", 1)), lvl
            );
            if (isAkiwek) {
                JSONArray next = new JSONArray().put(new JSONObject()
                    .put("id", "akiwek_cs").put("label", "Akiwek C# (.cs)").put("status", "ok")
                    .put("detail", "Dieksekusi oleh AkiwekRunner CoreCLR"));
                for (int i = 0; i < checks.length(); i++) next.put(checks.get(i));
                checks = next;
            }
            sendJson(out, 200, new JSONObject().put("checks", checks));
            return;
        }
        if (p.matches("/api/bots/\\d+/bag-move-batch") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            BotSession bs = sessions.get(botId);
            if (bs == null || bs.isStopping()) throw new PanelHttpRequest.Invalid(409, "Nyalakan bot untuk memindahkan item di AQW.");
            JSONArray itemsArr = parseJson(req.body).optJSONArray("items");
            if (itemsArr == null || itemsArr.length() == 0) throw new PanelHttpRequest.Invalid(400, "Pilih minimal 1 item untuk dipindahkan.");
            int moved = 0;
            JSONArray failed = new JSONArray();
            for (int i = 0; i < Math.min(25, itemsArr.length()); i++) {
                JSONObject it = itemsArr.optJSONObject(i);
                if (it == null) continue;
                if (bs.moveToBank(it.optString("item_id"), it.optString("char_item_id"))) moved++;
                else failed.put(new JSONObject().put("name", it.optString("name", it.optString("item_id"))));
            }
            sendJson(out, 200, new JSONObject().put("ok", moved > 0).put("moved", moved).put("failed", failed));
            return;
        }
        if (p.matches("/api/bots/\\d+/craft") && "POST".equals(m)) {
            long botId = Long.parseLong(p.split("/")[3]);
            requireOwnedBot(userId, botId);
            BotSession bs = sessions.get(botId);
            if (bs == null || bs.isStopping()) throw new PanelHttpRequest.Invalid(409, "Nyalakan bot untuk menjalankan craft/beli langsung ke AQW.");
            JSONObject b = parseJson(req.body);
            JSONObject res = bs.craftOrBuyLive(b.optInt("shop_id", 0), b.optString("item", ""), b.optBoolean("approve_ac", false));
            sendJson(out, res.optBoolean("ok", false) ? 200 : 409, res);
            return;
        }

        // === SCRIPTS ===
        if ("GET".equals(m) && "/api/scripts/class-routes".equals(p)) {
            sendJson(out, 200, new JSONObject().put("routes", db.defaultClassRoutes));
            return;
        }
        if ("POST".equals(m) && "/api/scripts/class-route".equals(p)) {
            JSONObject b = parseJson(req.body);
            String rid = b.optString("route_id", "");
            JSONObject foundRoute = null;
            for (int i = 0; i < db.defaultClassRoutes.length(); i++) {
                JSONObject rt = db.defaultClassRoutes.optJSONObject(i);
                if (rt != null && rid.equals(rt.optString("id"))) { foundRoute = rt; break; }
            }
            if (foundRoute == null) throw new PanelHttpRequest.Invalid(404, "Rute class tidak ditemukan.");
            JSONArray scriptsList = listScripts(userId);
            JSONObject matched = null;
            String wantName = foundRoute.optString("script_name", "");
            for (int i = 0; i < scriptsList.length(); i++) {
                JSONObject sc = scriptsList.optJSONObject(i);
                if (sc != null && wantName.equals(sc.optString("name"))) { matched = getScriptById(userId, sc.optLong("id")); break; }
            }
            if (matched == null) throw new PanelHttpRequest.Invalid(404, "Script \"" + wantName + "\" belum ditemukan.");
            sendJson(out, 200, new JSONObject().put("route", foundRoute).put("script", matched)
                .put("start_stage_label", b.optString("start_stage_label", "")));
            return;
        }
        if ("GET".equals(m) && "/api/scripts/dailies".equals(p)) {
            JSONArray outList = new JSONArray();
            for (int i = 0; i < db.defaultDailyWeekly.length(); i++) {
                JSONObject d = db.defaultDailyWeekly.optJSONObject(i);
                if (d == null) continue;
                JSONObject copy = new JSONObject(d.toString());
                copy.put("status", "unknown");
                copy.put("step_count", d.optJSONArray("steps") != null ? d.optJSONArray("steps").length() : 0);
                outList.put(copy);
            }
            sendJson(out, 200, new JSONObject().put("dailies", outList));
            return;
        }
        if ("POST".equals(m) && "/api/scripts/daily-queue".equals(p)) {
            JSONObject b = parseJson(req.body);
            JSONArray ids = b.optJSONArray("ids");
            Set<String> want = new HashSet<>();
            if (ids != null) for (int i = 0; i < ids.length(); i++) want.add(ids.optString(i));
            List<JSONObject> selected = new ArrayList<>();
            for (int i = 0; i < db.defaultDailyWeekly.length(); i++) {
                JSONObject d = db.defaultDailyWeekly.optJSONObject(i);
                if (d != null && want.contains(d.optString("id"))) selected.add(d);
            }
            if (selected.isEmpty()) throw new PanelHttpRequest.Invalid(400, "Pilih minimal 1 misi Daily atau Weekly.");
            JSONArray cmds = new JSONArray();
            for (int i = 0; i < selected.size(); i++) {
                JSONObject entry = selected.get(i);
                String nextLabel = (i + 1 < selected.size()) ? ("daily_next_" + selected.get(i + 1).optString("id")) : "daily_end";
                cmds.put(new JSONObject().put("type", "label").put("name", "daily_" + entry.optString("id")));
                JSONObject guard = new JSONObject().put("type", "if_quest").put("match", "completed").put("goto", nextLabel);
                if (!entry.optString("field", "").isEmpty() && entry.has("index") && !entry.isNull("index")) {
                    guard.put("slot", -1).put("field", entry.optString("field")).put("index", entry.optInt("index"));
                    cmds.put(guard);
                } else if (entry.has("slot") && !entry.isNull("slot") && entry.optInt("slot", -1) >= 0) {
                    guard.put("slot", entry.optInt("slot")).put("value", Math.max(1, entry.optInt("value", 1)));
                    cmds.put(guard);
                } else if (entry.optInt("quest_id", 0) > 0) {
                    guard.put("quest_id", entry.optInt("quest_id"));
                    cmds.put(guard);
                }
                JSONArray steps = entry.optJSONArray("steps");
                if (steps != null) for (int s = 0; s < steps.length(); s++) cmds.put(steps.optJSONObject(s));
                cmds.put(new JSONObject().put("type", "label").put("name", nextLabel));
            }
            String raw = cmds.toString(2);
            GbotParser.ParsedScript ps = GbotParser.parse(raw);
            String name = b.optString("name", "Daily & Weekly Queue (" + selected.size() + " misi)").trim();
            String now = PanelDb.nowIso();
            ContentValues cv = new ContentValues();
            cv.put("user_id", userId);
            cv.put("name", name);
            cv.put("category", "Daily");
            cv.put("description", "Antrean otomatis Daily & Weekly (" + selected.size() + " misi)");
            cv.put("source_format", "json");
            cv.put("raw_content", raw);
            cv.put("commands_json", ps.commands.toString());
            cv.put("command_count", ps.commands.length());
            cv.put("updated_at", now);
            long existingId = -1;
            try (Cursor cur = db.getReadableDatabase().rawQuery("SELECT id FROM scripts WHERE user_id = ? AND name = ?", new String[]{String.valueOf(userId), name})) {
                if (cur.moveToFirst()) existingId = cur.getLong(0);
            }
            long sid;
            if (existingId > 0) {
                db.getWritableDatabase().update("scripts", cv, "id = ?", new String[]{String.valueOf(existingId)});
                sid = existingId;
            } else {
                cv.put("created_at", now);
                sid = db.getWritableDatabase().insert("scripts", null, cv);
            }
            sendJson(out, 201, new JSONObject().put("script", getScriptById(userId, sid)));
            return;
        }
        if ("POST".equals(m) && "/api/scripts/verify-quests".equals(p)) {
            verifyQuests(userId, parseJson(req.body), out);
            return;
        }
        if ("GET".equals(m) && "/api/scripts/library".equals(p)) {
            sendJson(out, 200, new JSONObject().put("files", listAkiwekLibrary()));
            return;
        }
        if ("POST".equals(m) && "/api/scripts/library".equals(p)) {
            JSONObject b = parseJson(req.body);
            try {
                JSONObject saved = saveAkiwekLibraryFile(b.optString("path", b.optString("filename", "")), b.optString("content", ""));
                sendJson(out, 201, new JSONObject().put("ok", true).put("file", saved));
            } catch (Exception e) {
                sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
            }
            return;
        }
        if ("DELETE".equals(m) && "/api/scripts/library".equals(p)) {
            String targetPath = req.query.containsKey("path") ? req.query.get("path") : parseJson(req.body).optString("path", "");
            sendJson(out, 200, new JSONObject().put("ok", deleteAkiwekLibraryFile(targetPath)));
            return;
        }
        if ("POST".equals(m) && "/api/scripts/library/import".equals(p)) {
            try {
                JSONObject b = parseJson(req.body);
                String rel = sanitizeAkiwekRelPath(b.optString("path", ""));
                java.io.File f = new java.io.File(db.getAkiwekScriptsDir(), rel);
                if (!f.exists()) { sendJson(out, 404, new JSONObject().put("error", "File .cs tidak ditemukan.")); return; }
                String content = readUtf8File(f);
                String checkRaw = AkiwekNativeBridge.checkScript(db.getAkiwekScriptsDir().getAbsolutePath(), f.getName(), content, db.getAkiwekCacheDir().getAbsolutePath());
                JSONObject check = new JSONObject(checkRaw);
                sendJson(out, 200, new JSONObject()
                    .put("filename", f.getName())
                    .put("name", f.getName().replaceAll("(?i)\\.cs$", ""))
                    .put("content", content)
                    .put("check", check));
            } catch (Exception e) {
                sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
            }
            return;
        }
        if ("GET".equals(m) && "/api/scripts".equals(p)) {
            sendJson(out, 200, new JSONObject()
                .put("scripts", listScripts(userId))
                .put("categories", db.defaultScriptCategories)
                .put("story_sagas", db.defaultStorySagas)
                .put("category_groups", db.defaultCategoryGroups));
            return;
        }
        if ("POST".equals(m) && ("/api/scripts/validate".equals(p) || "/api/scripts/check".equals(p))) {
            JSONObject b = parseJson(req.body);
            String raw = b.optString("raw_content", "");
            String fn = b.optString("filename", "script.gbot");
            if (isAkiwekSource(raw, fn)) {
                String resJson = AkiwekNativeBridge.checkScript(db.getAkiwekScriptsDir().getAbsolutePath(), fn.endsWith(".cs") ? fn : (fn + ".cs"), raw, db.getAkiwekCacheDir().getAbsolutePath());
                JSONObject rep = new JSONObject(resJson);
                boolean ok = rep.optBoolean("ok", false);
                rep.put("rejected", !ok);
                rep.put("filename", fn);
                sendJson(out, ok ? 200 : 422, rep);
                return;
            }
            JSONObject rep = GbotParser.analyze(raw);
            boolean ok = rep.optBoolean("ok", false);
            rep.put("rejected", !ok);
            sendJson(out, ok ? 200 : 422, rep);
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
                    String nm = b.optString("name", cur.optString("name")).trim();
                    String raw = b.has("raw_content") ? b.optString("raw_content") : cur.optString("raw_content");
                    boolean isAkiwek = "akiwek-cs".equals(b.optString("source_format")) || "akiwek-cs".equals(cur.optString("source_format")) || isAkiwekSource(raw, nm + ".gbot");
                    ContentValues cv = new ContentValues();
                    cv.put("name", nm);
                    cv.put("description", b.optString("description", cur.optString("description")).trim());
                    cv.put("category", b.optString("category", cur.optString("category")).trim());
                    cv.put("raw_content", raw);
                    if (isAkiwek) {
                        JSONObject rep = new JSONObject(AkiwekNativeBridge.checkScript(db.getAkiwekScriptsDir().getAbsolutePath(), nm + ".cs", raw, db.getAkiwekCacheDir().getAbsolutePath()));
                        if (!rep.optBoolean("ok", false)) { sendJson(out, 400, new JSONObject().put("error", rep.optString("reason", "Kompilasi C# Akiwek gagal."))); return; }
                        cv.put("source_format", "akiwek-cs");
                        cv.put("commands_json", "[]");
                        cv.put("command_count", 1);
                        cv.put("akiwek_meta_json", new JSONObject()
                            .put("mainType", rep.opt("mainType"))
                            .put("includes", rep.optJSONArray("includes"))
                            .put("options", rep.optJSONArray("options"))
                            .put("dontPreconfigure", rep.optBoolean("dontPreconfigure", false)).toString());
                    } else {
                        GbotParser.ParsedScript ps = GbotParser.parse(raw);
                        cv.put("source_format", ps.format);
                        cv.put("commands_json", ps.commands.toString());
                        cv.put("command_count", ps.commands.length());
                        cv.put("akiwek_meta_json", "{}");
                    }
                    cv.put("updated_at", PanelDb.nowIso());
                    db.getWritableDatabase().update("scripts", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
                    sendJson(out, 200, new JSONObject().put("script", getScriptById(userId, sid)));
                } catch (Exception e) {
                    sendJson(out, 400, new JSONObject().put("error", e.getMessage()));
                }
                return;
            }
            if ("DELETE".equals(m)) {
                synchronized (lifecycle) {
                    db.getWritableDatabase().delete("scripts", "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
                }
                sendJson(out, 200, new JSONObject().put("ok", true));
                return;
            }
        }
        if ("POST".equals(m) && "/api/scripts".equals(p)) {
            JSONObject b = parseJson(req.body);
            try {
                String raw = b.optString("raw_content", "");
                String nm = b.optString("name", "Custom Script").trim();
                String desc = b.optString("description", "").trim();
                String cat = b.optString("category", "").trim();
                if (cat.isEmpty()) cat = GbotParser.inferCategory(nm, desc);
                String now = PanelDb.nowIso();
                ContentValues cv = new ContentValues();
                cv.put("user_id", userId); cv.put("name", nm); cv.put("category", cat);
                cv.put("description", desc); cv.put("raw_content", raw);
                cv.put("created_at", now); cv.put("updated_at", now);
                if ("akiwek-cs".equals(b.optString("source_format")) || isAkiwekSource(raw, b.optString("filename", nm + ".gbot"))) {
                    JSONObject rep = new JSONObject(AkiwekNativeBridge.checkScript(db.getAkiwekScriptsDir().getAbsolutePath(), b.optString("filename", nm + ".cs"), raw, db.getAkiwekCacheDir().getAbsolutePath()));
                    if (!rep.optBoolean("ok", false)) { sendJson(out, 400, new JSONObject().put("error", rep.optString("reason", "Kompilasi C# Akiwek gagal."))); return; }
                    cv.put("source_format", "akiwek-cs");
                    cv.put("commands_json", "[]");
                    cv.put("command_count", 1);
                    cv.put("akiwek_meta_json", new JSONObject()
                        .put("mainType", rep.opt("mainType"))
                        .put("includes", rep.optJSONArray("includes"))
                        .put("options", rep.optJSONArray("options"))
                        .put("dontPreconfigure", rep.optBoolean("dontPreconfigure", false)).toString());
                } else {
                    GbotParser.ParsedScript ps = GbotParser.parse(raw);
                    cv.put("source_format", ps.format);
                    cv.put("commands_json", ps.commands.toString()); cv.put("command_count", ps.commands.length());
                    cv.put("akiwek_meta_json", "{}");
                }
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
            synchronized (lifecycle) {
                try (Cursor bots = db.getReadableDatabase().rawQuery("SELECT id FROM bots WHERE character_id = ? AND user_id = ?",
                        new String[]{String.valueOf(cid), String.valueOf(userId)})) {
                    while (bots.moveToNext()) {
                        if (sessions.containsKey(bots.getLong(0))) throw new PanelHttpRequest.Invalid(409, "Hentikan bot sebelum menghapus karakter.");
                    }
                }
                db.getWritableDatabase().delete("characters", "id = ? AND user_id = ?", new String[]{String.valueOf(cid), String.valueOf(userId)});
            }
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
            requireOwnedBot(userId, b.optLong("bot_id"));
            ContentValues cv = scheduleValues(userId, b);
            cv.put("user_id", userId);
            cv.put("bot_id", b.optLong("bot_id"));
            cv.put("created_at", PanelDb.nowIso());
            long id = db.getWritableDatabase().insertOrThrow("schedules", null, cv);
            sendJson(out, 201, new JSONObject().put("schedule", getScheduleById(userId, id)));
            return;
        }
        if (p.matches("/api/schedules/\\d+") && "PATCH".equals(m)) {
            long sid = Long.parseLong(p.split("/")[3]);
            JSONObject b = parseJson(req.body);
            JSONObject current = getScheduleById(userId, sid);
            if (current == null) throw new PanelHttpRequest.Invalid(404, "Jadwal tidak ditemukan.");
            for (String key : new String[]{"name", "script_id", "schedule_type", "run_time", "day_of_week", "interval_minutes", "enabled"}) {
                if (b.has(key)) current.put(key, b.get(key));
            }
            ContentValues cv = scheduleValues(userId, current);
            db.getWritableDatabase().update("schedules", cv, "id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)});
            sendJson(out, 200, new JSONObject().put("schedule", getScheduleById(userId, sid)));
            return;
        }
        if (p.matches("/api/schedules/\\d+/run-now") && "POST".equals(m)) {
            long sid = Long.parseLong(p.split("/")[3]);
            if (getScheduleById(userId, sid) == null) throw new PanelHttpRequest.Invalid(404, "Jadwal tidak ditemukan.");
            JSONObject result = scheduler != null ? scheduler.runSchedule(sid, userId, true) : new JSONObject().put("ok", false).put("error", "Scheduler tidak aktif.");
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
            ContentValues cv = new ContentValues();
            String discord = b.optString("discord_webhook_url", "").trim();
            if (b.optBoolean("clear_discord")) {
                cv.put("discord_webhook_enc", "");
            } else if (!discord.isEmpty()) {
                if (!Notifier.isDiscordWebhook(discord)) throw new PanelHttpRequest.Invalid(400, "URL Discord Webhook tidak valid.");
                cv.put("discord_webhook_enc", CryptoUtil.encryptSecret(discord));
            }
            String token = b.optString("telegram_bot_token", "").trim();
            if (b.optBoolean("clear_telegram")) {
                cv.put("telegram_token_enc", "");
                cv.put("telegram_chat_id", "");
            } else {
                if (!token.isEmpty()) {
                    if (!Notifier.isTelegramToken(token)) throw new PanelHttpRequest.Invalid(400, "Token Telegram tidak valid.");
                    cv.put("telegram_token_enc", CryptoUtil.encryptSecret(token));
                }
                if (b.has("telegram_chat_id")) cv.put("telegram_chat_id", b.optString("telegram_chat_id", "").trim());
            }
            JSONObject events = b.optJSONObject("events");
            if (events != null) cv.put("events_json", events.toString());
            cv.put("updated_at", PanelDb.nowIso());
            SQLiteDatabase writable = db.getWritableDatabase();
            writable.beginTransaction();
            try {
                if (writable.update("notification_settings", cv, "user_id = ?", new String[]{String.valueOf(userId)}) == 0) {
                    cv.put("user_id", userId);
                    writable.insertOrThrow("notification_settings", null, cv);
                }
                writable.setTransactionSuccessful();
            } finally { writable.endTransaction(); }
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
        synchronized (lifecycle) {
            if (!running) throw new PanelHttpRequest.Invalid(503, "Engine sedang berhenti.");
            if (opts.optBoolean("skip_active") && sessions.containsKey(botId)) return null;
            return startBotLocked(userId, botId, opts);
        }
    }

    private JSONObject startBotLocked(long userId, long botId, JSONObject opts) throws Exception {
        JSONObject bot = requireOwnedBot(userId, botId);
        validateLinks(userId, opts);

        String rawUser = opts.optString("username", "").trim();
        String rawPass = opts.optString("password", "");
        boolean saveVault = opts.optBoolean("save_to_vault", false);
        Long charId = positiveId(opts.has("character_id") ? opts : bot, "character_id");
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
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT username, password_enc FROM characters WHERE id = ? AND user_id = ?",
                    new String[]{String.valueOf(charId), String.valueOf(userId)})) {
                if (c.moveToFirst()) {
                    if (resolvedUser.isEmpty()) resolvedUser = c.getString(0);
                    if (resolvedPass.isEmpty()) resolvedPass = CryptoUtil.decryptSecret(c.getString(1));
                }
            }
        }
        if (resolvedUser.isEmpty() || resolvedPass.isEmpty()) {
            throw new Exception("Isi Username & Password AQW dulu di form Start.");
        }

        JSONArray commands = new JSONArray();
        String scriptName;
        String scriptCat = "";
        String sourceFormat = "simple-json";
        String akiwekRawContent = "";
        Long scriptId = positiveId(opts.has("script_id") ? opts : bot, "script_id");
        if (!opts.optString("inline_raw_content", "").isEmpty()) {
            String rawInline = opts.optString("inline_raw_content");
            String inlineFn = opts.optString("inline_filename", "Uploaded.gbot");
            if (isAkiwekSource(rawInline, inlineFn)) {
                JSONObject rep = new JSONObject(AkiwekNativeBridge.checkScript(db.getAkiwekScriptsDir().getAbsolutePath(), inlineFn.endsWith(".cs") ? inlineFn : (inlineFn + ".cs"), rawInline, db.getAkiwekCacheDir().getAbsolutePath()));
                if (!rep.optBoolean("ok", false)) throw new Exception(rep.optString("reason", "Kompilasi C# Akiwek gagal."));
                sourceFormat = "akiwek-cs";
                akiwekRawContent = rawInline;
                scriptName = inlineFn.replaceAll("(?i)\\.cs$", "");
                scriptId = null;
            } else {
                GbotParser.ParsedScript ps = GbotParser.parse(rawInline);
                commands = ps.commands;
                scriptName = inlineFn.replaceAll("(?i)\\.(gbot|json|txt)$", "");
                scriptId = null;
            }
        } else if (scriptId != null) {
            JSONObject sc = getScriptById(userId, scriptId);
            if (sc == null) throw new Exception("Script tidak ditemukan.");
            scriptName = sc.optString("name");
            scriptCat = sc.optString("category");
            sourceFormat = sc.optString("source_format", "simple-json");
            if ("akiwek-cs".equals(sourceFormat)) {
                akiwekRawContent = sc.optString("raw_content", "");
            } else {
                commands = GbotParser.restoreFarmScopes(sc.optJSONArray("commands"), sc.optString("raw_content", ""));
            }
        } else {
            throw new Exception("Pilih script dulu.");
        }
        String akiwekOptionsJson = opts.optJSONObject("akiwek_options") != null
            ? opts.optJSONObject("akiwek_options").toString()
            : bot.optString("akiwek_options_json", "{}");

        if (!running) throw new PanelHttpRequest.Invalid(503, "Engine sedang berhenti.");
        boolean forceLoop = "Reputation".equals(scriptCat) || "Class".equals(scriptCat);
        stopBotLocked(botId, "Restarted");

        ContentValues bv = new ContentValues();
        bv.put("status", "running");
        bv.put("server", opts.optString("server", bot.optString("server", "Artix")));
        if (scriptId != null) bv.put("script_id", scriptId); else bv.putNull("script_id");
        if (charId != null) bv.put("character_id", charId); else bv.putNull("character_id");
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
        bv.put("target_level", Math.min(100, Math.max(0, opts.optInt("target_level", bot.optInt("target_level", 0)))));
        bv.put("stop_on_target_level", opts.optBoolean("stop_on_target_level", bot.optBoolean("stop_on_target_level", false)) ? 1 : 0);
        bv.put("resume_from_checkpoint", opts.optBoolean("resume_from_checkpoint", bot.optBoolean("resume_from_checkpoint", true)) ? 1 : 0);
        bv.put("akiwek_options_json", akiwekOptionsJson);
        bv.put("updated_at", now);
        ContentValues rv = new ContentValues();
        rv.put("bot_id", botId); rv.put("script_name", scriptName);
        rv.put("aqw_user", resolvedUser); rv.put("server", bv.getAsString("server"));
        rv.put("state", "running"); rv.put("summary_json", "{}");
        rv.put("started_at", now); rv.put("created_at", now); rv.put("updated_at", now);
        SQLiteDatabase writable = db.getWritableDatabase();
        long runId;
        writable.beginTransaction();
        try {
            writable.update("bots", bv, "id = ? AND user_id = ?", new String[]{String.valueOf(botId), String.valueOf(userId)});
            runId = writable.insertOrThrow("bot_runs", null, rv);
            writable.setTransactionSuccessful();
        } finally { writable.endTransaction(); }

        JSONObject updatedBot = db.buildBotPayload(botId);
        updatedBot.put("resume_checkpoint_idx", Math.max(0, opts.optInt("resume_checkpoint_idx", 0)));
        updatedBot.put("start_stage_label", opts.optString("start_stage_label", ""));
        updatedBot.put("source_format", sourceFormat);
        updatedBot.put("akiwek_raw_content", akiwekRawContent);
        updatedBot.put("akiwek_options_json", akiwekOptionsJson);
        BotSession[] owner = new BotSession[1];
        BotSession session = new BotSession(db, updatedBot, runId, scriptName, scriptCat, commands, resolvedUser, resolvedPass, () -> {
            sessions.remove(botId, owner[0]);
            if (onSessionCountChanged != null) onSessionCountChanged.run();
            advanceTaskQueueIfEligible(userId, botId, runId);
        }, onSessionCountChanged);
        owner[0] = session;
        sessions.put(botId, session);
        if (onSessionCountChanged != null) onSessionCountChanged.run();
        session.start();
        SseHub.emit(botId, "status", "{\"bot\":" + updatedBot.toString() + "}");
        return updatedBot;
    }

    private void advanceTaskQueueIfEligible(long userId, long botId, long runId) {
        try {
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null || "running".equals(bot.optString("status"))) return;
            JSONObject latest = db.getLatestRun(botId);
            if (latest == null || latest.optLong("id") != runId) return;
            if (!latest.isNull("error") && !latest.optString("error", "").isEmpty()) return;
            String reason = latest.optString("stop_reason", "").toLowerCase(Locale.ROOT);
            if (reason.isEmpty() || reason.matches(".*(dihentikan|restarted|app shutdown|bot dihapus|ditolak|gagal|dibatalkan|timeout|stuck).*")) return;
            if (!reason.matches(".*(selesai|tercapai|rank 10|diperoleh).*")) return;

            JSONArray queue = bot.optJSONArray("task_queue");
            if (queue == null || queue.length() == 0) return;
            int curIdx = -1;
            int nextIdx = -1;
            for (int i = 0; i < queue.length(); i++) {
                JSONObject t = queue.optJSONObject(i);
                if (t == null) continue;
                String st = t.optString("status", "pending");
                if ("running".equals(st) && curIdx < 0) curIdx = i;
                else if ("pending".equals(st) && nextIdx < 0) nextIdx = i;
            }
            if (curIdx >= 0) queue.getJSONObject(curIdx).put("status", "done");
            if (nextIdx < 0) {
                ContentValues cv = new ContentValues();
                cv.put("task_queue_json", queue.toString());
                cv.put("updated_at", PanelDb.nowIso());
                db.getWritableDatabase().update("bots", cv, "id = ?", new String[]{String.valueOf(botId)});
                return;
            }
            JSONObject nextTask = queue.getJSONObject(nextIdx);
            nextTask.put("status", "running");
            ContentValues cv = new ContentValues();
            cv.put("task_queue_json", queue.toString());
            cv.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("bots", cv, "id = ?", new String[]{String.valueOf(botId)});
            JSONObject startOpts = new JSONObject();
            if (nextTask.has("script_id") && nextTask.optLong("script_id", 0) > 0) startOpts.put("script_id", nextTask.optLong("script_id"));
            if (!nextTask.optString("stop_item", "").isEmpty()) startOpts.put("stop_item", nextTask.optString("stop_item"));
            if (nextTask.optInt("stop_qty", 1) > 1) startOpts.put("stop_qty", nextTask.optInt("stop_qty", 1));
            if (nextTask.optInt("target_level", 0) > 0) {
                startOpts.put("target_level", nextTask.optInt("target_level"));
                startOpts.put("stop_on_target_level", true);
            }
            if (nextTask.optJSONObject("akiwek_options") != null) {
                startOpts.put("akiwek_options", nextTask.optJSONObject("akiwek_options"));
            }
            startBotInternal(userId, botId, startOpts);
        } catch (Exception e) {
            Log.w("AqwPanel", "Task queue advance skipped: " + e.getMessage());
        }
    }

    private void stopBotLocked(long botId, String reason) throws Exception {
        BotSession session = sessions.get(botId);
        if (session != null) {
            session.stop(reason);
            if (!session.awaitFinished(3000)) {
                throw new PanelHttpRequest.Invalid(409, "Bot masih menyelesaikan shutdown. Coba lagi sebentar.");
            }
        } else {
            ContentValues stopped = new ContentValues();
            stopped.put("status", "stopped");
            stopped.put("updated_at", PanelDb.nowIso());
            db.getWritableDatabase().update("bots", stopped, "id = ? AND status != 'stopped'", new String[]{String.valueOf(botId)});
        }
    }

    private String[] gameCredentials(long userId, JSONObject body) throws Exception {
        validateLinks(userId, body);
        String username = body.optString("username", "").trim();
        String password = body.optString("password", "");
        Long selected = positiveId(body, "character_id");
        if (selected != null && (username.isEmpty() || password.isEmpty())) {
            try (Cursor c = db.getReadableDatabase().rawQuery(
                    "SELECT username, password_enc FROM characters WHERE id = ? AND user_id = ?",
                    new String[]{String.valueOf(selected), String.valueOf(userId)})) {
                if (c.moveToFirst() && (username.isEmpty() || username.equalsIgnoreCase(c.getString(0)))) {
                    if (username.isEmpty()) username = c.getString(0);
                    if (password.isEmpty()) password = CryptoUtil.decryptSecret(c.getString(1));
                }
            }
        }
        return new String[]{username, password};
    }

    private void verifyQuests(long userId, JSONObject body, OutputStream out) throws Exception {
        String[] credentials = gameCredentials(userId, body);
        if (credentials[0].isEmpty() || credentials[1].isEmpty()) {
            throw new PanelHttpRequest.Invalid(400, "Isi username dan password AQW atau pilih karakter dari Vault.");
        }
        Map<String, Set<String>> usage = new LinkedHashMap<>();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT name, commands_json FROM scripts WHERE user_id = ? ORDER BY id",
                new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) {
                JSONArray commands = new JSONArray(c.getString(1));
                for (int i = 0; i < commands.length(); i++) {
                    JSONObject command = commands.optJSONObject(i);
                    if (command == null) continue;
                    String type = command.optString("type");
                    String id = command.optString("quest_id");
                    if (("quest_accept".equals(type) || "quest_complete".equals(type)) && id.matches("[1-9][0-9]{0,8}")) {
                        usage.computeIfAbsent(id, key -> new LinkedHashSet<>()).add(c.getString(0));
                    }
                }
            }
        }
        Set<String> wanted = new LinkedHashSet<>();
        JSONArray selected = body.optJSONArray("quest_ids");
        if (selected == null || selected.length() == 0) wanted.addAll(usage.keySet());
        else {
            for (int i = 0; i < selected.length(); i++) {
                String id = selected.optString(i).trim();
                if (id.matches("[1-9][0-9]{0,8}")) wanted.add(id);
            }
        }
        if (wanted.size() > QuestVerifier.MAX_QUESTS) throw new PanelHttpRequest.Invalid(400, "Terlalu banyak quest untuk satu pemeriksaan.");
        JSONObject report;
        try {
            report = QuestVerifier.verify(credentials[0], credentials[1], body.optString("server", ""), new ArrayList<>(wanted));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new PanelHttpRequest.Invalid(503, "Pemeriksaan quest dibatalkan.");
        } catch (Exception e) {
            Log.w("AqwPanel", "Quest verification failed: " + e.getClass().getSimpleName());
            throw new PanelHttpRequest.Invalid(502, "Quest tidak dapat diverifikasi dari server AQW.");
        }
        JSONArray results = report.getJSONArray("results");
        for (int i = 0; i < results.length(); i++) {
            JSONObject result = results.getJSONObject(i);
            Set<String> scripts = usage.get(result.getString("quest_id"));
            result.put("used_in", scripts == null ? new JSONArray() : new JSONArray(scripts));
        }
        sendJson(out, 200, report);
    }

    private JSONObject requireOwnedBot(long userId, long botId) throws Exception {
        JSONObject bot = db.buildBotPayload(botId);
        if (bot == null || bot.optLong("user_id") != userId) throw new PanelHttpRequest.Invalid(404, "Bot tidak ditemukan.");
        return bot;
    }

    private static Long positiveId(JSONObject obj, String key) {
        long id = obj.optLong(key, 0);
        return id > 0 ? Long.valueOf(id) : null;
    }

    private void validateLinks(long userId, JSONObject data) throws Exception {
        for (String key : new String[]{"script_id", "character_id"}) {
            if (!data.has(key) || data.isNull(key)) continue;
            Long id = positiveId(data, key);
            String table = "script_id".equals(key) ? "scripts" : "characters";
            if (id == null) throw new PanelHttpRequest.Invalid(400, "ID relasi tidak valid.");
            try (Cursor c = db.getReadableDatabase().rawQuery("SELECT 1 FROM " + table + " WHERE id = ? AND user_id = ?",
                    new String[]{String.valueOf(id), String.valueOf(userId)})) {
                if (!c.moveToFirst()) throw new PanelHttpRequest.Invalid(404, "Script atau karakter tidak ditemukan.");
            }
        }
    }

    private void handleSseStream(long botId, OutputStream out, Socket socket) throws Exception {
        try (SseHub.Subscription subscription = SseHub.subscribe(botId, socket)) {
            JSONObject bot = db.buildBotPayload(botId);
            if (bot == null) { sendJson(out, 404, new JSONObject().put("error", "Bot tidak ditemukan.")); return; }
            String headers = "HTTP/1.1 200 OK\r\n"
                + "Content-Type: text/event-stream; charset=utf-8\r\n"
                + "Cache-Control: no-cache, no-transform\r\n"
                + "Connection: keep-alive\r\n"
                + "Transfer-Encoding: chunked\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));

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

            while (running && !socket.isClosed()) {
                out.write(subscription.nextChunk());
                out.flush();
            }
            if (!socket.isClosed()) {
                out.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }
        }
    }

    private void serveStatic(PanelHttpRequest req, OutputStream out) throws Exception {
        boolean head = "HEAD".equals(req.method);
        if (!head && !"GET".equals(req.method)) {
            throw new PanelHttpRequest.Invalid(405, "Metode aset tidak diizinkan.");
        }
        String clean = "/".equals(req.path) ? "index.html" : req.path.substring(1);
        AssetManager am = ctx.getAssets();
        byte[] data = readAssetBytes(am, "www/" + clean);
        String mime = guessMime(clean);
        String accept = req.headers.getOrDefault("accept", "");
        if (data == null && accept.contains("text/html")
                && req.path.matches("/(?:dashboard|login|scripts|automation|settings/profile|bots/[0-9]+)/?")) {
            data = readAssetBytes(am, "www/index.html");
            mime = "text/html; charset=utf-8";
        }
        if (data == null) {
            if (head) out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            else sendText(out, 404, "text/plain", "Asset not found");
            return;
        }
        String hdr = "HTTP/1.1 200 OK\r\nContent-Type: " + mime + "\r\nContent-Length: " + data.length
            + "\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
        out.write(hdr.getBytes(StandardCharsets.US_ASCII));
        if (!head) out.write(data);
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

    private JSONObject authenticate(PanelHttpRequest req) {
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
            throw new IllegalStateException("Sesi panel tidak dapat dibaca.", e);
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

    private static boolean isNativeLogin(PanelHttpRequest request) {
        return java.security.MessageDigest.isEqual(
            APP_LOGIN_TOKEN.getBytes(StandardCharsets.US_ASCII),
            cookieValue(request, APP_LOGIN_COOKIE).getBytes(StandardCharsets.US_ASCII));
    }

    private String extractToken(PanelHttpRequest req) {
        String auth = req.headers.get("authorization");
        if (auth != null && auth.startsWith("Bearer ")) return auth.substring(7).trim();
        return cookieValue(req, COOKIE_NAME);
    }

    private static String cookieValue(PanelHttpRequest req, String name) {
        String cookie = req.headers.get("cookie");
        if (cookie == null) return "";
        for (String part : cookie.split(";")) {
            int eq = part.indexOf('=');
            if (eq > 0 && name.equals(part.substring(0, eq).trim())) return part.substring(eq + 1).trim();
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
            if (!snap.isNull("player_level")) cv.put("level", snap.optInt("player_level"));
            if (!snap.isNull("player_exp")) cv.put("exp", snap.optLong("player_exp"));
            if (!snap.isNull("player_exp_to_level")) cv.put("exp_to_level", snap.optLong("player_exp_to_level"));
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

    private static boolean isAkiwekSource(String raw, String filename) {
        if (filename != null && filename.trim().toLowerCase(Locale.ROOT).endsWith(".cs")) return true;
        if (raw == null) return false;
        return raw.contains("//cs_include") || raw.contains("using Akiwek.Core") || raw.contains("ScriptMain(IScriptInterface");
    }

    private static String sanitizeAkiwekRelPath(String raw) throws Exception {
        String p = String.valueOf(raw).trim().replace('\\', '/');
        if (p.toLowerCase(Locale.ROOT).startsWith("scripts/")) p = p.substring(8);
        String[] parts = p.split("/");
        List<String> clean = new ArrayList<>();
        for (String c : parts) {
            if (c.isEmpty() || ".".equals(c)) continue;
            if ("..".equals(c) || c.contains(":")) throw new Exception("Path library C# tidak valid.");
            clean.add(c);
        }
        if (clean.isEmpty() || p.startsWith("/")) throw new Exception("Path library C# tidak valid.");
        String joined = String.join("/", clean);
        if (!joined.toLowerCase(Locale.ROOT).endsWith(".cs")) throw new Exception("File library Akiwek harus .cs");
        return joined;
    }

    private JSONArray listAkiwekLibrary() {
        JSONArray out = new JSONArray();
        java.io.File root = db.getAkiwekScriptsDir();
        walkAkiwekDir(root, "", out);
        return out;
    }

    private static void walkAkiwekDir(java.io.File dir, String prefix, JSONArray out) {
        java.io.File[] children = dir.listFiles();
        if (children == null) return;
        java.util.Arrays.sort(children, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
        for (java.io.File f : children) {
            if (f.getName().startsWith(".")) continue;
            String rel = prefix.isEmpty() ? f.getName() : (prefix + "/" + f.getName());
            if (f.isDirectory()) walkAkiwekDir(f, rel, out);
            else if (f.getName().toLowerCase(Locale.ROOT).endsWith(".cs")) {
                try {
                    out.put(new JSONObject().put("path", "Scripts/" + rel).put("rel_path", rel).put("size", f.length()));
                } catch (Exception ignored) {}
            }
        }
    }

    private JSONObject saveAkiwekLibraryFile(String rawRel, String content) throws Exception {
        String clean = sanitizeAkiwekRelPath(rawRel);
        java.io.File root = db.getAkiwekScriptsDir();
        java.io.File dest = new java.io.File(root, clean);
        if (dest.getParentFile() != null) dest.getParentFile().mkdirs();
        try (java.io.FileOutputStream fos = new java.io.FileOutputStream(dest)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        }
        return new JSONObject().put("path", "Scripts/" + clean).put("rel_path", clean).put("size", dest.length());
    }

    private boolean deleteAkiwekLibraryFile(String rawRel) {
        try {
            String clean = sanitizeAkiwekRelPath(rawRel);
            java.io.File dest = new java.io.File(db.getAkiwekScriptsDir(), clean);
            return dest.exists() && dest.delete();
        } catch (Exception e) { return false; }
    }

    private static String readUtf8File(java.io.File f) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (java.io.FileInputStream fis = new java.io.FileInputStream(f)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) bos.write(buf, 0, n);
        }
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private void handleAkiwekBridgeRequest(PanelHttpRequest req, OutputStream out) throws Exception {
        // /internal/akiwek/<sessionId>/<endpoint>
        String[] segs = req.path.split("/");
        if (segs.length < 5) { sendJson(out, 404, new JSONObject().put("ok", false)); return; }
        String sid = segs[3];
        String endpoint = segs[4];
        BotSession target = null;
        for (BotSession bs : sessions.values()) {
            if (sid.equals(bs.getAkiwekSessionId())) { target = bs; break; }
        }
        if (target == null) { sendJson(out, 410, new JSONObject().put("ok", false).put("stop", true)); return; }
        String auth = req.headers.getOrDefault("authorization", "");
        String tok = auth.startsWith("Bearer ") ? auth.substring(7).trim() : "";
        if (tok.isEmpty() || !java.security.MessageDigest.isEqual(tok.getBytes(StandardCharsets.UTF_8), target.getAkiwekBridgeToken().getBytes(StandardCharsets.UTF_8))) {
            sendJson(out, 401, new JSONObject().put("ok", false));
            return;
        }
        if ("GET".equals(req.method) && "state".equals(endpoint)) {
            JSONObject resp = new JSONObject().put("stop", target.isStopping()).put("state", target.buildAkiwekHostState());
            sendJson(out, 200, resp);
            return;
        }
        JSONObject b = parseJson(req.body);
        if ("log".equals(endpoint)) { target.logFromAkiwek(b.optString("message", "")); sendJson(out, 200, new JSONObject().put("ok", true)); return; }
        if ("stage".equals(endpoint)) { target.stageFromAkiwek(b.optString("stage", "")); sendJson(out, 200, new JSONObject().put("ok", true)); return; }
        if ("stop".equals(endpoint)) {
            target.notifyAkiwekFinished();
            if (!target.isStopping()) target.stop(b.optString("reason", "Script Akiwek selesai"));
            sendJson(out, 200, new JSONObject().put("ok", true));
            return;
        }
        if ("action".equals(endpoint)) {
            sendJson(out, 200, target.handleAkiwekAction(b));
            return;
        }
        sendJson(out, 404, new JSONObject().put("ok", false));
    }

    private static String resolveScriptSubGroup(String category, String name, JSONObject sm) {
        String subGroup = sm == null ? "" : sm.optString("sub_group", "");
        if (!subGroup.isEmpty()) return subGroup;
        String saga = sm == null ? "" : sm.optString("saga", "");
        if (!saga.isEmpty()) return saga;
        String nl = name == null ? "" : name.toLowerCase(Locale.US);
        if ("Story".equalsIgnoreCase(category)) {
            if (nl.contains("all stories") || nl.contains("13 lords of chaos (full route)")) return "All Stories & Utama";
            if (nl.contains("chaos lord") || nl.contains("oaklore") || nl.contains("drakath")) return "Lords of Chaos";
            if (nl.contains("seraphic war")) return "Legion";
            return "";
        }
        if ("Reputation".equalsIgnoreCase(category)) {
            if (nl.contains("master")) return "Master / All-In-One";
            if (nl.contains("saga") || nl.contains("story")) return "Story & Saga Factions";
            return "Standard Factions";
        }
        if ("Legion".equalsIgnoreCase(category)) {
            if (nl.contains("revenant")) return "Legion Revenant";
            if (nl.contains("token") || nl.contains("dage") || nl.contains("undead legion")) return "Legion Token & Core";
            return "Legion Gear & Quests";
        }
        if ("Class".equalsIgnoreCase(category)) {
            if (nl.contains("calendar") || nl.contains("chronomancer") || nl.contains("chrono")) return "Calendar & Chrono";
            if (nl.contains("endgame") || nl.contains("revenant") || nl.contains("highlord") || nl.contains("archmage") || nl.contains("dragon of time")) return "Endgame & Special";
            return "Class & Faction Unlock";
        }
        return "";
    }

    private static boolean isMemberOnlyScript(String name, JSONObject sm) {
        if (sm != null && sm.optBoolean("member_only", false)) return true;
        String nl = name == null ? "" : name.toLowerCase(Locale.US);
        return nl.contains("[mem]") || nl.contains("[member]") || nl.contains("upholder");
    }

    private JSONArray listScripts(long userId) {
        JSONArray out = new JSONArray();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, name, category, description, source_format, command_count, commands_json, akiwek_meta_json, updated_at FROM scripts WHERE user_id = ? ORDER BY category ASC, name ASC", new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) {
                try {
                    JSONObject sm = new JSONObject();
                    try { if (!c.isNull(7) && !c.getString(7).isEmpty()) sm = new JSONObject(c.getString(7)); } catch (Exception ignored) {}
                    String cat = c.getString(2);
                    String name = c.getString(1);
                    String subGroup = resolveScriptSubGroup(cat, name, sm);
                    out.put(new JSONObject()
                        .put("id", c.getLong(0)).put("name", name).put("category", cat)
                        .put("saga", subGroup)
                        .put("sub_group", subGroup)
                        .put("member_only", isMemberOnlyScript(name, sm))
                        .put("description", c.getString(3)).put("source_format", c.getString(4))
                        .put("command_count", c.getInt(5)).put("commands", new JSONArray(c.getString(6)))
                        .put("akiwek_meta", sm)
                        .put("updated_at", c.getString(8)));
                } catch (Exception ignored) {}
            }
        }
        return out;
    }

    private JSONObject getScriptById(long userId, long sid) {
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, name, category, description, source_format, command_count, commands_json, raw_content, akiwek_meta_json, updated_at FROM scripts WHERE id = ? AND user_id = ?", new String[]{String.valueOf(sid), String.valueOf(userId)})) {
            if (c.moveToFirst()) {
                try {
                    JSONObject sm = new JSONObject();
                    try { if (!c.isNull(8) && !c.getString(8).isEmpty()) sm = new JSONObject(c.getString(8)); } catch (Exception ignored) {}
                    String cat = c.getString(2);
                    String name = c.getString(1);
                    String subGroup = resolveScriptSubGroup(cat, name, sm);
                    return new JSONObject().put("id", c.getLong(0)).put("name", name).put("category", cat)
                        .put("saga", subGroup)
                        .put("sub_group", subGroup)
                        .put("member_only", isMemberOnlyScript(name, sm))
                        .put("description", c.getString(3)).put("source_format", c.getString(4))
                        .put("command_count", c.getInt(5)).put("commands", new JSONArray(c.getString(6)))
                        .put("raw_content", c.getString(7)).put("akiwek_meta", sm).put("updated_at", c.getString(9));
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private JSONArray listCharactersWithClasses(long userId) {
        JSONArray out = new JSONArray();
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT id, username, note, gold, acs, password_enc, inventory_json, updated_at, level, exp, exp_to_level FROM characters WHERE user_id = ? ORDER BY username ASC", new String[]{String.valueOf(userId)})) {
            while (c.moveToNext()) {
                try {
                    JSONArray inv = new JSONArray(c.getString(6));
                    JSONArray classes = new JSONArray();
                    for (int i = 0; i < inv.length(); i++) {
                        JSONObject it = inv.optJSONObject(i);
                        if (it != null && ("Class".equals(it.optString("type")) || "ar".equalsIgnoreCase(it.optString("slot")))) {
                            classes.put(ConditionEngine.normalizeClassProgress(
                                it.optString("name"),
                                it.optLong("quantity", 0L),
                                it.optBoolean("equipped"),
                                0L));
                        }
                    }
                    String savedPassword = c.getString(5);
                    JSONObject activeCls = ConditionEngine.pickActiveClass(inv, "", null);
                    out.put(new JSONObject().put("id", c.getLong(0)).put("username", c.getString(1)).put("note", c.getString(2))
                        .put("gold", c.getLong(3)).put("acs", c.getLong(4))
                        .put("player_level", c.isNull(8) ? JSONObject.NULL : c.getInt(8))
                        .put("player_exp", c.isNull(9) ? JSONObject.NULL : c.getLong(9))
                        .put("player_exp_to_level", c.isNull(10) ? JSONObject.NULL : c.getLong(10))
                        .put("active_class", activeCls != null ? activeCls : JSONObject.NULL)
                        .put("has_password", !savedPassword.isEmpty())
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
        if (charId == null) return new JSONObject().put("gold", 0).put("gold_cap", ConditionEngine.GOLD_CAP).put("acs", 0).put("bag_slots", 60).put("bank_slots", 100).put("house_slots", 20).put("items", new JSONArray()).put("bank", new JSONArray()).put("house", new JSONArray()).put("sold_items", new JSONArray()).put("temp_inventory", new JSONArray()).put("near_gold_cap", false).put("near_bag_full", false);
        try (Cursor c = db.getReadableDatabase().rawQuery("SELECT username, gold, acs, bag_slots, bank_slots, house_slots, inventory_json, bank_json, house_json, sold_items_json, temp_inventory_json, reputation_json FROM characters WHERE id = ? AND user_id = ?", new String[]{String.valueOf(charId), String.valueOf(userId)})) {
            if (!c.moveToFirst()) return new JSONObject().put("gold", 0).put("gold_cap", ConditionEngine.GOLD_CAP).put("items", new JSONArray()).put("bank", new JSONArray()).put("house", new JSONArray()).put("sold_items", new JSONArray()).put("temp_inventory", new JSONArray());
            JSONArray items = new JSONArray(c.getString(6));
            int slots = c.getInt(3);
            long g = c.getLong(1);
            return new JSONObject().put("username", c.getString(0)).put("gold", g).put("gold_cap", ConditionEngine.GOLD_CAP)
                .put("acs", c.getLong(2)).put("bag_slots", slots).put("bank_slots", c.getInt(4)).put("house_slots", c.getInt(5))
                .put("items", items).put("bank", new JSONArray(c.getString(7))).put("house", new JSONArray(c.getString(8)))
                .put("sold_items", new JSONArray(c.getString(9))).put("temp_inventory", new JSONArray(c.getString(10)))
                .put("reputation", new JSONArray(c.getString(11)))
                .put("near_gold_cap", ConditionEngine.isNearGoldCap(g)).put("near_bag_full", ConditionEngine.isBagNearFull(items.length(), slots));
        }
    }

    private ContentValues scheduleValues(long userId, JSONObject data) throws Exception {
        validateLinks(userId, data);
        String name = data.optString("name", "").trim();
        String type = data.optString("schedule_type", "daily");
        String time = data.optString("run_time", "05:00").trim();
        if (name.isEmpty() || (!"daily".equals(type) && !"weekly".equals(type) && !"interval".equals(type))) {
            throw new PanelHttpRequest.Invalid(400, "Nama atau jenis jadwal tidak valid.");
        }
        if (!"interval".equals(type) && !time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
            throw new PanelHttpRequest.Invalid(400, "Waktu jadwal harus HH:mm UTC.");
        }
        Integer day = "weekly".equals(type) ? scheduleInt(data, "day_of_week", 1, 0, 6) : null;
        Integer mins = "interval".equals(type) ? scheduleInt(data, "interval_minutes", 60, 5, 525600) : null;
        ContentValues cv = new ContentValues();
        cv.put("name", name); cv.put("schedule_type", type); cv.put("run_time", time);
        cv.put("script_id", positiveId(data, "script_id"));
        cv.put("day_of_week", day); cv.put("interval_minutes", mins);
        cv.put("enabled", data.optBoolean("enabled", true) ? 1 : 0);
        cv.put("next_run_at", Scheduler.computeNextRunAt(type, time, day, mins, System.currentTimeMillis()));
        cv.put("updated_at", PanelDb.nowIso());
        return cv;
    }

    private static int scheduleInt(JSONObject data, String key, int fallback, int min, int max) throws Exception {
        String raw = data.isNull(key) ? String.valueOf(fallback) : data.optString(key);
        if (!raw.matches("[0-9]{1,6}")) throw new PanelHttpRequest.Invalid(400, "Angka jadwal tidak valid.");
        int number = Integer.parseInt(raw);
        if (number < min || number > max) throw new PanelHttpRequest.Invalid(400, "Angka jadwal di luar batas.");
        return number;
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

    private static JSONObject parseJson(String raw) throws org.json.JSONException {
        return raw.trim().isEmpty() ? new JSONObject() : new JSONObject(raw);
    }
    private static long parseLong(String s, long def) { try { return Long.parseLong(s); } catch (Exception e) { return def; } }

    private static void sendJson(OutputStream out, int code, JSONObject obj) throws Exception { sendJson(out, code, obj, null); }
    private static void sendJson(OutputStream out, int code, JSONObject obj, String setCookie) throws Exception {
        byte[] bytes = obj.toString().getBytes(StandardCharsets.UTF_8);
        String reason;
        switch (code) {
            case 200: reason = "OK"; break;
            case 201: reason = "Created"; break;
            case 400: reason = "Bad Request"; break;
            case 401: reason = "Unauthorized"; break;
            case 403: reason = "Forbidden"; break;
            case 404: reason = "Not Found"; break;
            case 405: reason = "Method Not Allowed"; break;
            case 408: reason = "Request Timeout"; break;
            case 409: reason = "Conflict"; break;
            case 413: reason = "Content Too Large"; break;
            case 417: reason = "Expectation Failed"; break;
            case 431: reason = "Request Header Fields Too Large"; break;
            case 501: reason = "Not Implemented"; break;
            case 502: reason = "Bad Gateway"; break;
            case 503: reason = "Service Unavailable"; break;
            default: reason = "Internal Server Error";
        }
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
