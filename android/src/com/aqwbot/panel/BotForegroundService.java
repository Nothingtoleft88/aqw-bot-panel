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

public final class BotForegroundService extends Service {
    public static final String ACTION_START = "com.aqwbot.panel.START";
    public static final String ACTION_STOP_ALL = "com.aqwbot.panel.STOP_ALL";
    private static final String CHANNEL_ID = "aqw_bot_service";
    private static final int NOTIF_ID = 1001;

    private PanelDb db;
    private LocalHttpServer httpServer;
    private Scheduler scheduler;
    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        CryptoUtil.init(this);
        db = new PanelDb(this);
        httpServer = new LocalHttpServer(this, db, this::updateNotification);
        scheduler = new Scheduler(db, httpServer);
        httpServer.setScheduler(scheduler);
        createChannel();
        acquireWakeLock();
        try {
            httpServer.start();
            scheduler.start();
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_ALL.equals(intent.getAction())) {
            httpServer.stopAllBots("Dihentikan dari notifikasi");
            updateNotification();
            return START_NOT_STICKY;
        }
        Notification notif = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIF_ID, notif);
        }
        return START_NOT_STICKY;
    }

    // Operator requirement: stop bot cleanly when app is swiped closed!
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        shutdownEverything();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        shutdownEverything();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    private void shutdownEverything() {
        if (scheduler != null) scheduler.stop();
        if (httpServer != null) httpServer.stop();
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "aqwbot:engine");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire(12 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void createChannel() {
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "AQW Bot Engine", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Menjaga socket bot tetap berjalan saat aplikasi di background.");
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.createNotificationChannel(ch);
    }

    private void updateNotification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(NOTIF_ID, buildNotification());
    }

    private Notification buildNotification() {
        int active = httpServer != null ? httpServer.activeBotCount() : 0;
        String text = active > 0
            ? (active + " bot aktif berjalan • tutup app untuk stop")
            : "Panel siap (127.0.0.1:3100) • tutup app untuk stop";

        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent stopIntent = new Intent(this, BotForegroundService.class).setAction(ACTION_STOP_ALL);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stopIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("AQW Bot Panel")
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openPi);
        if (active > 0) {
            b.addAction(new Notification.Action.Builder(null, "Stop Semua", stopPi).build());
        }
        return b.build();
    }
}
