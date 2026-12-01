package art.alfikr.attendance;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Foreground service that shares the employee's location WHILE THEY ARE ON SHIFT.
 *
 * Transparency by design:
 *  - It runs only after the employee agreed (consent screen) and only while a shift is open.
 *  - Android shows a permanent notification the whole time it runs — the employee always knows.
 *  - The server (emp_location_ping) is the authority: if the shift is closed it replies shift:false
 *    and this service stops. Off-shift nothing is ever sent.
 */
public class LocationService extends Service implements LocationListener {

    private static final String TAG = "AlfikrLocation";
    private LocationManager lm;
    private HandlerThread thread;
    private Handler handler;
    private volatile Location last;
    private long intervalMs = Config.DEFAULT_INTERVAL_MS;
    private volatile boolean running = false;

    @Override
    public void onCreate() {
        super.onCreate();
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        thread = new HandlerThread("alfikr-loc");
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundSafe();
        if (!running) {
            running = true;
            requestUpdates();
            handler.post(tick);
        }
        return START_NOT_STICKY;
    }

    private void startForegroundSafe() {
        createChannel();
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
                ? new Notification.Builder(this, Config.CHANNEL_ID)
                : new Notification.Builder(this);
        Notification n = b
                .setContentTitle(getString(R.string.loc_notif_title))
                .setContentText(getString(R.string.loc_notif_text))
                .setSmallIcon(R.drawable.ic_stat_location)
                .setContentIntent(pi)
                .setOngoing(true)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(Config.NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(Config.NOTIF_ID, n);
            }
        } catch (RuntimeException e) {
            // Android refuses a location service that wasn't started from the open app — just stop.
            Log.w(TAG, "startForeground refused: " + e);
            stopSelf();
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel(Config.CHANNEL_ID,
                    getString(R.string.loc_channel), NotificationManager.IMPORTANCE_LOW);
            ch.setDescription(getString(R.string.loc_channel_desc));
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
    }

    private void requestUpdates() {
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 20_000L, 10f, this, thread.getLooper());
            }
        } catch (Exception e) { Log.w(TAG, "gps updates: " + e); }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 20_000L, 10f, this, thread.getLooper());
            }
        } catch (Exception e) { Log.w(TAG, "network updates: " + e); }
        try {
            Location g = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location nw = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            last = better(g, nw);
        } catch (Exception ignored) {}
    }

    private static Location better(Location a, Location b) {
        if (a == null) return b;
        if (b == null) return a;
        if (a.getTime() != b.getTime()) return a.getTime() > b.getTime() ? a : b;
        return a.getAccuracy() <= b.getAccuracy() ? a : b;
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!running) return;
            String token = getSharedPreferences(Config.PREFS, MODE_PRIVATE).getString(Config.KEY_TOKEN, null);
            if (token == null || token.isEmpty()) { stopAll(); return; }
            boolean keepGoing = true;
            if (last != null) keepGoing = postPing(token, last);
            if (!keepGoing) { stopAll(); return; }
            handler.postDelayed(this, intervalMs);
        }
    };

    /** @return true to keep sharing, false if the shift is closed / session invalid (stop). */
    private boolean postPing(String token, Location loc) {
        HttpURLConnection c = null;
        try {
            JSONObject body = new JSONObject();
            body.put("action", "emp_location_ping");
            body.put("p_token", token);
            body.put("p_lat", loc.getLatitude());
            body.put("p_lng", loc.getLongitude());
            if (loc.hasAccuracy()) body.put("p_accuracy", Math.round(loc.getAccuracy()));
            if (loc.hasSpeed()) body.put("p_speed", loc.getSpeed());
            int bat = batteryPct();
            if (bat >= 0) body.put("p_battery", bat);

            c = (HttpURLConnection) new URL(Config.API_URL).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", Config.ANON_KEY);
            c.setRequestProperty("Authorization", "Bearer " + Config.ANON_KEY);
            byte[] out = body.toString().getBytes("UTF-8");
            OutputStream os = c.getOutputStream();
            os.write(out);
            os.close();

            int code = c.getResponseCode();
            if (code == 401) return false; // session gone → stop
            if (code >= 200 && code < 300) {
                String resp = readAll(c);
                JSONObject j = new JSONObject(resp);
                if (j.has("shift") && !j.optBoolean("shift", true)) return false; // checked out → stop
                long s = j.optLong("interval_s", 0L);
                if (s >= 15 && s <= 1800) intervalMs = s * 1000L;
            }
            return true; // network hiccups: keep trying
        } catch (Exception e) {
            Log.w(TAG, "ping failed: " + e);
            return true;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String readAll(HttpURLConnection c) {
        try {
            java.io.InputStream is = c.getInputStream();
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[1024]; int n;
            while ((n = is.read(buf)) != -1) bo.write(buf, 0, n);
            is.close();
            return bo.toString("UTF-8");
        } catch (Exception e) { return "{}"; }
    }

    private int batteryPct() {
        try {
            IntentFilter f = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
            Intent b = registerReceiver(null, f);
            if (b == null) return -1;
            int level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            if (level < 0 || scale <= 0) return -1;
            return Math.round(level * 100f / scale);
        } catch (Exception e) { return -1; }
    }

    private void stopAll() {
        running = false;
        try { lm.removeUpdates(this); } catch (Exception ignored) {}
        if (Build.VERSION.SDK_INT >= 24) stopForeground(Service.STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
        stopSelf();
    }

    @Override public void onLocationChanged(Location location) { last = better(last, location); }
    @Override public void onProviderDisabled(String provider) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}

    @Override
    public void onDestroy() {
        running = false;
        try { lm.removeUpdates(this); } catch (Exception ignored) {}
        if (thread != null) thread.quitSafely();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    // Helpers to start/stop from MainActivity.
    static void start(Context ctx) {
        Intent i = new Intent(ctx, LocationService.class);
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
        else ctx.startService(i);
    }
    static void stop(Context ctx) {
        ctx.stopService(new Intent(ctx, LocationService.class));
    }
}
