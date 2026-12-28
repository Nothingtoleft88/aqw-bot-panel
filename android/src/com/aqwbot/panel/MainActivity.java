package com.aqwbot.panel;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

public final class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQ = 42;
    private static final String PANEL_URL = "http://127.0.0.1:" + LocalHttpServer.PORT + "/";
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView webView;
    private TextView loading;
    private OnBackInvokedCallback backCallback;
    private boolean loaded;
    private ApkUpdater updater;
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        updater = new ApkUpdater(this);

        if (Build.VERSION.SDK_INT >= 33
                && !getPreferences(MODE_PRIVATE).getBoolean("asked_notifications", false)
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notifications", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF130F0C);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                android.graphics.Insets insets = windowInsets.getInsets(
                    android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
                int bottom = Math.max(insets.bottom, windowInsets.getInsets(android.view.WindowInsets.Type.ime()).bottom);
                view.setPadding(insets.left, insets.top, insets.right, bottom);
                return android.view.WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }

        loading = new TextView(this);
        loading.setText("Menyalakan AQW Bot Engine lokal...");
        loading.setTextColor(0xFFF9DB85);
        loading.setGravity(android.view.Gravity.CENTER);
        root.addView(loading, new FrameLayout.LayoutParams(-1, -1));

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF130F0C);
        webView.setAlpha(0f);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                boolean isLocalPanel = view.getUrl() != null && view.getUrl().startsWith(PANEL_URL);
                if (request.isForMainFrame() && "aqw-panel://update-now".equals(uri.toString()) && isLocalPanel) {
                    updater.startUpdateNow();
                    return true;
                }
                if (request.isForMainFrame() && "aqw-panel://updates".equals(uri.toString()) && isLocalPanel) {
                    updater.checkNow();
                    return true;
                }
                if (request.isForMainFrame() && "aqw-panel://battery".equals(uri.toString())
                        && view.getUrl() != null && (PANEL_URL + "settings/profile").equals(view.getUrl())) {
                    showBatterySettings();
                    return true;
                }
                if ("http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost())
                        && uri.getPort() == LocalHttpServer.PORT) return false;
                if (request.isForMainFrame() && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (android.content.ActivityNotFoundException ignored) { /* No browser available. */ }
                }
                return true;
            }
            @Override
            public void onPageFinished(WebView view, String url) {
                if (isDestroyed() || !loaded || !BotForegroundService.isReady()) return;
                view.setVisibility(android.view.View.VISIBLE);
                view.animate().alpha(1f).setDuration(200).start();
                loading.setVisibility(android.view.View.GONE);
            }
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request.isForMainFrame()) showStartupError("Panel lokal tidak dapat dibuka. Ketuk untuk mencoba lagi.");
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView wv, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    cb.onReceiveValue(null);
                    return true;
                }
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        startEngine();
        if (getIntent() != null && ApkUpdater.ACTION_OPEN_UPDATE.equals(getIntent().getAction())) {
            main.postDelayed(() -> updater.startUpdateNow(), 400);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && ApkUpdater.ACTION_OPEN_UPDATE.equals(intent.getAction())) {
            updater.startUpdateNow();
        }
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (!BotForegroundService.isReady()) startEngine();
    }

    private void showBatterySettings() {
        PowerManager power = getSystemService(PowerManager.class);
        boolean unrestricted = power != null && power.isIgnoringBatteryOptimizations(getPackageName());
        String message = unrestricted
            ? "AQW Bot Panel sudah diizinkan berjalan saat Android menghemat daya."
            : "Cari AQW Bot Panel di pengaturan baterai. Pilih Tanpa batas atau Jangan optimalkan agar jaringan tetap tersedia saat layar mati.";
        new AlertDialog.Builder(this).setTitle("Bot saat layar mati")
            .setMessage(message).setNegativeButton("Tutup", null)
            .setPositiveButton("Buka pengaturan baterai", (dialog, action) -> {
                try {
                    startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                } catch (android.content.ActivityNotFoundException e) {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null)));
                }
            }).show();
    }

    private void startEngine() {
        main.removeCallbacksAndMessages(null);
        loading.setVisibility(android.view.View.VISIBLE);
        loading.setOnClickListener(null);
        loading.setText("Menyalakan AQW Bot Engine lokal…");
        webView.setAlpha(0f);
        webView.setVisibility(android.view.View.INVISIBLE);
        loaded = false;
        try {
            startForegroundService(new Intent(this, BotForegroundService.class).setAction(BotForegroundService.ACTION_START));
            main.postDelayed(() -> waitForServerAndLoad(0), 100);
        } catch (RuntimeException e) {
            showStartupError("Engine belum dapat dimulai. Ketuk untuk mencoba lagi.");
        }
    }

    private void waitForServerAndLoad(int attempt) {
        if (isDestroyed() || isFinishing() || loaded) return;
        if (BotForegroundService.isReady()) {
            loaded = true;
            CookieManager.getInstance().setCookie(PANEL_URL, LocalHttpServer.APP_LOGIN_COOKIE + "="
                + LocalHttpServer.APP_LOGIN_TOKEN + "; Path=/api/auth; HttpOnly; SameSite=Strict", applied -> {
                    if (!isDestroyed() && !isFinishing() && webView != null) webView.loadUrl(PANEL_URL);
                });
        } else {
            String error = BotForegroundService.getStartupError();
            if (error != null || attempt >= 80) {
                showStartupError(error == null ? "Engine lokal belum merespons." : error);
                return;
            }
            main.postDelayed(() -> waitForServerAndLoad(attempt + 1), 150);
        }
    }

    private void showStartupError(String message) {
        if (isDestroyed()) return;
        loaded = false;
        webView.setVisibility(android.view.View.INVISIBLE);
        loading.setVisibility(android.view.View.VISIBLE);
        loading.setText(message + "\nKetuk untuk mencoba lagi.");
        loading.setOnClickListener(view -> startEngine());
    }

    @Override
    protected void onResume() {
        super.onResume();
        updater.onResume();
    }

    @Override
    protected void onPause() {
        updater.onPause();
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            ValueCallback<Uri[]> callback = filePathCallback;
            filePathCallback = null;
            Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            if (results != null) {
                for (Uri uri : results) {
                    if (uri == null || !"content".equals(uri.getScheme())) { results = null; break; }
                }
            }
            callback.onReceiveValue(results);
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() { handleBack(); }

    private void handleBack() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        updater.close();
        main.removeCallbacksAndMessages(null);
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            if (webView.getParent() instanceof android.view.ViewGroup) {
                ((android.view.ViewGroup) webView.getParent()).removeView(webView);
            }
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
