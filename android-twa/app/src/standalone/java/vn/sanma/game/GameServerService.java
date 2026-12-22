package vn.sanma.game;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

import vn.sanma.game.server.MiniHttpServer;

/**
 * Foreground service that keeps the local game server alive while Chrome shows the game.
 * Why foreground: a plain background service gets killed soon after the app leaves the screen.
 */
public class GameServerService extends Service {
    static final String ACTION_STOP = "vn.sanma.game.STOP";
    private static final String CHANNEL_ID = "sanma_server";
    private static final int NOTIFICATION_ID = 1;

    // Same process as MainActivity, so plain statics are enough to hand the port over.
    // All writes happen under LOCK so a late "bound" from an old start cannot overwrite a newer state.
    private static final Object LOCK = new Object();
    private static volatile int port = 0;
    private static volatile boolean failed = false;

    /** Port the server listens on, or 0 while it is not up. */
    static int getPort() {
        return port;
    }

    /** True if the server could not bind to any port. */
    static boolean hasFailed() {
        return failed;
    }

    /** Called before starting the service: forget a stale port/failure from an earlier run. */
    static void reset() {
        synchronized (LOCK) {
            port = 0;
            failed = false;
        }
    }

    private MiniHttpServer server;
    private int boundPort;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        // Must be called within a few seconds of startForegroundService().
        startInForeground();
        final MiniHttpServer s;
        synchronized (LOCK) {
            if (server != null) {
                port = boundPort; // service already running: publish its port again (0 if still binding)
                return START_NOT_STICKY;
            }
            failed = false;
            s = new MiniHttpServer(new AssetFileSource(getAssets()));
            server = s;
        }
        // Bind off the main thread; the activity polls getPort().
        new Thread(() -> {
            try {
                int p = s.start();
                synchronized (LOCK) {
                    if (server == s) {
                        boundPort = p;
                        port = p;
                        return;
                    }
                }
                s.stop(); // service was destroyed while binding
            } catch (Exception e) {
                synchronized (LOCK) {
                    if (server == s) failed = true;
                }
            }
        }, "sanma-server-start").start();
        return START_NOT_STICKY;
    }

    private void startInForeground() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID,
                    getString(R.string.notif_channel), NotificationManager.IMPORTANCE_LOW);
            nm.createNotificationChannel(ch);
        }
        int immutable = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;

        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, immutable | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent stop = new Intent(this, GameServerService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 1, stop, immutable | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification n = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ghost)
                .setContentTitle(getString(R.string.notif_title))
                .setContentText(getString(R.string.notif_text))
                .setContentIntent(openPi)
                .addAction(0, getString(R.string.notif_stop), stopPi)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, n);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // User swiped the app away from recents: shut the server down too.
        stopSelf();
    }

    @Override
    public void onDestroy() {
        MiniHttpServer s;
        synchronized (LOCK) {
            port = 0;
            boundPort = 0;
            s = server;
            server = null;
        }
        if (s != null) s.stop();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
