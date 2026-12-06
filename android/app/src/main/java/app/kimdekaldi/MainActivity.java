package app.kimdekaldi;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String PAPER = "#0C1511";
    private static final int ALLOW_NOTIFICATIONS = 72;
    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(PAPER));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(PAPER));
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets padding = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return insets;
            });
            root.requestApplyInsets();
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        web.addJavascriptInterface(new Bridge(), "DaybookAndroid");
        web.setWebViewClient(new BundledContent());
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(HOME);
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static String mimeType(String path) {
        return switch (path) {
            case "/index.html" -> "text/html";
            case "/app.js", "/config.js", "/dates.js" -> "text/javascript";
            case "/styles.css" -> "text/css";
            case "/assets/fonts/newsreader-latin.woff2", "/assets/fonts/newsreader-latin-ext.woff2" -> "font/woff2";
            default -> null;
        };
    }

    private class BundledContent extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            return !isLocal(uri) || !"/index.html".equals(uri.getPath());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath() == null ? "" : uri.getPath();
            String mime = isLocal(uri) && "GET".equals(request.getMethod()) ? mimeType(path) : null;
            if (mime != null) {
                try {
                    return new WebResourceResponse(mime, mime.startsWith("font/") ? null : "UTF-8",
                        200, "OK", Collections.singletonMap("Content-Security-Policy",
                            "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; " +
                            "img-src 'self' data:; frame-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'"),
                        getAssets().open(path.substring(1)));
                } catch (IOException ignored) {
                    // Unavailable package content never falls back to the network.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshReminderView();
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == ALLOW_NOTIFICATIONS) refreshReminderView();
    }

    private void refreshReminderView() {
        ReminderReceiver.refresh(this, Instant.now(), false);
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('daybook-reminders-change'))", null);
    }

    private void requestReminderAccess() {
        var preferences = getSharedPreferences("reminders", MODE_PRIVATE);
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            (!preferences.getBoolean("asked", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            preferences.edit().putBoolean("asked", true).apply();
            requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, ALLOW_NOTIFICATIONS);
            return;
        }
        boolean appEnabled = getSystemService(NotificationManager.class).areNotificationsEnabled();
        Intent settings = new Intent(appEnabled ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS : Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, ReminderReceiver.CHANNEL);
        try {
            startActivity(settings);
        } catch (ActivityNotFoundException error) {
            showMessage("Bildirim ayarları açılamadı.");
        }
    }

    public final class Bridge {
        @JavascriptInterface
        public void updateReminders(String rules) {
            ReminderReceiver.update(MainActivity.this, rules);
        }

        @JavascriptInterface
        public boolean remindersEnabled() {
            return ReminderReceiver.enabled(MainActivity.this);
        }

        @JavascriptInterface
        public String postponedReminders() {
            return ReminderReceiver.postponed(MainActivity.this);
        }

        @JavascriptInterface
        public void requestReminderAccess() {
            runOnUiThread(MainActivity.this::requestReminderAccess);
        }

    }

    private void showMessage(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    private void goBack() {
        web.evaluateJavascript("(() => { const dialog = document.querySelector('dialog[open]'); " +
            "if (dialog) { dialog.close(); return true; } const editor = document.querySelector('#editor:not([hidden])'); if (!editor) return false; document.querySelector('#cancel').click(); return true; })()", closed -> {
            if ("true".equals(closed) || isFinishing()) return;
            if (web.canGoBack()) web.goBack();
            else finish();
        });
    }

    @Override
    public void onBackPressed() {
        goBack();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override
    protected void onDestroy() {
        web.removeJavascriptInterface("DaybookAndroid");
        ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
