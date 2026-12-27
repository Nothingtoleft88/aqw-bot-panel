package com.aqwbot.panel;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Log;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public final class Scheduler {
    private final PanelDb db;
    private final LocalHttpServer server;
    private ScheduledExecutorService exec;
    private volatile boolean running;

    public Scheduler(PanelDb db, LocalHttpServer server) {
        this.db = db;
        this.server = server;
    }

    public synchronized void start() {
        stop();
        exec = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "aqw-scheduler");
            t.setDaemon(true);
            return t;
        });
        running = true;
        exec.scheduleWithFixedDelay(this::tick, 30, 30, TimeUnit.SECONDS);
    }

    public synchronized void stop() {
        running = false;
        if (exec != null) {
            exec.shutdownNow();
            exec = null;
        }
    }

    public static String computeNextRunAt(String type, String runTime, Integer dayOfWeek, Integer intervalMins, long fromMs) {
        if ("interval".equals(type)) {
            int mins = Math.max(5, intervalMins == null ? 60 : intervalMins);
            return formatIso(fromMs + mins * 60_000L);
        }
        int hh = 5, mm = 0;
        if (runTime != null && runTime.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
            String[] p = runTime.split(":");
            hh = Integer.parseInt(p[0]);
            mm = Integer.parseInt(p[1]);
        }
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(fromMs);
        cal.set(Calendar.HOUR_OF_DAY, hh);
        cal.set(Calendar.MINUTE, mm);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        if ("weekly".equals(type)) {
            int targetDow = (dayOfWeek == null ? 1 : Math.min(6, Math.max(0, dayOfWeek))) + 1; // Calendar.SUNDAY=1
            int diff = (targetDow - cal.get(Calendar.DAY_OF_WEEK) + 7) % 7;
            if (diff == 0 && cal.getTimeInMillis() <= fromMs) diff = 7;
            cal.add(Calendar.DAY_OF_MONTH, diff);
            return formatIso(cal.getTimeInMillis());
        }
        if (cal.getTimeInMillis() <= fromMs) cal.add(Calendar.DAY_OF_MONTH, 1);
        return formatIso(cal.getTimeInMillis());
    }

    private static String formatIso(long ms) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(ms));
    }

    private void tick() {
        String now = PanelDb.nowIso();
        java.util.List<Long> due = new java.util.ArrayList<>();
        try (Cursor c = db.getReadableDatabase().rawQuery(
            "SELECT id FROM schedules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ? ORDER BY next_run_at, id LIMIT 5",
            new String[]{now}
        )) {
            while (c.moveToNext()) due.add(c.getLong(0));
        } catch (Exception e) {
            Log.w("AqwPanel", "Schedule lookup failed: " + e.getClass().getSimpleName());
            return;
        }
        for (long id : due) {
            if (!running) break;
            runSchedule(id, null, false);
        }
    }

    public synchronized JSONObject runSchedule(long scheduleId, Long requestingUser, boolean manual) {
        JSONObject res = new JSONObject();
        try {
            SQLiteDatabase r = db.getReadableDatabase();
            long userId, botId;
            Long scriptId;
            String name, type, runTime, curNext;
            Integer dow, interval;
            try (Cursor c = r.rawQuery("SELECT * FROM schedules WHERE id = ?", new String[]{String.valueOf(scheduleId)})) {
                if (!c.moveToFirst()) return res.put("ok", false).put("error", "Jadwal tidak ditemukan.");
                userId = c.getLong(c.getColumnIndexOrThrow("user_id"));
                if (requestingUser != null && userId != requestingUser.longValue()) {
                    return res.put("ok", false).put("error", "Jadwal tidak ditemukan.");
                }
                botId = c.getLong(c.getColumnIndexOrThrow("bot_id"));
                int si = c.getColumnIndexOrThrow("script_id");
                scriptId = c.isNull(si) ? null : c.getLong(si);
                name = c.getString(c.getColumnIndexOrThrow("name"));
                type = c.getString(c.getColumnIndexOrThrow("schedule_type"));
                runTime = c.getString(c.getColumnIndexOrThrow("run_time"));
                int di = c.getColumnIndexOrThrow("day_of_week");
                dow = c.isNull(di) ? null : c.getInt(di);
                int ii = c.getColumnIndexOrThrow("interval_minutes");
                interval = c.isNull(ii) ? null : c.getInt(ii);
                curNext = c.getString(c.getColumnIndexOrThrow("next_run_at"));
                if (!manual && (!running || c.getInt(c.getColumnIndexOrThrow("enabled")) == 0
                        || curNext == null || curNext.compareTo(PanelDb.nowIso()) > 0)) {
                    return res.put("ok", false).put("status", "skipped_not_due");
                }
            }
            String now = PanelDb.nowIso();
            String next = (manual && curNext != null && !curNext.isEmpty())
                ? curNext
                : computeNextRunAt(type, runTime, dow, interval, System.currentTimeMillis());

            JSONObject body = new JSONObject();
            if (scriptId != null) body.put("script_id", scriptId);
            body.put("skip_active", true);
            if (!manual) {
                ContentValues claim = new ContentValues();
                claim.put("next_run_at", next);
                if (r.update("schedules", claim, "id = ? AND enabled = 1 AND next_run_at = ?",
                        new String[]{String.valueOf(scheduleId), curNext}) != 1) {
                    return res.put("ok", false).put("status", "skipped_not_due");
                }
            }
            String status;
            boolean ok;
            try {
                JSONObject bot = server.startBotInternal(userId, botId, body);
                ok = bot != null;
                status = ok ? "started" : "skipped_already_running";
                if (ok) Notifier.enqueueEvent(db, userId, "schedule_started", "Scheduler: " + name,
                    "Bot dimulai dari jadwal.", bot.optString("label"), botId);
            } catch (Exception e) {
                status = "error: " + e.getMessage();
                ok = false;
                res.put("error", e.getMessage());
            }
            ContentValues cv = new ContentValues();
            cv.put("last_run_at", now);
            cv.put("last_status", status);
            cv.put("updated_at", now);
            db.getWritableDatabase().update("schedules", cv, "id = ?", new String[]{String.valueOf(scheduleId)});
            res.put("ok", ok).put("status", status);
        } catch (Exception e) {
            Log.w("AqwPanel", "Schedule run failed: " + e.getClass().getSimpleName());
            try { res.put("ok", false).put("error", "Jadwal tidak dapat dijalankan."); } catch (Exception ignored) {}
        }
        return res;
    }
}
