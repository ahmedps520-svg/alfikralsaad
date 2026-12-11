package art.alfikr.attendance;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.app.Activity;

/**
 * The whole employee experience is the existing web app, shown in a WebView. The only native
 * additions are: a first-run consent screen for location sharing, the runtime permissions it needs,
 * and a bridge (window.AlfikrNative) the web app uses to tell the location service when a shift
 * starts and stops.
 */
public class MainActivity extends Activity {

    private static final int REQ_INIT = 101;
    private static final int REQ_FILE = 103;
    private static final int REQ_GEO = 104;
    private static final int REQ_CAM = 105;

    private WebView web;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> fileCallback;
    // A page asked for location / camera before Android granted it: answer after the system dialog.
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private PermissionRequest pendingMediaRequest;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(Config.PREFS, MODE_PRIVATE);

        web = new WebView(this);
        setContentView(buildLayout(web));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.addJavascriptInterface(new Bridge(), "AlfikrNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(Config.SITE_URL);

        if (!prefs.getBoolean("consent_asked", false)) {
            web.postDelayed(this::showConsent, 900);
        } else {
            web.postDelayed(this::checkForUpdate, 2500);
        }
    }

    /* ---------- Updates without Google Play ---------- */
    // Reads version.json from the GitHub release; if it lists a newer build, offers to download the new APK.
    private void checkForUpdate() {
        new Thread(() -> {
            java.net.HttpURLConnection c = null;
            try {
                c = (java.net.HttpURLConnection) new java.net.URL(Config.UPDATE_URL).openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(10000);
                c.setInstanceFollowRedirects(true);
                if (c.getResponseCode() != 200) return;
                java.io.InputStream is = c.getInputStream();
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[1024]; int n;
                while ((n = is.read(buf)) != -1) bo.write(buf, 0, n);
                is.close();
                org.json.JSONObject j = new org.json.JSONObject(bo.toString("UTF-8"));
                long remote = j.optLong("versionCode", 0);
                final String apk = j.optString("apk", Config.APK_URL);
                android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                long mine = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
                if (remote <= mine) return;
                runOnUiThread(() -> {
                    if (isFinishing()) return;
                    new AlertDialog.Builder(this)
                            .setTitle(R.string.update_title)
                            .setMessage(R.string.update_body)
                            .setPositiveButton(R.string.update_now, (d, w) -> {
                                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(apk))); } catch (Exception ignored) {}
                            })
                            .setNegativeButton(R.string.later, null)
                            .show();
                });
            } catch (Exception ignored) {
                // offline or no version file yet — try again next launch
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    /**
     * Android 15+ draws apps edge-to-edge (under the status and navigation bars). Keep the web page inside
     * the safe area: a brand-coloured strip behind the status bar, a white one behind the navigation bar,
     * and room for the keyboard.
     */
    private android.view.View buildLayout(WebView w) {
        android.widget.LinearLayout root = new android.widget.LinearLayout(this);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        final android.view.View top = new android.view.View(this);
        top.setBackgroundColor(0xFF053B37);
        final android.view.View bottom = new android.view.View(this);
        bottom.setBackgroundColor(0xFFFFFFFF);
        root.addView(top, new android.widget.LinearLayout.LayoutParams(-1, 0));
        root.addView(w, new android.widget.LinearLayout.LayoutParams(-1, 0, 1f));
        root.addView(bottom, new android.widget.LinearLayout.LayoutParams(-1, 0));
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                        | android.view.WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(android.view.WindowInsets.Type.ime());
                top.getLayoutParams().height = bars.top;
                bottom.getLayoutParams().height = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, 0, bars.right, 0);
                top.requestLayout(); bottom.requestLayout();
                return android.view.WindowInsets.CONSUMED;
            });
        }
        return root;
    }

    /* ---------- First-run consent ---------- */
    private void showConsent() {
        new AlertDialog.Builder(this)
                .setTitle(R.string.consent_title)
                .setMessage(R.string.consent_body)
                .setCancelable(false)
                .setPositiveButton(R.string.consent_agree, (d, w) -> {
                    prefs.edit().putBoolean(Config.KEY_CONSENT, true).putBoolean("consent_asked", true).apply();
                    requestInitialPermissions();
                    web.postDelayed(this::checkForUpdate, 4000);
                })
                .setNegativeButton(R.string.consent_decline, (d, w) -> {
                    prefs.edit().putBoolean(Config.KEY_CONSENT, false).putBoolean("consent_asked", true).apply();
                    LocationService.stop(this);
                    // Live sharing declined, but check-in itself still needs location and the camera.
                    requestInitialPermissions();
                })
                .show();
    }

    private void requestInitialPermissions() {
        if (Build.VERSION.SDK_INT >= 23) {
            java.util.ArrayList<String> req = new java.util.ArrayList<>();
            if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) req.add(Manifest.permission.ACCESS_FINE_LOCATION);
            if (!granted(Manifest.permission.CAMERA)) req.add(Manifest.permission.CAMERA);
            if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS))
                req.add(Manifest.permission.POST_NOTIFICATIONS);
            if (!req.isEmpty()) requestPermissions(req.toArray(new String[0]), REQ_INIT);
        }
    }

    private boolean granted(String p) {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == REQ_INIT) maybeStartService();
        if (code == REQ_INIT || code == REQ_GEO) {
            if (pendingGeoCallback != null) {
                boolean ok = granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION);
                pendingGeoCallback.invoke(pendingGeoOrigin, ok, false);
                pendingGeoCallback = null; pendingGeoOrigin = null;
            }
        }
        if (code == REQ_INIT || code == REQ_CAM) {
            if (pendingMediaRequest != null) {
                if (granted(Manifest.permission.CAMERA)) pendingMediaRequest.grant(pendingMediaRequest.getResources());
                else pendingMediaRequest.deny();
                pendingMediaRequest = null;
            }
        }
    }

    /* ---------- Bridge used by the web app ---------- */
    private void maybeStartService() {
        boolean consent = prefs.getBoolean(Config.KEY_CONSENT, false);
        boolean shift = prefs.getBoolean("shift_open", false);
        String token = prefs.getString(Config.KEY_TOKEN, null);
        if (consent && shift && token != null && !token.isEmpty() && granted(Manifest.permission.ACCESS_FINE_LOCATION)) {
            LocationService.start(this);
        }
    }

    class Bridge {
        @JavascriptInterface
        public void setToken(String token) {
            prefs.edit().putString(Config.KEY_TOKEN, token == null ? "" : token).apply();
            runOnUiThread(MainActivity.this::maybeStartService);
        }

        @JavascriptInterface
        public void clearToken() {
            prefs.edit().remove(Config.KEY_TOKEN).putBoolean("shift_open", false).apply();
            runOnUiThread(() -> LocationService.stop(MainActivity.this));
        }

        @JavascriptInterface
        public void shiftOpen(boolean open) {
            prefs.edit().putBoolean("shift_open", open).apply();
            runOnUiThread(() -> {
                if (open) maybeStartService();
                else LocationService.stop(MainActivity.this);
            });
        }

        @JavascriptInterface
        public boolean consented() { return prefs.getBoolean(Config.KEY_CONSENT, false); }

        @JavascriptInterface
        public void requestConsent() { runOnUiThread(MainActivity.this::showConsent); }
    }

    /* ---------- WebView plumbing ---------- */
    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            String host = u.getHost();
            if (host != null && (host.equals(Config.SITE_HOST) || host.equals(Config.OLD_SITE_HOST) || host.endsWith("forgebase.art"))) return false;
            // external links (wa.me, tel:, mailto:, maps) open outside the app
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            if (granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                cb.invoke(origin, true, false);
                return;
            }
            // The app itself doesn't have location yet: ask Android, then answer the page.
            pendingGeoOrigin = origin;
            pendingGeoCallback = cb;
            if (Build.VERSION.SDK_INT >= 23) requestPermissions(new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> {
                // grant the camera to the site so the selfie and document scanner work — asking Android first if needed
                if (granted(Manifest.permission.CAMERA)) { request.grant(request.getResources()); return; }
                pendingMediaRequest = request;
                if (Build.VERSION.SDK_INT >= 23) requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            Intent content = new Intent(Intent.ACTION_GET_CONTENT);
            content.addCategory(Intent.CATEGORY_OPENABLE);
            content.setType("*/*");
            String[] accept = params.getAcceptTypes();
            if (accept != null && accept.length > 0 && accept[0] != null && !accept[0].isEmpty())
                content.setType(accept[0]);
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                content.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(content, getString(R.string.pick_file)), REQ_FILE);
            } catch (Exception e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK) {
                if (data != null && data.getData() != null) results = new Uri[]{data.getData()};
                else if (data != null && data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    results = new Uri[n];
                    for (int i = 0; i < n; i++) results[i] = data.getClipData().getItemAt(i).getUri();
                }
            }
            if (fileCallback != null) fileCallback.onReceiveValue(results);
            fileCallback = null;
        } else {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }
}
