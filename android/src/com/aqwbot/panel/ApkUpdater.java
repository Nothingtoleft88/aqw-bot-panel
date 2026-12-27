package com.aqwbot.panel;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.widget.EditText;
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
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

final class ApkUpdater {
    private static final String RELEASES = "https://api.github.com/repos/Nothingtoleft88/aqw-bot-panel/releases/";
    private static final String MANIFEST = "android-update.json";
    private static final String APK = "AQWBotPanel.apk";
    private static final String INSTALL_STATUS = "com.aqwbot.panel.UPDATE_STATUS";
    private static final String KEY_ALIAS = "aqwbot_release_token";
    private static final int APK_LIMIT = 64 * 1024 * 1024;
    private final Activity activity;
    private final SharedPreferences prefs;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean visible;
    private boolean checking;
    private boolean permissionPending;
    private boolean installing;
    private boolean dialogOpen;
    private volatile boolean closed;
    private File staged;
    private String stagedVersion;
    private Intent pendingConfirmation;

    ApkUpdater(Activity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("android_updates", Context.MODE_PRIVATE);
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
        if (staged != null) offerInstall();
        else check(false);
    }

    void onPause() { visible = false; }

    void close() {
        closed = true;
        activity.unregisterReceiver(receiver);
        executor.shutdownNow();
        clearStaged();
    }

    void showSettings() {
        if (!prefs.contains("token")) { askForToken(); return; }
        new AlertDialog.Builder(activity).setTitle("Update APK")
            .setMessage("Aplikasi memeriksa rilis privat GitHub setiap dibuka.")
            .setPositiveButton("Periksa sekarang", (dialog, which) -> { if (staged != null) offerInstall(); else check(true); })
            .setNeutralButton("Ganti token", (dialog, which) -> askForToken())
            .setNegativeButton("Tutup", null).show();
    }

    private void askForToken() {
        EditText input = new EditText(activity);
        input.setSingleLine(true);
        input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        input.setHint("Token GitHub baca-saja");
        AlertDialog dialog = new AlertDialog.Builder(activity).setTitle("Hubungkan update otomatis")
            .setMessage("Gunakan fine-grained token untuk repo aqw-bot-panel dengan Contents: Read-only.")
            .setView(input)
            .setPositiveButton("Simpan dan periksa", (d, which) -> {
                String token = input.getText().toString().trim();
                input.setText("");
                if (!token.matches("[A-Za-z0-9_]{20,512}")) { toast("Format token GitHub tidak valid."); return; }
                try {
                    writeToken(token);
                    check(true);
                } catch (Exception e) { toast("Token tidak dapat disimpan."); }
            })
            .setNegativeButton("Nanti", null).create();
        dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }

    private void check(boolean manual) {
        if (closed || installing || checking || dialogOpen || !prefs.contains("token")) return;
        checking = true;
        if (manual) toast("Memeriksa update…");
        executor.execute(() -> {
            File download = null;
            String versionName = "";
            String message = "";
            try {
                String token = readToken();
                JSONObject release = json(URI.create(RELEASES + "latest"), "application/vnd.github+json", token, 256 * 1024);
                JSONArray assets = release.getJSONArray("assets");
                JSONObject manifest = json(asset(assets, MANIFEST), "application/octet-stream", token, 32 * 1024);
                long newVersion = manifest.getLong("versionCode");
                PackageInfo current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), signatureFlag());
                if (newVersion > version(current)) {
                    versionName = manifest.getString("versionName");
                    if (!APK.equals(manifest.getString("asset")) || !versionName.matches("[0-9A-Za-z.\\-]{1,40}")) {
                        throw new IOException("Metadata update tidak valid.");
                    }
                    download = download(asset(assets, APK), token, manifest.getString("sha256"));
                    PackageInfo candidate = activity.getPackageManager().getPackageArchiveInfo(download.getAbsolutePath(), signatureFlag());
                    if (candidate == null || !current.packageName.equals(candidate.packageName) || version(candidate) != newVersion
                            || !versionName.equals(candidate.versionName) || !sameSigners(current, candidate)) {
                        throw new IOException("Paket update gagal diverifikasi.");
                    }
                } else {
                    message = "APK sudah versi terbaru.";
                }
            } catch (Exception e) {
                if (download != null) download.delete();
                download = null;
                message = e instanceof ReleaseHttpError && (((ReleaseHttpError) e).status == 401 || ((ReleaseHttpError) e).status == 404)
                    ? "Rilis belum tersedia atau token GitHub tidak punya akses."
                    : "Update belum dapat diperiksa. Coba kembali dari Profil.";
            }
            File result = download;
            String label = versionName;
            String status = message;
            activity.runOnUiThread(() -> {
                checking = false;
                if (closed) { if (result != null) result.delete(); return; }
                if (result != null) {
                    clearStaged();
                    staged = result;
                    stagedVersion = label;
                    offerInstall();
                } else if (manual && visible) toast(status);
            });
        });
    }

    private static URI asset(JSONArray assets, String name) throws Exception {
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            long id = asset.optLong("id");
            if (id > 0 && name.equals(asset.optString("name"))) return URI.create(RELEASES + "assets/" + id);
        }
        throw new IOException("Aset rilis belum tersedia.");
    }

    private static JSONObject json(URI uri, String accept, String token, int max) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        transfer(uri, accept, token, max, out, null);
        return new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8));
    }

    private File download(URI uri, String token, String expected) throws Exception {
        if (!expected.matches("[a-fA-F0-9]{64}")) throw new IOException("Checksum update tidak valid.");
        File file = File.createTempFile("aqw-upd-", ".apk", activity.getCacheDir());
        boolean valid = false;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (OutputStream out = new FileOutputStream(file)) {
                transfer(uri, "application/octet-stream", token, APK_LIMIT, out, digest);
            }
            valid = CryptoUtil.bytesToHex(digest.digest()).equalsIgnoreCase(expected);
            if (!valid) throw new IOException("Checksum APK berbeda.");
            return file;
        } finally {
            if (!valid) file.delete();
        }
    }

    private static void transfer(URI uri, String accept, String token, int limit, OutputStream out,
            MessageDigest digest) throws Exception {
        for (int hop = 0; hop < 5; hop++) {
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || uri.getRawUserInfo() != null || uri.getPort() != -1
                    || (!"api.github.com".equals(host) && !"release-assets.githubusercontent.com".equals(host)
                    && !"objects.githubusercontent.com".equals(host))) {
                throw new IOException("Host update tidak diizinkan.");
            }
            HttpURLConnection connection = (HttpURLConnection) uri.toURL().openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(12000);
                connection.setRequestProperty("Accept", accept);
                connection.setRequestProperty("User-Agent", "AQW-Bot-Panel-Android");
                if (hop == 0 && "api.github.com".equals(host)) {
                    connection.setRequestProperty("Authorization", "Bearer " + token);
                    connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                }
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirect update tidak valid.");
                    uri = uri.resolve(location);
                    continue;
                }
                if (status != 200) throw new ReleaseHttpError(status);
                try (InputStream in = connection.getInputStream()) {
                    byte[] chunk = new byte[16384];
                    int received = 0;
                    long deadline = android.os.SystemClock.elapsedRealtime() + 60000;
                    for (int n; (n = in.read(chunk)) >= 0;) {
                        received += n;
                        if (received > limit || android.os.SystemClock.elapsedRealtime() > deadline
                                || Thread.currentThread().isInterrupted()) throw new IOException("Unduhan update dibatalkan.");
                        out.write(chunk, 0, n);
                        if (digest != null) digest.update(chunk, 0, n);
                    }
                    if (received == 0) throw new IOException("Aset update kosong.");
                    return;
                }
            } finally { connection.disconnect(); }
        }
        throw new IOException("Terlalu banyak redirect update.");
    }

    private void offerInstall() {
        if (!visible || closed || installing || dialogOpen || staged == null) return;
        dialogOpen = true;
        new AlertDialog.Builder(activity).setTitle("Update " + stagedVersion + " siap")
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

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return (SecretKey) store.getKey(KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private void writeToken(String token) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        String value = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":"
            + Base64.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        if (!prefs.edit().putString("token", value).commit()) throw new IOException("Token tidak tersimpan.");
    }

    private String readToken() throws Exception {
        String[] parts = prefs.getString("token", "").split(":", 2);
        if (parts.length != 2) throw new IOException("Token update belum tersedia.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private static final class ReleaseHttpError extends IOException {
        final int status;
        ReleaseHttpError(int status) { this.status = status; }
    }
}
