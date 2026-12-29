package com.aqwbot.panel;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import android.content.res.AssetManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

public final class PanelDb extends SQLiteOpenHelper {
    private static final String DB_NAME = "panel.db";
    private static final int DB_VERSION = 7;
    private static final String BOOTSTRAP_PREFS = "panel_bootstrap";
    private static final String BOOTSTRAP_PASSWORD = "initial_password";
    private static final String BOOTSTRAP_USER = "initial_user";
    private final Context appCtx;
    public final JSONArray defaultServers;
    public final JSONArray defaultFactions;
    public final JSONArray defaultCategories;
    public final JSONArray defaultDailyWeekly;
    public final JSONArray defaultClassRoutes;
    public final JSONArray defaultStorySagas;
    public final JSONObject defaultCategoryGroups;
    public final JSONArray defaultScriptCategories;

    public PanelDb(Context ctx) {
        super(ctx.getApplicationContext(), DB_NAME, null, DB_VERSION);
        this.appCtx = ctx.getApplicationContext();
        this.defaultServers = readAssetJsonArray("seed/servers.json");
        this.defaultFactions = readAssetJsonArray("seed/factions.json");
        this.defaultCategories = readAssetJsonArray("seed/categories.json");
        this.defaultDailyWeekly = readAssetJsonArray("seed/daily-weekly.json");
        this.defaultClassRoutes = readAssetJsonArray("seed/class-routes.json");
        this.defaultStorySagas = readAssetJsonArray("seed/story-sagas.json");
        this.defaultCategoryGroups = readAssetJsonObject("seed/category-groups.json");
        this.defaultScriptCategories = new JSONArray(java.util.Arrays.asList(
            "Story", "Class", "Reputation", "Legion", "Farming", "Endgame", "Daily", "Custom"
        ));
        ensureSeeded();
    }

    private JSONArray readAssetJsonArray(String path) {
        try {
            AssetManager am = appCtx.getAssets();
            try (InputStream is = am.open(path)) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                for (int count; (count = is.read(chunk)) != -1;) bytes.write(chunk, 0, count);
                return new JSONArray(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
            }
        } catch (Exception e) {
            throw new IllegalStateException("Aset seed tidak terbaca: " + path, e);
        }
    }

    private JSONObject readAssetJsonObject(String path) {
        try {
            AssetManager am = appCtx.getAssets();
            try (InputStream is = am.open(path)) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                for (int count; (count = is.read(chunk)) != -1;) bytes.write(chunk, 0, count);
                return new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
            }
        } catch (Exception e) {
            throw new IllegalStateException("Aset seed tidak terbaca: " + path, e);
        }
    }

    static final String INITIAL_PIN = "1234";

    long bootstrapUserId() {
        return appCtx.getSharedPreferences(BOOTSTRAP_PREFS, Context.MODE_PRIVATE).getLong(BOOTSTRAP_USER, 0);
    }

    void clearBootstrapPassword(long userId) {
        SharedPreferences prefs = appCtx.getSharedPreferences(BOOTSTRAP_PREFS, Context.MODE_PRIVATE);
        if (prefs.getLong(BOOTSTRAP_USER, 0) == userId) {
            prefs.edit().remove(BOOTSTRAP_PASSWORD).remove(BOOTSTRAP_USER).apply();
        }
    }

    public static String nowIso() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    public static String nowTime() {
        return new SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date());
    }

    @Override
    public void onConfigure(SQLiteDatabase db) {
        super.onConfigure(db);
        db.setForeignKeyConstraintsEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS users ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE, "
            + "name TEXT NOT NULL, password_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS sessions ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, "
            + "expires_at INTEGER NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS characters ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT NOT NULL, "
            + "password_enc TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', gold INTEGER NOT NULL DEFAULT 0, "
            + "acs INTEGER NOT NULL DEFAULT 0, level INTEGER, exp INTEGER, exp_to_level INTEGER, "
            + "inventory_json TEXT NOT NULL DEFAULT '[]', reputation_json TEXT NOT NULL DEFAULT '[]', "
            + "bank_json TEXT NOT NULL DEFAULT '[]', temp_inventory_json TEXT NOT NULL DEFAULT '[]', "
            + "house_json TEXT NOT NULL DEFAULT '[]', house_slots INTEGER NOT NULL DEFAULT 100, sold_items_json TEXT NOT NULL DEFAULT '[]', "
            + "bag_slots INTEGER NOT NULL DEFAULT 60, bank_slots INTEGER NOT NULL DEFAULT 100, "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS scripts ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, "
            + "category TEXT NOT NULL DEFAULT 'Custom', description TEXT NOT NULL DEFAULT '', "
            + "source_format TEXT NOT NULL DEFAULT 'simple-json', raw_content TEXT NOT NULL, "
            + "commands_json TEXT NOT NULL, command_count INTEGER NOT NULL DEFAULT 0, "
            + "akiwek_meta_json TEXT NOT NULL DEFAULT '{}', "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS bots ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, label TEXT NOT NULL, "
            + "status TEXT NOT NULL DEFAULT 'stopped', server TEXT NOT NULL DEFAULT 'Artix', "
            + "script_id INTEGER, character_id INTEGER, auto_reconnect INTEGER NOT NULL DEFAULT 1, "
            + "loop_script INTEGER NOT NULL DEFAULT 1, allow_sell INTEGER NOT NULL DEFAULT 0, "
            + "selected_class TEXT NOT NULL DEFAULT '', combat_mode TEXT NOT NULL DEFAULT 'auto', "
            + "auto_enhance INTEGER NOT NULL DEFAULT 0, enhance_type TEXT NOT NULL DEFAULT 'auto', "
            + "stop_item TEXT NOT NULL DEFAULT '', stop_qty INTEGER NOT NULL DEFAULT 1, "
            + "drop_mode TEXT NOT NULL DEFAULT 'all', drop_whitelist TEXT NOT NULL DEFAULT '', "
            + "drop_blacklist TEXT NOT NULL DEFAULT '', auto_bank_ac INTEGER NOT NULL DEFAULT 0, "
            + "watchdog_timeout_sec INTEGER NOT NULL DEFAULT 180, auto_server_hop INTEGER NOT NULL DEFAULT 1, "
            + "auto_boost_xp INTEGER NOT NULL DEFAULT 0, auto_boost_gold INTEGER NOT NULL DEFAULT 0, "
            + "auto_boost_rep INTEGER NOT NULL DEFAULT 0, auto_boost_cp INTEGER NOT NULL DEFAULT 0, "
            + "pull_boost_from_bank INTEGER NOT NULL DEFAULT 1, auto_potion INTEGER NOT NULL DEFAULT 0, "
            + "potion_name TEXT NOT NULL DEFAULT 'Potent Revitalize Elixir', potion_hp_percent INTEGER NOT NULL DEFAULT 55, "
            + "potion_cooldown_sec INTEGER NOT NULL DEFAULT 15, reactive_combat INTEGER NOT NULL DEFAULT 1, "
            + "heal_hp_percent INTEGER NOT NULL DEFAULT 60, pause_on_reflect INTEGER NOT NULL DEFAULT 1, "
            + "combat_rules_json TEXT NOT NULL DEFAULT '[]', packet_sniffer INTEGER NOT NULL DEFAULT 0, "
            + "room_mode TEXT NOT NULL DEFAULT 'private', private_room_number INTEGER NOT NULL DEFAULT 99999, "
            + "pacing_jitter_ms INTEGER NOT NULL DEFAULT 0, anti_afk INTEGER NOT NULL DEFAULT 1, "
            + "safe_room_evade INTEGER NOT NULL DEFAULT 0, safe_room_threshold INTEGER NOT NULL DEFAULT 1, "
            + "target_level INTEGER NOT NULL DEFAULT 0, stop_on_target_level INTEGER NOT NULL DEFAULT 0, "
            + "resume_from_checkpoint INTEGER NOT NULL DEFAULT 1, task_queue_json TEXT NOT NULL DEFAULT '[]', "
            + "akiwek_options_json TEXT NOT NULL DEFAULT '{}', "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS bot_runs ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL, script_name TEXT NOT NULL, "
            + "aqw_user TEXT NOT NULL, server TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'running', "
            + "stop_reason TEXT, error TEXT, summary_json TEXT NOT NULL, started_at TEXT NOT NULL, "
            + "finished_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, "
            + "FOREIGN KEY(bot_id) REFERENCES bots(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS bot_logs ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL, seq INTEGER NOT NULL, "
            + "text TEXT NOT NULL, time TEXT NOT NULL, FOREIGN KEY(run_id) REFERENCES bot_runs(id) ON DELETE CASCADE)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_bot_logs_run_seq ON bot_logs(run_id, seq)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_bot_runs_bot ON bot_runs(bot_id, id DESC)");
        db.execSQL("CREATE TABLE IF NOT EXISTS schedules ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, bot_id INTEGER NOT NULL, "
            + "script_id INTEGER, name TEXT NOT NULL, schedule_type TEXT NOT NULL DEFAULT 'daily', "
            + "run_time TEXT NOT NULL DEFAULT '05:00', day_of_week INTEGER, interval_minutes INTEGER, "
            + "enabled INTEGER NOT NULL DEFAULT 1, last_run_at TEXT, next_run_at TEXT, last_status TEXT, "
            + "created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, "
            + "FOREIGN KEY(bot_id) REFERENCES bots(id) ON DELETE CASCADE)");
        db.execSQL("CREATE TABLE IF NOT EXISTS notification_settings ("
            + "id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE, "
            + "discord_webhook_enc TEXT NOT NULL DEFAULT '', telegram_token_enc TEXT NOT NULL DEFAULT '', "
            + "telegram_chat_id TEXT NOT NULL DEFAULT '', "
            + "events_json TEXT NOT NULL DEFAULT '{\"class_unlocked\":true,\"rank10\":true,\"rare_drop\":true,\"bot_stopped\":true,\"watchdog_hop\":true,\"gold_cap\":true,\"bag_full\":true}', "
            + "updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)");
        addReferenceCleanup(db);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if (oldVersion < 2) addReferenceCleanup(db);
        if (oldVersion < 3) {
            java.util.Set<String> cols = new java.util.HashSet<>();
            try (Cursor tc = db.rawQuery("PRAGMA table_info(characters)", null)) {
                while (tc.moveToNext()) cols.add(tc.getString(1));
            }
            if (!cols.contains("level")) db.execSQL("ALTER TABLE characters ADD COLUMN level INTEGER");
            if (!cols.contains("exp")) db.execSQL("ALTER TABLE characters ADD COLUMN exp INTEGER");
            if (!cols.contains("exp_to_level")) db.execSQL("ALTER TABLE characters ADD COLUMN exp_to_level INTEGER");
        }
        if (oldVersion < 4) {
            java.util.Set<String> ccols = new java.util.HashSet<>();
            try (Cursor tc = db.rawQuery("PRAGMA table_info(characters)", null)) {
                while (tc.moveToNext()) ccols.add(tc.getString(1));
            }
            if (!ccols.contains("house_json")) db.execSQL("ALTER TABLE characters ADD COLUMN house_json TEXT NOT NULL DEFAULT '[]'");
            if (!ccols.contains("house_slots")) db.execSQL("ALTER TABLE characters ADD COLUMN house_slots INTEGER NOT NULL DEFAULT 100");
            if (!ccols.contains("sold_items_json")) db.execSQL("ALTER TABLE characters ADD COLUMN sold_items_json TEXT NOT NULL DEFAULT '[]'");

            java.util.Set<String> bcols = new java.util.HashSet<>();
            try (Cursor bc = db.rawQuery("PRAGMA table_info(bots)", null)) {
                while (bc.moveToNext()) bcols.add(bc.getString(1));
            }
            if (!bcols.contains("auto_boost_xp")) db.execSQL("ALTER TABLE bots ADD COLUMN auto_boost_xp INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("auto_boost_gold")) db.execSQL("ALTER TABLE bots ADD COLUMN auto_boost_gold INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("auto_boost_rep")) db.execSQL("ALTER TABLE bots ADD COLUMN auto_boost_rep INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("auto_boost_cp")) db.execSQL("ALTER TABLE bots ADD COLUMN auto_boost_cp INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("pull_boost_from_bank")) db.execSQL("ALTER TABLE bots ADD COLUMN pull_boost_from_bank INTEGER NOT NULL DEFAULT 1");
            if (!bcols.contains("auto_potion")) db.execSQL("ALTER TABLE bots ADD COLUMN auto_potion INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("potion_name")) db.execSQL("ALTER TABLE bots ADD COLUMN potion_name TEXT NOT NULL DEFAULT 'Potent Revitalize Elixir'");
            if (!bcols.contains("potion_hp_percent")) db.execSQL("ALTER TABLE bots ADD COLUMN potion_hp_percent INTEGER NOT NULL DEFAULT 55");
            if (!bcols.contains("potion_cooldown_sec")) db.execSQL("ALTER TABLE bots ADD COLUMN potion_cooldown_sec INTEGER NOT NULL DEFAULT 15");
            if (!bcols.contains("reactive_combat")) db.execSQL("ALTER TABLE bots ADD COLUMN reactive_combat INTEGER NOT NULL DEFAULT 1");
            if (!bcols.contains("heal_hp_percent")) db.execSQL("ALTER TABLE bots ADD COLUMN heal_hp_percent INTEGER NOT NULL DEFAULT 60");
            if (!bcols.contains("pause_on_reflect")) db.execSQL("ALTER TABLE bots ADD COLUMN pause_on_reflect INTEGER NOT NULL DEFAULT 1");
            if (!bcols.contains("combat_rules_json")) db.execSQL("ALTER TABLE bots ADD COLUMN combat_rules_json TEXT NOT NULL DEFAULT '[]'");
            if (!bcols.contains("packet_sniffer")) db.execSQL("ALTER TABLE bots ADD COLUMN packet_sniffer INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("room_mode")) db.execSQL("ALTER TABLE bots ADD COLUMN room_mode TEXT NOT NULL DEFAULT 'private'");
            if (!bcols.contains("private_room_number")) db.execSQL("ALTER TABLE bots ADD COLUMN private_room_number INTEGER NOT NULL DEFAULT 99999");
            if (!bcols.contains("pacing_jitter_ms")) db.execSQL("ALTER TABLE bots ADD COLUMN pacing_jitter_ms INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("anti_afk")) db.execSQL("ALTER TABLE bots ADD COLUMN anti_afk INTEGER NOT NULL DEFAULT 1");
            if (!bcols.contains("safe_room_evade")) db.execSQL("ALTER TABLE bots ADD COLUMN safe_room_evade INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("safe_room_threshold")) db.execSQL("ALTER TABLE bots ADD COLUMN safe_room_threshold INTEGER NOT NULL DEFAULT 1");
        }
        if (oldVersion < 5) {
            java.util.Set<String> bcols = new java.util.HashSet<>();
            try (Cursor bc = db.rawQuery("PRAGMA table_info(bots)", null)) {
                while (bc.moveToNext()) bcols.add(bc.getString(1));
            }
            if (!bcols.contains("target_level")) db.execSQL("ALTER TABLE bots ADD COLUMN target_level INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("stop_on_target_level")) db.execSQL("ALTER TABLE bots ADD COLUMN stop_on_target_level INTEGER NOT NULL DEFAULT 0");
            if (!bcols.contains("resume_from_checkpoint")) db.execSQL("ALTER TABLE bots ADD COLUMN resume_from_checkpoint INTEGER NOT NULL DEFAULT 1");
            if (!bcols.contains("task_queue_json")) db.execSQL("ALTER TABLE bots ADD COLUMN task_queue_json TEXT NOT NULL DEFAULT '[]'");
        }
        if (oldVersion < 7) {
            java.util.Set<String> scols = new java.util.HashSet<>();
            try (Cursor sc = db.rawQuery("PRAGMA table_info(scripts)", null)) {
                while (sc.moveToNext()) scols.add(sc.getString(1));
            }
            if (!scols.contains("akiwek_meta_json")) {
                db.execSQL("ALTER TABLE scripts ADD COLUMN akiwek_meta_json TEXT NOT NULL DEFAULT '{}'");
                for (String col : scols) {
                    if (col.endsWith("_meta_json") && !"akiwek_meta_json".equals(col)) {
                        db.execSQL("UPDATE scripts SET akiwek_meta_json = " + col + " WHERE akiwek_meta_json = '{}' AND " + col + " != '{}'");
                        break;
                    }
                }
            }
            db.execSQL("UPDATE scripts SET source_format = 'akiwek-cs' WHERE source_format LIKE '%-cs' AND source_format != 'akiwek-cs'");
            java.util.Set<String> bcols = new java.util.HashSet<>();
            try (Cursor bc = db.rawQuery("PRAGMA table_info(bots)", null)) {
                while (bc.moveToNext()) bcols.add(bc.getString(1));
            }
            if (!bcols.contains("akiwek_options_json")) {
                db.execSQL("ALTER TABLE bots ADD COLUMN akiwek_options_json TEXT NOT NULL DEFAULT '{}'");
                for (String col : bcols) {
                    if (col.endsWith("_options_json") && !"akiwek_options_json".equals(col)) {
                        db.execSQL("UPDATE bots SET akiwek_options_json = " + col + " WHERE akiwek_options_json = '{}' AND " + col + " != '{}'");
                        break;
                    }
                }
            }
        }
    }

    private static final int BUNDLED_SCRIPTS_REV = 5;

    public java.io.File getAkiwekScriptsDir() {
        java.io.File dir = new java.io.File(appCtx.getFilesDir(), "akiwek-scripts");
        if (!dir.exists()) dir.mkdirs();
        SharedPreferences prefs = appCtx.getSharedPreferences(BOOTSTRAP_PREFS, Context.MODE_PRIVATE);
        int syncedRev = prefs.getInt("bundled_scripts_rev", 0);
        boolean refresh = syncedRev < BUNDLED_SCRIPTS_REV;
        copyAssetTree("akiwek/Scripts", dir, refresh);
        if (refresh) prefs.edit().putInt("bundled_scripts_rev", BUNDLED_SCRIPTS_REV).apply();
        return dir;
    }

    public java.io.File getAkiwekCacheDir() {
        java.io.File dir = new java.io.File(appCtx.getFilesDir(), "akiwek-cache");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public java.io.File getAkiwekQuestDataFile() {
        java.io.File dest = new java.io.File(getAkiwekCacheDir(), "QuestData.json.gz");
        SharedPreferences prefs = appCtx.getSharedPreferences(BOOTSTRAP_PREFS, Context.MODE_PRIVATE);
        int syncedRev = prefs.getInt("bundled_questdata_rev", 0);
        if (syncedRev < BUNDLED_SCRIPTS_REV || !dest.exists() || dest.length() < 1024) {
            try (InputStream is = appCtx.getAssets().open("akiwek/QuestData.json.gz");
                 java.io.FileOutputStream fos = new java.io.FileOutputStream(dest)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) fos.write(buf, 0, n);
                prefs.edit().putInt("bundled_questdata_rev", BUNDLED_SCRIPTS_REV).apply();
            } catch (Exception ignored) {}
        }
        return dest;
    }

    private void copyAssetTree(String assetPath, java.io.File targetDir, boolean overwrite) {
        try {
            String[] children = appCtx.getAssets().list(assetPath);
            if (children == null || children.length == 0) return;
            for (String name : children) {
                String childAsset = assetPath + "/" + name;
                java.io.File dest = new java.io.File(targetDir, name);
                String[] sub = appCtx.getAssets().list(childAsset);
                if (sub != null && sub.length > 0) {
                    if (!dest.exists()) dest.mkdirs();
                    copyAssetTree(childAsset, dest, overwrite);
                } else if (overwrite || !dest.exists()) {
                    try (InputStream is = appCtx.getAssets().open(childAsset);
                         java.io.FileOutputStream fos = new java.io.FileOutputStream(dest)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = is.read(buf)) != -1) fos.write(buf, 0, n);
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private static void addReferenceCleanup(SQLiteDatabase db) {
        db.execSQL("CREATE TRIGGER IF NOT EXISTS clear_deleted_script AFTER DELETE ON scripts BEGIN "
            + "UPDATE bots SET script_id = NULL WHERE script_id = OLD.id; "
            + "UPDATE schedules SET script_id = NULL WHERE script_id = OLD.id; END");
        db.execSQL("CREATE TRIGGER IF NOT EXISTS clear_deleted_character AFTER DELETE ON characters BEGIN "
            + "UPDATE bots SET character_id = NULL WHERE character_id = OLD.id; END");
        db.execSQL("UPDATE bots SET character_id = NULL WHERE character_id IS NOT NULL "
            + "AND NOT EXISTS (SELECT 1 FROM characters WHERE id = bots.character_id AND user_id = bots.user_id)");
        db.execSQL("UPDATE bots SET script_id = NULL WHERE script_id IS NOT NULL "
            + "AND NOT EXISTS (SELECT 1 FROM scripts WHERE id = bots.script_id AND user_id = bots.user_id)");
        db.execSQL("UPDATE schedules SET script_id = NULL WHERE script_id IS NOT NULL "
            + "AND NOT EXISTS (SELECT 1 FROM scripts WHERE id = schedules.script_id AND user_id = schedules.user_id)");
    }

    private void ensureSeeded() {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            seedOrRecover(db);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }

    private void seedOrRecover(SQLiteDatabase db) {
        SharedPreferences prefs = appCtx.getSharedPreferences(BOOTSTRAP_PREFS, Context.MODE_PRIVATE);
        String bootstrap = prefs.getString(BOOTSTRAP_PASSWORD, "");
        long userCount = 0;
        try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM users", null)) {
            if (c.moveToFirst()) userCount = c.getLong(0);
        }
        if (userCount == 0) {
            JSONArray seedScripts = readAssetJsonArray("seed/scripts.json");
            if (seedScripts.length() == 0) throw new IllegalStateException("Daftar script seed kosong.");
            bootstrap = INITIAL_PIN;
            String now = nowIso();
            ContentValues uv = new ContentValues();
            uv.put("username", "operator");
            uv.put("email", "operator@local.dev");
            uv.put("name", "Operator");
            uv.put("password_hash", CryptoUtil.hashPassword(bootstrap));
            uv.put("is_admin", 1);
            uv.put("created_at", now);
            uv.put("updated_at", now);
            long uid = db.insertOrThrow("users", null, uv);
            storeBootstrap(prefs, uid, bootstrap);

            long firstScriptId = -1;
            for (int i = 0; i < seedScripts.length(); i++) {
                JSONObject s = seedScripts.optJSONObject(i);
                if (s == null) continue;
                ContentValues sv = new ContentValues();
                sv.put("user_id", uid);
                sv.put("name", s.optString("name"));
                sv.put("category", s.optString("category", "Custom"));
                sv.put("description", s.optString("description", ""));
                sv.put("source_format", s.optString("source_format", "simple-json"));
                sv.put("raw_content", s.optString("raw_content", "[]"));
                JSONArray cmds = s.optJSONArray("commands");
                sv.put("commands_json", cmds == null ? "[]" : cmds.toString());
                sv.put("command_count", s.optInt("command_count", 0));
                JSONObject sm = s.optJSONObject("akiwek_meta");
                sv.put("akiwek_meta_json", sm == null ? "{}" : sm.toString());
                sv.put("created_at", now);
                sv.put("updated_at", now);
                long sid = db.insertOrThrow("scripts", null, sv);
                if (firstScriptId < 0) firstScriptId = sid;
            }

            ContentValues bv = new ContentValues();
            bv.put("user_id", uid);
            bv.put("label", "Bot 1");
            bv.put("status", "stopped");
            bv.put("server", "Artix");
            if (firstScriptId > 0) bv.put("script_id", firstScriptId);
            bv.put("auto_reconnect", 1);
            bv.put("loop_script", 1);
            bv.put("created_at", now);
            bv.put("updated_at", now);
            db.insertOrThrow("bots", null, bv);
        } else {
            try (Cursor user = db.rawQuery("SELECT id, password_hash FROM users WHERE username = 'operator' AND is_admin = 1", null)) {
                if (user.moveToFirst()) {
                    long uid = user.getLong(0);
                    String hash = user.getString(1);
                    boolean legacyDefault = CryptoUtil.verifyPassword("changeme123", hash);
                    boolean knownBootstrap = prefs.getLong(BOOTSTRAP_USER, 0) == uid
                        && !bootstrap.isEmpty() && CryptoUtil.verifyPassword(bootstrap, hash);
                    if (legacyDefault || (knownBootstrap && !INITIAL_PIN.equals(bootstrap))) {
                        ContentValues account = new ContentValues();
                        account.put("password_hash", CryptoUtil.hashPassword(INITIAL_PIN));
                        account.put("updated_at", nowIso());
                        db.update("users", account, "id = ?", new String[]{String.valueOf(uid)});
                        if (legacyDefault) db.delete("sessions", "user_id = ?", new String[]{String.valueOf(uid)});
                        storeBootstrap(prefs, uid, INITIAL_PIN);
                    } else if (!knownBootstrap && !bootstrap.isEmpty()) {
                        clearBootstrapPassword(uid);
                    }
                }
            }
            // Reset any orphaned running bots on cold start & sync new/unedited starter scripts
            String now = nowIso();
            ContentValues cv = new ContentValues();
            cv.put("status", "stopped");
            cv.put("updated_at", now);
            db.update("bots", cv, "status = ?", new String[]{"running"});
            ContentValues rv = new ContentValues();
            rv.put("state", "stopped");
            rv.put("stop_reason", "App restarted");
            rv.put("finished_at", now);
            rv.put("updated_at", now);
            db.update("bot_runs", rv, "state = ?", new String[]{"running"});
            db.execSQL("UPDATE characters SET temp_inventory_json = '[]' WHERE temp_inventory_json != '[]'");

            try (Cursor anyUser = db.rawQuery("SELECT id FROM users ORDER BY id ASC LIMIT 1", null)) {
                if (anyUser.moveToFirst()) {
                    long primaryUid = anyUser.getLong(0);
                    JSONArray seedScripts = readAssetJsonArray("seed/scripts.json");
                    for (int i = 0; i < seedScripts.length(); i++) {
                        JSONObject s = seedScripts.optJSONObject(i);
                        if (s == null) continue;
                        String sName = s.optString("name");
                        if (sName.isEmpty()) continue;
                        JSONArray cmds = s.optJSONArray("commands");
                        JSONObject sm = s.optJSONObject("akiwek_meta");
                        ContentValues sv = new ContentValues();
                        sv.put("category", s.optString("category", "Custom"));
                        sv.put("description", s.optString("description", ""));
                        sv.put("source_format", s.optString("source_format", "simple-json"));
                        sv.put("raw_content", s.optString("raw_content", "[]"));
                        sv.put("commands_json", cmds == null ? "[]" : cmds.toString());
                        sv.put("command_count", s.optInt("command_count", 0));
                        sv.put("akiwek_meta_json", sm == null ? "{}" : sm.toString());
                        try (Cursor ex = db.rawQuery("SELECT id, created_at, updated_at FROM scripts WHERE user_id = ? AND name = ? LIMIT 1",
                                new String[]{String.valueOf(primaryUid), sName})) {
                            if (ex.moveToFirst()) {
                                if (ex.getString(1).equals(ex.getString(2))) {
                                    db.update("scripts", sv, "id = ?", new String[]{String.valueOf(ex.getLong(0))});
                                }
                            } else {
                                sv.put("user_id", primaryUid);
                                sv.put("name", sName);
                                sv.put("created_at", now);
                                sv.put("updated_at", now);
                                db.insert("scripts", null, sv);
                            }
                        }
                    }
                }
            }
        }
    }

    private static void storeBootstrap(SharedPreferences prefs, long userId, String password) {
        if (!prefs.edit().putLong(BOOTSTRAP_USER, userId).putString(BOOTSTRAP_PASSWORD, password).commit()) {
            throw new IllegalStateException("Sandi awal panel tidak dapat disimpan.");
        }
    }

    public JSONObject appendLog(long runId, long botId, String text) {
        SQLiteDatabase db = getWritableDatabase();
        String time = nowTime();
        long seq = 0;
        db.beginTransaction();
        try {
            try (Cursor c = db.rawQuery("SELECT COALESCE(MAX(seq), 0) FROM bot_logs WHERE run_id = ?", new String[]{String.valueOf(runId)})) {
                if (c.moveToFirst()) seq = c.getLong(0);
            }
            seq += 1;
            ContentValues v = new ContentValues();
            v.put("run_id", runId);
            v.put("seq", seq);
            v.put("text", text);
            v.put("time", time);
            db.insertOrThrow("bot_logs", null, v);
            if (seq > 500 && seq % 25 == 0) {
                db.delete("bot_logs", "run_id = ? AND seq <= ?", new String[]{String.valueOf(runId), String.valueOf(seq - 500)});
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
        JSONObject line = new JSONObject();
        try {
            line.put("seq", seq).put("text", text).put("time", time);
            SseHub.emit(botId, "log", new JSONObject().put("run_id", runId).put("line", line).toString());
        } catch (Exception ignored) {}
        return line;
    }

    public JSONObject buildBotPayload(long botId) {
        SQLiteDatabase db = getReadableDatabase();
        try (Cursor c = db.rawQuery("SELECT * FROM bots WHERE id = ?", new String[]{String.valueOf(botId)})) {
            if (!c.moveToFirst()) return null;
            return botRowToJson(c);
        }
    }

    public JSONObject botRowToJson(Cursor c) {
        try {
            long id = c.getLong(c.getColumnIndexOrThrow("id"));
            long userId = c.getLong(c.getColumnIndexOrThrow("user_id"));
            String status = c.getString(c.getColumnIndexOrThrow("status"));
            int scriptIdx = c.getColumnIndexOrThrow("script_id");
            Long scriptId = c.isNull(scriptIdx) ? null : c.getLong(scriptIdx);
            int charIdx = c.getColumnIndexOrThrow("character_id");
            Long charId = c.isNull(charIdx) ? null : c.getLong(charIdx);

            String scriptName = "-";
            if (scriptId != null) {
                try (Cursor sc = getReadableDatabase().rawQuery("SELECT name FROM scripts WHERE id = ?", new String[]{String.valueOf(scriptId)})) {
                    if (sc.moveToFirst()) scriptName = sc.getString(0);
                }
            }
            String aqwUser = "-";
            long gold = 0, acs = 0;
            int bagSlots = 60, bankSlots = 100, houseSlots = 100, bagCount = 0, bankCount = 0, houseCount = 0;
            Integer charLevel = null;
            Long charExp = null, charExpToLevel = null;
            JSONObject fallbackActiveClass = null;
            if (charId != null) {
                try (Cursor cc = getReadableDatabase().rawQuery("SELECT username, gold, acs, bag_slots, bank_slots, inventory_json, bank_json, level, exp, exp_to_level, house_slots, house_json FROM characters WHERE id = ?", new String[]{String.valueOf(charId)})) {
                    if (cc.moveToFirst()) {
                        aqwUser = cc.getString(0);
                        gold = cc.getLong(1);
                        acs = cc.getLong(2);
                        bagSlots = cc.getInt(3);
                        bankSlots = cc.getInt(4);
                        try {
                            JSONArray inv = new JSONArray(cc.getString(5));
                            bagCount = inv.length();
                            fallbackActiveClass = ConditionEngine.pickActiveClass(inv, c.getString(c.getColumnIndexOrThrow("selected_class")), null);
                        } catch (Exception ignored) {}
                        try { bankCount = new JSONArray(cc.getString(6)).length(); } catch (Exception ignored) {}
                        if (!cc.isNull(7)) charLevel = cc.getInt(7);
                        if (!cc.isNull(8)) charExp = cc.getLong(8);
                        if (!cc.isNull(9)) charExpToLevel = cc.getLong(9);
                        if (!cc.isNull(10)) houseSlots = cc.getInt(10);
                        try { if (!cc.isNull(11)) houseCount = new JSONArray(cc.getString(11)).length(); } catch (Exception ignored) {}
                    }
                }
            }
            JSONObject latestRun = getLatestRun(id);
            if ("-".equals(scriptName) && latestRun != null) scriptName = latestRun.optString("script_name", "-");
            if ("-".equals(aqwUser) && latestRun != null) aqwUser = latestRun.optString("aqw_user", "-");

            long uptime = 0;
            JSONObject runSum = latestRun != null ? latestRun.optJSONObject("summary") : null;
            if (runSum != null) uptime = runSum.optLong("duration_seconds", 0);
            Object runLvl = (runSum != null && !runSum.isNull("player_level")) ? runSum.opt("player_level") : charLevel;
            Object runExp = (runSum != null && !runSum.isNull("player_exp")) ? runSum.opt("player_exp") : charExp;
            Object runExpNext = (runSum != null && !runSum.isNull("player_exp_to_level")) ? runSum.opt("player_exp_to_level") : charExpToLevel;
            JSONObject activeCls = (runSum != null && !runSum.isNull("active_class")) ? runSum.optJSONObject("active_class") : fallbackActiveClass;

            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("user_id", userId);
            o.put("label", c.getString(c.getColumnIndexOrThrow("label")));
            o.put("status", status);
            o.put("server", c.getString(c.getColumnIndexOrThrow("server")));
            o.put("script_id", scriptId == null ? JSONObject.NULL : scriptId);
            o.put("script_name", scriptName);
            o.put("character_id", charId == null ? JSONObject.NULL : charId);
            o.put("aqw_user", aqwUser);
            o.put("auto_reconnect", c.getInt(c.getColumnIndexOrThrow("auto_reconnect")) != 0);
            o.put("loop_script", c.getInt(c.getColumnIndexOrThrow("loop_script")) != 0);
            o.put("allow_sell", c.getInt(c.getColumnIndexOrThrow("allow_sell")) != 0);
            o.put("selected_class", c.getString(c.getColumnIndexOrThrow("selected_class")));
            o.put("combat_mode", c.getString(c.getColumnIndexOrThrow("combat_mode")));
            o.put("auto_enhance", c.getInt(c.getColumnIndexOrThrow("auto_enhance")) != 0);
            o.put("enhance_type", c.getString(c.getColumnIndexOrThrow("enhance_type")));
            o.put("stop_item", c.getString(c.getColumnIndexOrThrow("stop_item")));
            o.put("stop_qty", c.getInt(c.getColumnIndexOrThrow("stop_qty")));
            o.put("drop_mode", c.getString(c.getColumnIndexOrThrow("drop_mode")));
            o.put("drop_whitelist", c.getString(c.getColumnIndexOrThrow("drop_whitelist")));
            o.put("drop_blacklist", c.getString(c.getColumnIndexOrThrow("drop_blacklist")));
            o.put("auto_bank_ac", c.getInt(c.getColumnIndexOrThrow("auto_bank_ac")) != 0);
            o.put("watchdog_timeout_sec", c.getInt(c.getColumnIndexOrThrow("watchdog_timeout_sec")));
            o.put("auto_server_hop", c.getInt(c.getColumnIndexOrThrow("auto_server_hop")) != 0);
            o.put("auto_boost_xp", c.getInt(c.getColumnIndexOrThrow("auto_boost_xp")) != 0);
            o.put("auto_boost_gold", c.getInt(c.getColumnIndexOrThrow("auto_boost_gold")) != 0);
            o.put("auto_boost_rep", c.getInt(c.getColumnIndexOrThrow("auto_boost_rep")) != 0);
            o.put("auto_boost_cp", c.getInt(c.getColumnIndexOrThrow("auto_boost_cp")) != 0);
            o.put("pull_boost_from_bank", c.getInt(c.getColumnIndexOrThrow("pull_boost_from_bank")) != 0);
            o.put("auto_potion", c.getInt(c.getColumnIndexOrThrow("auto_potion")) != 0);
            o.put("potion_name", c.getString(c.getColumnIndexOrThrow("potion_name")));
            o.put("potion_hp_percent", c.getInt(c.getColumnIndexOrThrow("potion_hp_percent")));
            o.put("potion_cooldown_sec", c.getInt(c.getColumnIndexOrThrow("potion_cooldown_sec")));
            o.put("reactive_combat", c.getInt(c.getColumnIndexOrThrow("reactive_combat")) != 0);
            o.put("heal_hp_percent", c.getInt(c.getColumnIndexOrThrow("heal_hp_percent")));
            o.put("pause_on_reflect", c.getInt(c.getColumnIndexOrThrow("pause_on_reflect")) != 0);
            try { o.put("combat_rules", new JSONArray(c.getString(c.getColumnIndexOrThrow("combat_rules_json")))); } catch (Exception e) { o.put("combat_rules", new JSONArray()); }
            o.put("packet_sniffer", c.getInt(c.getColumnIndexOrThrow("packet_sniffer")) != 0);
            o.put("room_mode", c.getString(c.getColumnIndexOrThrow("room_mode")));
            o.put("private_room_number", c.getInt(c.getColumnIndexOrThrow("private_room_number")));
            o.put("pacing_jitter_ms", c.getInt(c.getColumnIndexOrThrow("pacing_jitter_ms")));
            o.put("anti_afk", c.getInt(c.getColumnIndexOrThrow("anti_afk")) != 0);
            o.put("safe_room_evade", c.getInt(c.getColumnIndexOrThrow("safe_room_evade")) != 0);
            o.put("safe_room_threshold", c.getInt(c.getColumnIndexOrThrow("safe_room_threshold")));
            o.put("target_level", c.getInt(c.getColumnIndexOrThrow("target_level")));
            o.put("stop_on_target_level", c.getInt(c.getColumnIndexOrThrow("stop_on_target_level")) != 0);
            o.put("resume_from_checkpoint", c.getInt(c.getColumnIndexOrThrow("resume_from_checkpoint")) != 0);
            try { o.put("task_queue", new JSONArray(c.getString(c.getColumnIndexOrThrow("task_queue_json")))); } catch (Exception e) { o.put("task_queue", new JSONArray()); }
            try { o.put("akiwek_options", new JSONObject(c.getString(c.getColumnIndexOrThrow("akiwek_options_json")))); } catch (Exception e) { o.put("akiwek_options", new JSONObject()); }
            o.put("gold", gold);
            o.put("gold_cap", ConditionEngine.GOLD_CAP);
            o.put("acs", acs);
            o.put("bag_count", bagCount);
            o.put("bag_slots", bagSlots);
            o.put("bank_count", bankCount);
            o.put("bank_slots", bankSlots);
            o.put("house_count", houseCount);
            o.put("house_slots", houseSlots);
            o.put("player_level", runLvl == null ? JSONObject.NULL : runLvl);
            o.put("player_exp", runExp == null ? JSONObject.NULL : runExp);
            o.put("player_exp_to_level", runExpNext == null ? JSONObject.NULL : runExpNext);
            o.put("active_class", activeCls == null ? JSONObject.NULL : activeCls);
            o.put("uptime_seconds", uptime);
            o.put("engine_mode", "live");
            o.put("created_at", c.getString(c.getColumnIndexOrThrow("created_at")));
            o.put("updated_at", c.getString(c.getColumnIndexOrThrow("updated_at")));
            o.put("latest_run", latestRun == null ? JSONObject.NULL : latestRun);
            return o;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    public JSONObject getLatestRun(long botId) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT * FROM bot_runs WHERE bot_id = ? ORDER BY id DESC LIMIT 1", new String[]{String.valueOf(botId)})) {
            if (!c.moveToFirst()) return null;
            JSONObject o = new JSONObject();
            o.put("id", c.getLong(c.getColumnIndexOrThrow("id")));
            o.put("bot_id", c.getLong(c.getColumnIndexOrThrow("bot_id")));
            o.put("script_name", c.getString(c.getColumnIndexOrThrow("script_name")));
            o.put("aqw_user", c.getString(c.getColumnIndexOrThrow("aqw_user")));
            o.put("server", c.getString(c.getColumnIndexOrThrow("server")));
            o.put("state", c.getString(c.getColumnIndexOrThrow("state")));
            int sr = c.getColumnIndexOrThrow("stop_reason");
            o.put("stop_reason", c.isNull(sr) ? JSONObject.NULL : c.getString(sr));
            int er = c.getColumnIndexOrThrow("error");
            o.put("error", c.isNull(er) ? JSONObject.NULL : c.getString(er));
            JSONObject sum;
            try { sum = new JSONObject(c.getString(c.getColumnIndexOrThrow("summary_json"))); } catch (Exception e) { sum = new JSONObject(); }
            o.put("summary", sum);
            o.put("started_at", c.getString(c.getColumnIndexOrThrow("started_at")));
            int fa = c.getColumnIndexOrThrow("finished_at");
            o.put("finished_at", c.isNull(fa) ? JSONObject.NULL : c.getString(fa));
            return o;
        } catch (Exception e) {
            return null;
        }
    }

    public JSONObject getRawNotificationSettings(long userId) {
        JSONObject defEvents = new JSONObject();
        try {
            defEvents.put("class_unlocked", true).put("rank10", true).put("rare_drop", true)
                .put("bot_stopped", true).put("watchdog_hop", true).put("gold_cap", true).put("bag_full", true).put("schedule_started", true);
        } catch (Exception ignored) {}
        try (Cursor c = getReadableDatabase().rawQuery("SELECT * FROM notification_settings WHERE user_id = ?", new String[]{String.valueOf(userId)})) {
            if (!c.moveToFirst()) {
                return new JSONObject().put("discord_webhook_url", "").put("telegram_bot_token", "")
                    .put("telegram_chat_id", "").put("events", defEvents);
            }
            JSONObject ev = defEvents;
            try {
                JSONObject saved = new JSONObject(c.getString(c.getColumnIndexOrThrow("events_json")));
                java.util.Iterator<String> keys = saved.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    ev.put(key, saved.get(key));
                }
            } catch (org.json.JSONException e) {
                Log.w("AqwPanel", "Invalid saved notification options");
            }
            String discordCipher = c.getString(c.getColumnIndexOrThrow("discord_webhook_enc"));
            String telegramCipher = c.getString(c.getColumnIndexOrThrow("telegram_token_enc"));
            String discord = readNotificationSecret(discordCipher);
            String telegram = readNotificationSecret(telegramCipher);
            return new JSONObject()
                .put("discord_webhook_url", discord)
                .put("telegram_bot_token", telegram)
                .put("secret_unavailable", (!discordCipher.isEmpty() && discord.isEmpty()) || (!telegramCipher.isEmpty() && telegram.isEmpty()))
                .put("has_discord", !discordCipher.isEmpty())
                .put("has_telegram", !telegramCipher.isEmpty())
                .put("telegram_chat_id", c.getString(c.getColumnIndexOrThrow("telegram_chat_id")))
                .put("events", ev)
                .put("updated_at", c.getString(c.getColumnIndexOrThrow("updated_at")));
        } catch (Exception e) {
            throw new IllegalStateException("Pengaturan webhook tidak terbaca.", e);
        }
    }

    private static String readNotificationSecret(String ciphertext) {
        try { return CryptoUtil.decryptSecret(ciphertext); }
        catch (IllegalStateException e) { return ""; }
    }

    public JSONObject getPublicNotificationSettings(long userId) {
        try {
            JSONObject r = getRawNotificationSettings(userId);
            String d = r.optString("discord_webhook_url", "");
            String t = r.optString("telegram_bot_token", "");
            return new JSONObject()
                .put("has_discord", r.optBoolean("has_discord", !d.isEmpty()))
                .put("secret_unavailable", r.optBoolean("secret_unavailable"))
                .put("discord_preview", d.length() > 44 ? d.substring(0, 38) + "..." + d.substring(d.length() - 6) : "")
                .put("has_telegram", r.optBoolean("has_telegram", !t.isEmpty()))
                .put("telegram_preview", t.length() > 10 ? t.substring(0, 6) + "..." + t.substring(t.length() - 4) : "")
                .put("telegram_chat_id", r.optString("telegram_chat_id", ""))
                .put("events", r.optJSONObject("events"))
                .put("updated_at", r.opt("updated_at"));
        } catch (Exception e) {
            throw new IllegalStateException("Pengaturan webhook tidak terbaca.", e);
        }
    }
}
