package vn.sanma.game;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import java.util.ArrayList;
import java.util.List;

/**
 * Full-screen WebView that runs the bundled game (assets/game/) in light mode: no server, no Chrome, no notification.
 * Pages are served through WebViewAssetLoader from the https pseudo-host below, so ES modules and the importmap work.
 * JS bridge "SanMaApp": isApp(), stepsAvailable(); every Android step is pushed as window.__sanmaStep(ts).
 */
public class WebActivity extends Activity implements SensorEventListener {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String START_URL = ORIGIN + "/assets/game/index.html";
    private static final int REQ_ALL = 7, REQ_CAMERA = 8;

    private WebView web;
    private SensorManager sensors;
    private Sensor stepSensor;
    private boolean stepsRegistered = false;
    private PermissionRequest pendingWebRequest;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        sensors = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        stepSensor = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#1A1220")); // same as the game start screen
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        setContentView(web);
        setupWebView();
        web.loadUrl(START_URL);
        askPermissionsOnce();
    }

    private void setupWebView() {
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        web.addJavascriptInterface(new Bridge(), "SanMaApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !HOST.equals(r.getUrl().getHost()); // the game never leaves its own pseudo-host
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest req) {
                runOnUiThread(() -> handleWebPermission(req));
            }
        });
    }

    /** Camera for our own origin only; nothing else (no microphone, no location). */
    private void handleWebPermission(PermissionRequest req) {
        boolean ours = ORIGIN.equals(originOf(req.getOrigin()));
        boolean wantsCamera = false;
        for (String r : req.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCamera = true;
        if (!ours || !wantsCamera) { req.deny(); return; }
        if (has(Manifest.permission.CAMERA)) {
            req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else if (Build.VERSION.SDK_INT >= 23 && (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) || !askedCamera)) {
            askedCamera = true;
            pendingWebRequest = req;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        } else {
            req.deny();
            Toast.makeText(this, R.string.msg_camera_settings, Toast.LENGTH_LONG).show();
        }
    }

    private boolean askedCamera = false;

    private static String originOf(Uri u) {
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    private boolean has(String perm) {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean stepsAllowed() {
        return stepSensor != null && (Build.VERSION.SDK_INT < 29 || has(Manifest.permission.ACTIVITY_RECOGNITION));
    }

    /** First start: one plain sentence, then the system permission dialogs (camera + step counting). */
    private void askPermissionsOnce() {
        if (Build.VERSION.SDK_INT < 23) return;
        final List<String> need = new ArrayList<>();
        if (!has(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT >= 29 && stepSensor != null && !has(Manifest.permission.ACTIVITY_RECOGNITION)) need.add(Manifest.permission.ACTIVITY_RECOGNITION);
        if (need.isEmpty()) return;
        askedCamera = need.contains(Manifest.permission.CAMERA);
        new AlertDialog.Builder(this)
                .setMessage(R.string.msg_permissions)
                .setCancelable(false)
                .setPositiveButton(R.string.btn_continue, (d, w) -> requestPermissions(need.toArray(new String[0]), REQ_ALL))
                .show();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == REQ_CAMERA && pendingWebRequest != null) {
            PermissionRequest r = pendingWebRequest;
            pendingWebRequest = null;
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else r.deny();
        }
        registerSteps(); // the step permission may have just been given
    }

    // ---- step detector -> JS
    private void registerSteps() {
        if (stepsRegistered || !stepsAllowed()) return;
        stepsRegistered = sensors.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_FASTEST);
    }

    private void unregisterSteps() {
        if (stepsRegistered) sensors.unregisterListener(this);
        stepsRegistered = false;
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        final long ts = System.currentTimeMillis();
        web.post(() -> web.evaluateJavascript("window.__sanmaStep&&window.__sanmaStep(" + ts + ")", null));
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) { }

    /** Exposed to the page as window.SanMaApp. Only our own pages are ever loaded (see shouldOverrideUrlLoading). */
    private class Bridge {
        @JavascriptInterface
        public boolean isApp() { return true; }

        @JavascriptInterface
        public boolean stepsAvailable() { return stepsAllowed(); }
    }

    // ---- lifecycle: the WebView pauses with the app, so the camera stops in the background
    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        registerSteps();
        immersive();
    }

    @Override
    protected void onPause() {
        unregisterSteps();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        web.removeJavascriptInterface("SanMaApp");
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }

    @SuppressWarnings("deprecation")
    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // Back = leave the app (default). The game may take it over later.
}
