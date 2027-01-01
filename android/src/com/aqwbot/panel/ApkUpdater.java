package com.aqwbot.panel;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.animation.LinearInterpolator;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

final class ApkUpdater {
    static final String ACTION_OPEN_UPDATE = "com.aqwbot.panel.OPEN_UPDATE";
    private static final String RELEASES = "https://github.com/Nothingtoleft88/aqw-bot-panel/releases/";
    private static final String MANIFEST = "android-update.json";
    private static final String APK = "AQWBotPanel.apk";
    private static final String INSTALL_STATUS = "com.aqwbot.panel.UPDATE_STATUS";
    private static final String UPDATE_CHANNEL = "aqw_app_updates";
    private static final int UPDATE_NOTIF_ID = 1003;
    private static final long APK_LIMIT = 512L * 1024L * 1024L;
    private static final long MANIFEST_LIMIT = 64L * 1024L;
    private static final long DOWNLOAD_DEADLINE_MS = 10L * 60L * 1000L;

    // Shared snapshot polled by LocalHttpServer for the in-app WebView update banner & settings
    private static volatile long sCurrentVersionCode = 0;
    private static volatile String sCurrentVersionName = "";
    private static volatile boolean sChecking = false;
    private static volatile boolean sAvailable = false;
    private static volatile long sVersionCode = 0;
    private static volatile String sVersionName = "";
    private static volatile String sLastStatus = "";
    private static volatile String sStatusMessage = "";
    private static volatile long sLastCheckedAt = 0;
    private static volatile boolean sDownloading = false;
    private static volatile int sProgressPct = 0;
    private static volatile long sDownloadedBytes = 0;
    private static volatile long sTotalBytes = 0;
    private static volatile String sStageText = "";

    private static final class PendingUpdate {
        final long versionCode;
        final String versionName;
        final String sha256;
        final URI apkUri;
        PendingUpdate(long versionCode, String versionName, String sha256, URI apkUri) {
            this.versionCode = versionCode;
            this.versionName = versionName;
            this.sha256 = sha256;
            this.apkUri = apkUri;
        }
    }

    static JSONObject getStatusSnapshot() {
        JSONObject out = new JSONObject();
        try {
            out.put("current_version_code", sCurrentVersionCode);
            out.put("current_version_name", sCurrentVersionName);
            out.put("checking", sChecking);
            out.put("available", sAvailable);
            out.put("version_code", sVersionCode);
            out.put("version_name", sVersionName);
            out.put("last_status", sLastStatus);
            out.put("status_message", sStatusMessage);
            out.put("last_checked_at", sLastCheckedAt);
            out.put("downloading", sDownloading);
            out.put("progress", sProgressPct);
            out.put("downloaded_bytes", sDownloadedBytes);
            out.put("total_bytes", sTotalBytes);
            out.put("stage", sStageText);
        } catch (Exception ignored) {}
        return out;
    }

    private final Activity activity;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean visible;
    private boolean checking;
    private boolean downloading;
    private volatile boolean downloadCancelled;
    private boolean permissionPending;
    private boolean installing;
    private boolean dialogOpen;
    private volatile boolean closed;
    private boolean startupChecked;
    private PendingUpdate pendingUpdate;
    private File staged;
    private String stagedVersion;
    private Intent pendingConfirmation;

    private AlertDialog downloadDialog;
    private ProgressBar progressBar;
    private ProgressBar spinnerBar;
    private TextView progressTitleView;
    private TextView progressStatsView;
    private TextView progressStageView;
    private ObjectAnimator pulseAnim;

    ApkUpdater(Activity activity) {
        this.activity = activity;
        try {
            PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            sCurrentVersionCode = version(info);
            sCurrentVersionName = info.versionName == null ? "" : info.versionName;
        } catch (Exception ignored) {}
        activity.getSharedPreferences("android_updates", Context.MODE_PRIVATE).edit().remove("token").apply();
        createUpdateChannel();
        IntentFilter filter = new IntentFilter(INSTALL_STATUS);
        if (Build.VERSION.SDK_INT >= 33) activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else activity.registerReceiver(receiver, filter, "com.aqwbot.panel.UPDATE_CALLBACK", null);
    }

    void onResume() {
        visible = true;
        if (pendingConfirmation != null) {
            Intent confirmation = pendingConfirmation;
            pendingConfirmation = null;
            activity.startActivity(confirmation);
            return;
        }
        if (permissionPending) {
            permissionPending = false;
            if (activity.getPackageManager().canRequestPackageInstalls()) install();
            else toast("Izin instalasi belum diberikan.");
            return;
        }
        if (staged != null) {
            offerInstall();
        } else if (!startupChecked) {
            startupChecked = true;
            check(false, false);
        }
    }

    void onPause() { visible = false; }

    void close() {
        closed = true;
        downloadCancelled = true;
        dismissDownloadDialog();
        try { activity.unregisterReceiver(receiver); } catch (Exception ignored) {}
        executor.shutdownNow();
        clearStaged();
    }

    void checkNow() {
        if (staged != null) offerInstall();
        else if (downloading) showDownloadDialog(sVersionName);
        else if (checking) toast("Sedang memeriksa update…");
        else check(true, false);
    }

    void startUpdateNow() {
        if (staged != null) {
            install();
            return;
        }
        if (downloading) {
            showDownloadDialog(sVersionName);
            return;
        }
        if (pendingUpdate != null) {
            startDownload(pendingUpdate);
            return;
        }
        check(true, true);
    }

    private void check(boolean manual, boolean autoStartDownload) {
        if (closed || installing || checking || downloading || dialogOpen) return;
        checking = true;
        sChecking = true;
        sStatusMessage = "Memeriksa update…";
        if (manual) toast("Memeriksa update…");
        executor.execute(() -> {
            PendingUpdate found = null;
            String message = "";
            String resultCode = "";
            try {
                JSONObject manifest = json(URI.create(RELEASES + "latest/download/" + MANIFEST), MANIFEST_LIMIT);
                long newVersion = manifest.getLong("versionCode");
                PackageInfo current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), signatureFlag());
                sCurrentVersionCode = version(current);
                sCurrentVersionName = current.versionName == null ? "" : current.versionName;
                if (newVersion > version(current)) {
                    String versionName = manifest.getString("versionName");
                    String sha256 = manifest.getString("sha256");
                    if (!APK.equals(manifest.getString("asset"))
                            || !versionName.matches("[0-9A-Za-z.\\-]{1,40}")
                            || !sha256.matches("[a-fA-F0-9]{64}")) {
                        throw new IOException("Metadata update tidak valid.");
                    }
                    found = new PendingUpdate(
                        newVersion,
                        versionName,
                        sha256,
                        URI.create(RELEASES + "download/android-v" + versionName + "/" + APK)
                    );
                    resultCode = "available";
                    message = "Update v" + versionName + " tersedia.";
                } else {
                    resultCode = "up_to_date";
                    message = "APK sudah versi terbaru (v" + sCurrentVersionName + ").";
                }
            } catch (Exception e) {
                resultCode = "error";
                message = e instanceof ReleaseHttpError && ((ReleaseHttpError) e).status == 404
                    ? "Rilis APK belum tersedia."
                    : "Update belum dapat diperiksa. Periksa koneksi internet lalu coba lagi.";
            }

            PendingUpdate resolved = found;
            String status = message;
            String finalResult = resultCode;
            long checkedAt = System.currentTimeMillis();
            activity.runOnUiThread(() -> {
                checking = false;
                sChecking = false;
                sLastCheckedAt = checkedAt;
                sLastStatus = finalResult;
                sStatusMessage = status;
                if (closed) return;
                if (resolved != null) {
                    pendingUpdate = resolved;
                    sAvailable = true;
                    sVersionCode = resolved.versionCode;
                    sVersionName = resolved.versionName;
                    postUpdateAvailableNotification(resolved.versionName);
                    if (autoStartDownload) {
                        startDownload(resolved);
                    } else {
                        offerDownloadPrompt(resolved);
                    }
                } else {
                    sAvailable = false;
                    sVersionCode = 0;
                    sVersionName = "";
                    cancelUpdateNotification();
                    if (manual && visible) toast(status);
                }
            });
        });
    }

    private void offerDownloadPrompt(PendingUpdate target) {
        if (!visible || closed || installing || downloading || dialogOpen || target == null) return;
        dialogOpen = true;
        new AlertDialog.Builder(activity)
            .setTitle("Update v" + target.versionName + " tersedia")
            .setMessage("Pembaruan APK siap diunduh. Klik Update Sekarang untuk langsung mengunduh dan memasang pembaruan.")
            .setPositiveButton("Update Sekarang", (dialog, which) -> startDownload(target))
            .setNegativeButton("Nanti", null)
            .setOnDismissListener(dialog -> dialogOpen = false)
            .show();
    }

    private void startDownload(PendingUpdate target) {
        if (closed || installing || downloading || target == null) return;
        downloading = true;
        downloadCancelled = false;
        sDownloading = true;
        sProgressPct = 0;
        sDownloadedBytes = 0;
        sTotalBytes = 0;
        sStageText = "Menghubungkan ke server rilis...";
        showDownloadDialog(target.versionName);
        postDownloadProgressNotification(target.versionName, 0, true);

        executor.execute(() -> {
            File file = null;
            String errorMsg = "";
            try {
                file = File.createTempFile("aqw-upd-", ".apk", activity.getCacheDir());
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (OutputStream out = new FileOutputStream(file)) {
                    transferApkWithProgress(target.apkUri, target.versionName, out, digest);
                }
                if (downloadCancelled || closed) throw new IOException("Unduhan dibatalkan.");

                updateProgressUi(100, sDownloadedBytes, sTotalBytes > 0 ? sTotalBytes : sDownloadedBytes, "Memverifikasi SHA-256 & sertifikat...");
                String actualHash = CryptoUtil.bytesToHex(digest.digest());
                if (!actualHash.equalsIgnoreCase(target.sha256)) {
                    throw new IOException("Checksum APK berbeda.");
                }
                PackageInfo current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), signatureFlag());
                PackageInfo candidate = activity.getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(), signatureFlag());
                if (candidate == null
                        || !current.packageName.equals(candidate.packageName)
                        || version(candidate) != target.versionCode
                        || !target.versionName.equals(candidate.versionName)
                        || !sameSigners(current, candidate)) {
                    throw new IOException("Paket update gagal diverifikasi.");
                }
            } catch (Exception e) {
                if (file != null) file.delete();
                file = null;
                errorMsg = downloadCancelled ? "Unduhan dibatalkan." : (e.getMessage() != null ? e.getMessage() : "Gagal mengunduh update.");
            }

            File downloaded = file;
            String err = errorMsg;
            activity.runOnUiThread(() -> {
                downloading = false;
                sDownloading = false;
                dismissDownloadDialog();
                cancelUpdateNotification();
                if (closed) {
                    if (downloaded != null) downloaded.delete();
                    return;
                }
                if (downloaded != null) {
                    clearStaged();
                    staged = downloaded;
                    stagedVersion = target.versionName;
                    sStageText = "Siap dipasang";
                    if (visible) install();
                    else postUpdateAvailableNotification(target.versionName);
                } else if (!err.isEmpty()) {
                    sStageText = err;
                    toast(err);
                }
            });
        });
    }

    private void showDownloadDialog(String versionName) {
        if (!visible || closed) return;
        if (downloadDialog != null && downloadDialog.isShowing()) return;

        int pad = dp(20);
        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, dp(18), pad, dp(16));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF1A1410);
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), 0xFFE6B333);
        root.setBackground(bg);

        LinearLayout header = new LinearLayout(activity);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        spinnerBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleSmall);
        spinnerBar.setIndeterminateTintList(ColorStateList.valueOf(0xFFE6B333));
        LinearLayout.LayoutParams spLp = new LinearLayout.LayoutParams(dp(22), dp(22));
        spLp.rightMargin = dp(10);
        header.addView(spinnerBar, spLp);

        progressTitleView = new TextView(activity);
        progressTitleView.setText("Mengunduh Update v" + (versionName == null || versionName.isEmpty() ? "Baru" : versionName));
        progressTitleView.setTextColor(0xFFF9DB85);
        progressTitleView.setTextSize(16f);
        progressTitleView.setTypeface(progressTitleView.getTypeface(), android.graphics.Typeface.BOLD);
        header.addView(progressTitleView);
        root.addView(header);

        progressStageView = new TextView(activity);
        progressStageView.setText(sStageText.isEmpty() ? "Menghubungkan ke server..." : sStageText);
        progressStageView.setTextColor(0xFFB8AA97);
        progressStageView.setTextSize(12f);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(-1, -2);
        stLp.topMargin = dp(10);
        root.addView(progressStageView, stLp);

        progressBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setIndeterminate(sTotalBytes <= 0);
        progressBar.setProgress(sProgressPct);
        progressBar.setProgressTintList(ColorStateList.valueOf(0xFFE6B333));
        progressBar.setIndeterminateTintList(ColorStateList.valueOf(0xFFE6B333));
        progressBar.setProgressBackgroundTintList(ColorStateList.valueOf(0xFF3A2D20));
        LinearLayout.LayoutParams pbLp = new LinearLayout.LayoutParams(-1, dp(10));
        pbLp.topMargin = dp(12);
        root.addView(progressBar, pbLp);

        // Subtle pulse animation on the progress bar while actively downloading
        pulseAnim = ObjectAnimator.ofFloat(progressBar, "alpha", 1.0f, 0.55f, 1.0f);
        pulseAnim.setDuration(1100);
        pulseAnim.setRepeatCount(ValueAnimator.INFINITE);
        pulseAnim.setInterpolator(new LinearInterpolator());
        pulseAnim.start();

        progressStatsView = new TextView(activity);
        progressStatsView.setTextColor(0xFFF1EAD8);
        progressStatsView.setTextSize(13f);
        progressStatsView.setGravity(Gravity.CENTER_HORIZONTAL);
        progressStatsView.setText(formatProgressStats(sProgressPct, sDownloadedBytes, sTotalBytes, 0L));
        LinearLayout.LayoutParams svLp = new LinearLayout.LayoutParams(-1, -2);
        svLp.topMargin = dp(8);
        root.addView(progressStatsView, svLp);

        AlertDialog dlg = new AlertDialog.Builder(activity)
            .setView(root)
            .setCancelable(false)
            .setNegativeButton("Sembunyikan", (d, w) -> {
                if (pulseAnim != null) { pulseAnim.cancel(); pulseAnim = null; }
            })
            .setNeutralButton("Batal Unduh", (d, w) -> {
                downloadCancelled = true;
            })
            .create();
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT));
        }
        downloadDialog = dlg;
    }

    private void dismissDownloadDialog() {
        if (pulseAnim != null) {
            try { pulseAnim.cancel(); } catch (Exception ignored) {}
            pulseAnim = null;
        }
        if (downloadDialog != null) {
            try { if (downloadDialog.isShowing()) downloadDialog.dismiss(); } catch (Exception ignored) {}
            downloadDialog = null;
        }
    }

    private void updateProgressUi(int pct, long received, long total, String stage) {
        updateProgressUi(pct, received, total, stage, 0L);
    }

    private void updateProgressUi(int pct, long received, long total, String stage, long bytesPerSec) {
        sProgressPct = pct;
        sDownloadedBytes = received;
        sTotalBytes = total;
        sStageText = stage;
        activity.runOnUiThread(() -> {
            if (closed || downloadDialog == null || !downloadDialog.isShowing()) return;
            if (progressStageView != null) progressStageView.setText(stage);
            if (progressBar != null) {
                boolean ind = total <= 0 && pct < 100;
                progressBar.setIndeterminate(ind);
                if (!ind) {
                    if (Build.VERSION.SDK_INT >= 24) progressBar.setProgress(pct, true);
                    else progressBar.setProgress(pct);
                }
            }
            if (progressStatsView != null) {
                progressStatsView.setText(formatProgressStats(pct, received, total, bytesPerSec));
            }
        });
    }

    private static String formatProgressStats(int pct, long received, long total, long bps) {
        double gotMb = received / (1024.0 * 1024.0);
        String speed = bps > 0 ? String.format(Locale.US, "  •  %.1f MB/s", bps / (1024.0 * 1024.0)) : "";
        if (total > 0) {
            double totalMb = total / (1024.0 * 1024.0);
            return String.format(Locale.US, "%.1f MB / %.1f MB  (%d%%)%s", gotMb, totalMb, pct, speed);
        }
        return String.format(Locale.US, "%.1f MB diunduh...%s", gotMb, speed);
    }

    private int dp(int v) {
        return Math.round(v * activity.getResources().getDisplayMetrics().density);
    }

    private static JSONObject json(URI uri, long max) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        transferManifest(uri, max, out);
        return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
    }

    private static void transferManifest(URI uri, long limit, OutputStream out) throws Exception {
        for (int hop = 0; hop < 5; hop++) {
            validateUpdateHost(uri);
            HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(15000);
                connection.setRequestProperty("Accept", "application/octet-stream");
                connection.setRequestProperty("User-Agent", "AQW-Bot-Panel-Android");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirect update tidak valid.");
                    uri = uri.resolve(location);
                    continue;
                }
                if (status != 200) throw new ReleaseHttpError(status);
                try (InputStream in = connection.getInputStream()) {
                    byte[] chunk = new byte[8192];
                    long received = 0;
                    long deadline = SystemClock.elapsedRealtime() + 30000L;
                    for (int n; (n = in.read(chunk)) >= 0;) {
                        received += n;
                        if (received > limit || SystemClock.elapsedRealtime() > deadline || Thread.currentThread().isInterrupted()) {
                            throw new IOException("Unduhan manifest dibatalkan.");
                        }
                        out.write(chunk, 0, n);
                    }
                    if (received == 0) throw new IOException("Manifest update kosong.");
                    return;
                }
            } finally { connection.disconnect(); }
        }
        throw new IOException("Terlalu banyak redirect update.");
    }

    private void transferApkWithProgress(URI uri, String versionName, OutputStream out, MessageDigest digest) throws Exception {
        for (int hop = 0; hop < 6; hop++) {
            validateUpdateHost(uri);
            HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(12000);
                connection.setReadTimeout(25000);
                connection.setRequestProperty("Accept", "application/octet-stream");
                connection.setRequestProperty("User-Agent", "AQW-Bot-Panel-Android");
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirect update tidak valid.");
                    uri = uri.resolve(location);
                    continue;
                }
                if (status != 200) throw new ReleaseHttpError(status);

                long total = connection.getContentLengthLong();
                long deadline = SystemClock.elapsedRealtime() + DOWNLOAD_DEADLINE_MS;
                long startedAt = SystemClock.elapsedRealtime();
                long lastUiAt = 0;
                long lastNotifAt = 0;
                updateProgressUi(0, 0L, total, "Mengunduh APK v" + versionName + "...", 0L);

                try (InputStream in = connection.getInputStream()) {
                    byte[] chunk = new byte[32768];
                    long received = 0;
                    for (int n; (n = in.read(chunk)) >= 0;) {
                        if (downloadCancelled || closed || Thread.currentThread().isInterrupted()) {
                            throw new IOException("Unduhan dibatalkan.");
                        }
                        received += n;
                        if (received > APK_LIMIT) {
                            throw new IOException("Ukuran APK melebihi batas.");
                        }
                        if (SystemClock.elapsedRealtime() > deadline) {
                            throw new IOException("Waktu unduhan habis.");
                        }
                        out.write(chunk, 0, n);
                        if (digest != null) digest.update(chunk, 0, n);

                        long now = SystemClock.elapsedRealtime();
                        if (now - lastUiAt >= 120 || (total > 0 && received >= total)) {
                            lastUiAt = now;
                            long elapsedMs = Math.max(1L, now - startedAt);
                            long bps = (received * 1000L) / elapsedMs;
                            int pct = total > 0 ? (int) Math.min(100, (received * 100L) / total) : 0;
                            updateProgressUi(pct, received, total, "Mengunduh APK v" + versionName + "...", bps);
                            if (now - lastNotifAt >= 750 || (total > 0 && received >= total)) {
                                lastNotifAt = now;
                                postDownloadProgressNotification(versionName, pct, total <= 0);
                            }
                        }
                    }
                    if (received == 0) throw new IOException("Aset APK kosong.");
                    return;
                }
            } finally { connection.disconnect(); }
        }
        throw new IOException("Terlalu banyak redirect update.");
    }

    private static void validateUpdateHost(URI uri) throws IOException {
        String host = uri.getHost();
        if (!"https".equals(uri.getScheme()) || uri.getRawUserInfo() != null || uri.getPort() != -1
                || (!("github.com".equals(host) && uri.getRawPath().startsWith("/Nothingtoleft88/aqw-bot-panel/releases/"))
                && !"release-assets.githubusercontent.com".equals(host) && !"objects.githubusercontent.com".equals(host))) {
            throw new IOException("Host update tidak diizinkan.");
        }
    }

    private void createUpdateChannel() {
        NotificationManager nm = activity.getSystemService(NotificationManager.class);
        if (nm != null && Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(UPDATE_CHANNEL, "Pembaruan Aplikasi", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Notifikasi dan progress unduhan APK AQW Bot Panel.");
            nm.createNotificationChannel(ch);
        }
    }

    private int launcherIconId() {
        int id = activity.getResources().getIdentifier("ic_launcher", "drawable", activity.getPackageName());
        return id != 0 ? id : android.R.drawable.stat_sys_download_done;
    }

    private void postUpdateAvailableNotification(String versionName) {
        NotificationManager nm = activity.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Intent intent = new Intent(activity, MainActivity.class)
            .setAction(ACTION_OPEN_UPDATE)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(activity, 31, intent, flags);
        Notification n = (Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(activity, UPDATE_CHANNEL) : new Notification.Builder(activity))
            .setSmallIcon(launcherIconId())
            .setContentTitle("Update APK v" + versionName + " tersedia")
            .setContentText("Ketuk untuk langsung unduh & pasang pembaruan.")
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build();
        try { nm.notify(UPDATE_NOTIF_ID, n); } catch (SecurityException ignored) {}
    }

    private void postDownloadProgressNotification(String versionName, int pct, boolean indeterminate) {
        NotificationManager nm = activity.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Intent intent = new Intent(activity, MainActivity.class)
            .setAction(ACTION_OPEN_UPDATE)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(activity, 31, intent, flags);
        Notification n = (Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(activity, UPDATE_CHANNEL) : new Notification.Builder(activity))
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Mengunduh Update v" + versionName)
            .setContentText(indeterminate ? "Menghubungkan..." : (pct + "% selesai"))
            .setProgress(100, pct, indeterminate)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build();
        try { nm.notify(UPDATE_NOTIF_ID, n); } catch (SecurityException ignored) {}
    }

    private void cancelUpdateNotification() {
        NotificationManager nm = activity.getSystemService(NotificationManager.class);
        if (nm != null) nm.cancel(UPDATE_NOTIF_ID);
    }

    private void offerInstall() {
        if (!visible || closed || installing || dialogOpen || staged == null) return;
        dialogOpen = true;
        new AlertDialog.Builder(activity).setTitle("Update v" + stagedVersion + " siap")
            .setMessage("Android akan meminta konfirmasi. Bot yang sedang berjalan akan berhenti saat APK diperbarui.")
            .setPositiveButton("Pasang", (dialog, which) -> install())
            .setNegativeButton("Nanti", (dialog, which) -> clearStaged())
            .setOnCancelListener(dialog -> clearStaged())
            .setOnDismissListener(dialog -> dialogOpen = false)
            .show();
    }

    private void install() {
        if (staged == null || installing || closed) return;
        PackageManager pm = activity.getPackageManager();
        if (!pm.canRequestPackageInstalls()) {
            permissionPending = true;
            try {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            } catch (RuntimeException e) {
                permissionPending = false;
                toast("Buka izin pemasangan aplikasi dari pengaturan Android.");
            }
            return;
        }
        installing = true;
        File file = staged;
        executor.execute(() -> {
            PackageInstaller installer = pm.getPackageInstaller();
            int sessionId = -1;
            try {
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(activity.getPackageName());
                params.setSize(file.length());
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
                sessionId = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(sessionId);
                        InputStream in = new FileInputStream(file)) {
                    try (OutputStream out = session.openWrite("base.apk", 0, file.length())) {
                        byte[] bytes = new byte[16384];
                        for (int n; (n = in.read(bytes)) != -1;) out.write(bytes, 0, n);
                        session.fsync(out);
                    }
                    if (closed) throw new IOException("Activity ditutup.");
                    Intent callback = new Intent(INSTALL_STATUS).setPackage(activity.getPackageName());
                    int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
                    session.commit(PendingIntent.getBroadcast(activity, sessionId, callback, flags | PendingIntent.FLAG_UPDATE_CURRENT).getIntentSender());
                }
            } catch (Exception e) {
                if (sessionId >= 0) {
                    try { installer.abandonSession(sessionId); } catch (RuntimeException ignored) { /* Already closed. */ }
                }
                activity.runOnUiThread(() -> { installing = false; if (!closed) toast("APK belum dapat dipasang."); });
            }
        });
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent result) {
            if (!installing || closed) return;
            int status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = result.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null && visible) activity.startActivity(confirm);
                else pendingConfirmation = confirm;
            } else {
                installing = false;
                clearStaged();
                if (status != PackageInstaller.STATUS_SUCCESS) toast("Pemasangan update belum selesai.");
            }
        }
    };

    private void clearStaged() {
        if (staged != null) staged.delete();
        staged = null;
    }

    private void toast(String text) {
        if (!closed) Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }

    private static int signatureFlag() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    private static long version(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    private static boolean sameSigners(PackageInfo left, PackageInfo right) {
        Signature[] a = Build.VERSION.SDK_INT >= 28 && left.signingInfo != null ? left.signingInfo.getApkContentsSigners() : left.signatures;
        Signature[] b = Build.VERSION.SDK_INT >= 28 && right.signingInfo != null ? right.signingInfo.getApkContentsSigners() : right.signatures;
        return a != null && b != null && a.length > 0 && a.length == b.length
            && new java.util.HashSet<>(Arrays.asList(a)).equals(new java.util.HashSet<>(Arrays.asList(b)));
    }

    private static final class ReleaseHttpError extends IOException {
        final int status;
        ReleaseHttpError(int status) { this.status = status; }
    }
}
