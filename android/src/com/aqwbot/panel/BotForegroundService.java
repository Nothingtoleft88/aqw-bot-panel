package com.aqwbot.panel;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class BotForegroundService extends Service {
    public static final String ACTION_START = "com.aqwbot.panel.START";
    public static final String ACTION_STOP_ALL = "com.aqwbot.panel.STOP_ALL";
    public static final String ACTION_TOGGLE_PAUSE = "com.aqwbot.panel.TOGGLE_PAUSE";
    public static final String ACTION_APPROVE_AC = "com.aqwbot.panel.APPROVE_AC";
    public static final String ACTION_REJECT_AC = "com.aqwbot.panel.REJECT_AC";
    private static final String CHANNEL_ID = "aqw_bot_service";
    private static final int NOTIF_ID = 1001;
    private static final String PURCHASE_CHANNEL = "aqw_ac_approval";
    private static final int PURCHASE_NOTIFICATION = 1002;
    private String notifiedPurchaseId;

    private static final ExecutorService ENGINE = Executors.newSingleThreadExecutor(job -> {
        Thread thread = new Thread(job, "aqw-engine-lifecycle");
        thread.setDaemon(true);
        return thread;
    });
    private static volatile String startupError;
    private static volatile boolean ready;

    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile LocalHttpServer httpServer;
    private PanelDb db;
    private Scheduler scheduler;
    private PowerManager.WakeLock wakeLock;
    private volatile boolean closing;
    private boolean started;

    static boolean isReady() { return ready; }
    static String getStartupError() { return startupError; }

    @Override
    public void onCreate() {
        super.onCreate();
        startupError = null;
        ready = false;
        createChannel();
        PowerManager power = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (power != null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aqwbot:engine");
            wakeLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (closing) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_NONE);
        } else {
            startForeground(NOTIF_ID, buildNotification());
        }
        if (!started) {
            started = true;
            ENGINE.execute(this::initialize);
        }
        if (intent != null && ACTION_STOP_ALL.equals(intent.getAction())) {
            ENGINE.execute(() -> {
                LocalHttpServer panel = httpServer;
                if (panel != null && !closing) panel.stopAllBots("Dihentikan dari notifikasi");
            });
        } else if (intent != null && ACTION_TOGGLE_PAUSE.equals(intent.getAction())) {
            ENGINE.execute(() -> {
                LocalHttpServer panel = httpServer;
                if (panel != null && !closing) panel.togglePauseAll();
            });
        } else if (intent != null && (ACTION_APPROVE_AC.equals(intent.getAction()) || ACTION_REJECT_AC.equals(intent.getAction()))) {
            final boolean approve = ACTION_APPROVE_AC.equals(intent.getAction());
            final long botId = intent.getLongExtra("bot_id", 0L);
            final String purchaseId = intent.getStringExtra("purchase_id");
            ENGINE.execute(() -> {
                LocalHttpServer panel = httpServer;
                if (panel != null && !closing) panel.resolvePurchaseDecisionFromNotification(botId, purchaseId, approve);
            });
        }
        return START_NOT_STICKY;
    }

    private void initialize() {
        if (closing) return;
        try {
            CryptoUtil.init(this);
            db = new PanelDb(this);
            if (closing) return;
            LocalHttpServer panel = new LocalHttpServer(this, db, () -> main.post(this::updateNotification));
            Scheduler schedules = new Scheduler(db, panel);
            panel.setScheduler(schedules);
            panel.start();
            httpServer = panel;
            scheduler = schedules;
            if (closing) {
                panel.closeHttp();
                return;
            }
            schedules.start();
            ready = true;
            main.post(this::updateNotification);
        } catch (Exception e) {
            startupError = e instanceof java.net.BindException
                ? "Port panel Android sudah digunakan."
                : "Engine gagal dimulai. " + (e instanceof IllegalStateException && e.getMessage() != null ? e.getMessage() : "Periksa penyimpanan aplikasi.");
            Log.w("AqwPanel", "Engine startup failed: " + e.getClass().getSimpleName());
            main.post(this::stopEngine);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopEngine();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onTimeout(int startId, int fgsType) {
        startupError = "Batas waktu engine background Android tercapai. Buka kembali panel untuk memulai sesi baru.";
        stopEngine();
    }

    @Override
    public void onDestroy() {
        shutdownEverything();
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(PURCHASE_NOTIFICATION);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    private void stopEngine() {
        shutdownEverything();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void shutdownEverything() {
        if (closing) return;
        closing = true;
        ready = false;
        LocalHttpServer panel = httpServer;
        if (panel != null) panel.closeHttp();
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        ENGINE.execute(() -> {
            try {
                if (scheduler != null) scheduler.stop();
                if (httpServer != null) httpServer.stop();
            } catch (Exception e) {
                Log.w("AqwPanel", "Engine shutdown failed: " + e.getClass().getSimpleName());
            }
        });
    }

    private void createChannel() {
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "AQW Bot Engine", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Menjaga socket bot tetap berjalan saat aplikasi di background.");
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.createNotificationChannel(ch);
            nm.createNotificationChannel(new NotificationChannel(PURCHASE_CHANNEL,
                "Persetujuan pembelian AC", NotificationManager.IMPORTANCE_HIGH));
        }
    }

    private void updateNotification() {
        if (closing) return;
        int active = httpServer == null ? 0 : httpServer.activeBotCount();
        if (wakeLock != null) {
            // The operator can end the session in the panel or through the notification.
            // Holding the lock across the active session keeps the CPU available with the display off.
            if (active > 0 && !wakeLock.isHeld()) wakeLock.acquire();
            if (active == 0 && wakeLock.isHeld()) wakeLock.release();
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIF_ID, buildNotification());
            updatePurchaseNotification(nm);
        }
    }

    private void updatePurchaseNotification(NotificationManager manager) {
        JSONObject pending = httpServer == null ? null : httpServer.pendingPurchase();
        if (pending == null) {
            manager.cancel(PURCHASE_NOTIFICATION);
            notifiedPurchaseId = null;
            return;
        }
        String purchaseId = pending.optString("purchase_id");
        if (purchaseId.equals(notifiedPurchaseId)) return;
        long pBotId = pending.optLong("bot_id", 0L);
        PendingIntent openPanel = PendingIntent.getActivity(this, 2, new Intent(this, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent approveIntent = new Intent(this, BotForegroundService.class)
            .setAction(ACTION_APPROVE_AC).putExtra("bot_id", pBotId).putExtra("purchase_id", purchaseId);
        PendingIntent approvePi = PendingIntent.getService(this, 3, approveIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent rejectIntent = new Intent(this, BotForegroundService.class)
            .setAction(ACTION_REJECT_AC).putExtra("bot_id", pBotId).putExtra("purchase_id", purchaseId);
        PendingIntent rejectPi = PendingIntent.getService(this, 4, rejectIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(this, PURCHASE_CHANNEL)
            .setSmallIcon(launcherIconId())
            .setContentTitle("Pembelian AC menunggu keputusan")
            .setContentText(pending.optString("item") + " · " + pending.optInt("price") + " AC")
            .setContentIntent(openPanel)
            .addAction(new Notification.Action.Builder(null, "Setujui", approvePi).build())
            .addAction(new Notification.Action.Builder(null, "Batal", rejectPi).build())
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .build();
        manager.notify(PURCHASE_NOTIFICATION, notification);
        notifiedPurchaseId = purchaseId;
    }

    private int launcherIconId() {
        int id = getResources().getIdentifier("ic_launcher", "drawable", getPackageName());
        return id != 0 ? id : android.R.drawable.stat_notify_sync;
    }

    private Notification buildNotification() {
        JSONObject info = httpServer != null ? httpServer.notificationSummary() : new JSONObject();
        int active = info.optInt("active", 0);
        boolean paused = info.optBoolean("is_paused", false);
        String title = "AQW Bot Panel";
        String text;
        if (active > 0) {
            String botLabel = info.optString("bot_label", "Bot");
            int step = info.optInt("step", 1);
            int steps = info.optInt("steps", 1);
            long exp = info.optLong("exp", 0L);
            title = botLabel + (paused ? " (Dijeda)" : " • Step " + step + "/" + steps);
            text = (active > 1 ? (active + " bot aktif · ") : "")
                + info.optString("stage", "Berjalan")
                + (exp > 0 ? (" · +" + exp + " EXP") : "");
        } else {
            text = ready ? "Panel siap • tutup aplikasi untuk berhenti" : "Menyalakan engine lokal…";
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent pauseIntent = new Intent(this, BotForegroundService.class).setAction(ACTION_TOGGLE_PAUSE);
        PendingIntent pausePi = PendingIntent.getService(this, 5, pauseIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent stopIntent = new Intent(this, BotForegroundService.class).setAction(ACTION_STOP_ALL);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stopIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(launcherIconId())
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openPi);
        if (active > 0) {
            b.addAction(new Notification.Action.Builder(null, paused ? "Lanjut" : "Jeda", pausePi).build());
            b.addAction(new Notification.Action.Builder(null, "Stop Semua", stopPi).build());
        }
        return b.build();
    }
}
