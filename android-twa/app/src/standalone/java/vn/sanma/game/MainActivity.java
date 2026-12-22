package vn.sanma.game;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Gravity;
import android.widget.TextView;

import androidx.browser.customtabs.CustomTabsCallback;
import androidx.core.content.ContextCompat;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

/**
 * Entry point of the standalone app: starts the local server service, waits until it is
 * listening, then lets androidbrowserhelper open http://127.0.0.1:PORT/game/ in Chrome.
 * Extends LauncherActivity to keep its splash, display mode and "close when Chrome returns" logic.
 */
public class MainActivity extends LauncherActivity {
    private static final int REQ_NOTIFICATIONS = 1;
    private static final long SERVER_WAIT_MS = 6000;
    // Chrome channels that support WebXR and Custom Tabs / TWA.
    private static final String[] CHROME_PACKAGES = {
            "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary"
    };
    // Same key LauncherActivity uses in onSaveInstanceState (its constant is private).
    private static final String BROWSER_WAS_LAUNCHED_KEY = "android.support.customtabs.trusted.BROWSER_WAS_LAUNCHED_KEY";
    private static final String STARTED_KEY = "sanma.started";

    private volatile boolean destroyed;
    private boolean started;       // service start was requested by this (or the previous) instance
    private boolean launched;      // launchTwa() really ran
    private boolean resumed;
    private boolean pendingLaunch; // server is up but we are not on screen yet
    private String chromePackage;

    // The server is not up yet, so LauncherActivity must not launch on its own.
    @Override
    protected boolean shouldLaunchImmediately() {
        return false;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean restoredStarted = savedInstanceState != null && savedInstanceState.getBoolean(STARTED_KEY);
        if (isFinishing()) {
            // Recreated while Chrome is on top: the library closes us here and onRestart never runs.
            if (savedInstanceState != null && savedInstanceState.getBoolean(BROWSER_WAS_LAUNCHED_KEY)) {
                stopServer();
            }
            return;
        }

        chromePackage = findChrome();
        if (chromePackage == null) {
            showMessage(R.string.msg_no_chrome);
            return;
        }
        if (restoredStarted && GameServerService.getPort() > 0) {
            // Recreated while waiting: the service is still up, only wait and launch again.
            started = true;
            waitForServerAndLaunch();
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && shouldAskNotifications()) {
            // Ask first so the notification can show; the game works either way.
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
            return;
        }
        startGame();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS && !isFinishing() && chromePackage != null) startGame(); // granted or not
    }

    private boolean shouldAskNotifications() {
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        SharedPreferences p = getSharedPreferences("sanma", MODE_PRIVATE);
        if (p.getBoolean("asked_notifications", false)) return false;
        p.edit().putBoolean("asked_notifications", true).apply();
        return true;
    }

    private void startGame() {
        if (started) return; // onCreate and the permission result can both get here after a recreate
        started = true;
        GameServerService.reset(); // forget a stale port/failure from an earlier run
        ContextCompat.startForegroundService(this, new Intent(this, GameServerService.class));
        waitForServerAndLaunch();
    }

    private void waitForServerAndLaunch() {
        final long deadline = SystemClock.elapsedRealtime() + SERVER_WAIT_MS;
        new Thread(() -> {
            while (!destroyed && SystemClock.elapsedRealtime() < deadline) {
                if (GameServerService.getPort() > 0) {
                    runOnUiThread(this::launchWhenVisible);
                    return;
                }
                if (GameServerService.hasFailed()) break;
                try {
                    Thread.sleep(40);
                } catch (InterruptedException e) {
                    return;
                }
            }
            if (!destroyed) {
                runOnUiThread(() -> {
                    stopServer();
                    showMessage(R.string.msg_server_fail);
                });
            }
        }, "sanma-wait-server").start();
    }

    // Android 10+ silently blocks activity starts from a stopped app, yet the library would
    // mark the browser as launched; so only launch while resumed, otherwise wait for onResume.
    private void launchWhenVisible() {
        if (isFinishing() || destroyed) return;
        if (resumed) {
            launchTwa();
        } else {
            pendingLaunch = true;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (pendingLaunch) {
            pendingLaunch = false;
            launchWhenVisible();
        }
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    protected void launchTwa() {
        if (isFinishing()) return;
        launched = true;
        super.launchTwa();
    }

    // Always Chrome, never the user's default browser: WebXR AR is only dependable there.
    @Override
    protected TwaLauncher createTwaLauncher() {
        return new TwaLauncher(this, chromePackage);
    }

    @Override
    protected Uri getLaunchingUrl() {
        // 127.0.0.1 instead of localhost: no IPv6 (::1) attempt; still a secure context for WebXR.
        return Uri.parse("http://127.0.0.1:" + GameServerService.getPort() + "/game/");
    }

    // Default callback (QualityEnforcer) can crash the app on page errors; the game is local, skip it.
    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        return null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putBoolean(STARTED_KEY, started);
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        // Back from Chrome: LauncherActivity finishes itself; the user is done, so stop the server.
        if (isFinishing()) stopServer();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        // Back pressed before Chrome was opened: nobody else will stop the service.
        if (isFinishing() && !launched) stopServer();
        super.onDestroy();
    }

    private void stopServer() {
        stopService(new Intent(this, GameServerService.class));
    }

    /** First installed and enabled Chrome channel, or null. A disabled Chrome counts as missing. */
    private String findChrome() {
        PackageManager pm = getPackageManager();
        for (String pkg : CHROME_PACKAGES) {
            try {
                if (pm.getApplicationInfo(pkg, 0).enabled) return pkg;
            } catch (PackageManager.NameNotFoundException ignored) {
                // try next
            }
        }
        return null;
    }

    private void showMessage(int stringRes) {
        TextView tv = new TextView(this);
        tv.setText(stringRes);
        tv.setTextColor(0xFFFFFFFF);
        tv.setTextSize(18);
        tv.setGravity(Gravity.CENTER);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        tv.setPadding(pad, pad, pad, pad);
        setContentView(tv);
    }
}
