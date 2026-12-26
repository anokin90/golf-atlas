package io.github.anokin90.golfatlas

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import io.github.anokin90.golfatlas.core.Detector
import io.github.anokin90.golfatlas.core.Putting

private val ears = LocationListener { Model.located(it) }

// The best position the watch can give, from its own GPS or the phone's
@SuppressLint("MissingPermission")
fun Context.follow(on: Boolean, every: Long = 1000) {
    val m = getSystemService(LocationManager::class.java); m.removeUpdates(ears)
    if (!on || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return
    val p = if (Build.VERSION.SDK_INT >= 31 && m.hasProvider(LocationManager.FUSED_PROVIDER)) LocationManager.FUSED_PROVIDER else LocationManager.GPS_PROVIDER
    if (m.hasProvider(p)) { m.getLastKnownLocation(p)?.let { if (System.currentTimeMillis() - it.time < 120000) Model.located(it) }; m.requestLocationUpdates(p, every, 0f, ears, Looper.getMainLooper()) }
}

// Runs during a round, so distances and swings carry on with the screen off
class PlayService : Service(), SensorEventListener {
    private val hand = HandlerThread("swings"); private val d = Detector(); private val p = Putting(); private var lock: PowerManager.WakeLock? = null

    override fun onBind(i: Intent?): IBinder? = null

    @SuppressLint("WakelockTimeout")
    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
        if (Model.round == null || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) { stopSelf(); return START_NOT_STICKY }
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("round", "Round in progress", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "round").setSmallIcon(R.drawable.flag).setContentTitle("Round in progress").setContentText(Model.round?.course).setContentIntent(open).setOngoing(true).build()
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); follow(true)
        if (lock == null) {
            lock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "golfatlas:round").apply { acquire(7 * 3600_000L) }
            hand.start(); val s = getSystemService(SensorManager::class.java); s.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let { s.registerListener(this, it, 20000, 200000, Handler(hand.looper)) }
        }
        return START_STICKY
    }

    override fun onSensorChanged(e: SensorEvent) {
        if (!Model.feel) return; d.sens = Model.sens; val t = e.timestamp / 1e9; val x = e.values[0].toDouble(); val y = e.values[1].toDouble(); val z = e.values[2].toDouble()
        fun clock(at: Double) = System.currentTimeMillis() - ((SystemClock.elapsedRealtimeNanos() / 1e9 - at) * 1000).toLong()
        d.push(t, x, y, z)?.let { Model.hit(it, clock(it.t)) }; val s = p.push(t, x, y, z); if (s != null && Model.byGreen) Model.putt(clock(s.t), s.again)
    }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}

    override fun onDestroy() { getSystemService(SensorManager::class.java).unregisterListener(this); hand.quitSafely(); follow(false); lock?.let { if (it.isHeld) it.release() }; super.onDestroy() }
}
