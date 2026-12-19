package expo.modules.embermedia

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * While you share your live location, this keeps Ember allowed to read where you are with the
 * app in the background or the screen locked, and shows "Sharing live location" with Stop.
 * The app itself reads the place and saves it; this only keeps it running, and stops at the end.
 */
class LiveLocationService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      EmberMediaModule.emitLiveStop()
      stopSelf()
      return START_NOT_STICKY
    }
    val text = intent?.getStringExtra("text") ?: "Sharing your live location"
    val until = intent?.getLongExtra("until", 0L) ?: 0L
    try {
      val n = notification(this, text, until)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceCompat.startForeground(this, ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
      } else {
        startForeground(ID, n)
      }
    } catch (_: Exception) {
      stopSelf()
    }
    return START_NOT_STICKY
  }

  companion object {
    const val ID = 7302
    private const val CHANNEL = "ember_live_location"
    const val ACTION_STOP = "ember.live.stop"

    private fun notification(ctx: Context, text: String, until: Long): android.app.Notification {
      val nm = ctx.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm?.getNotificationChannel(CHANNEL) == null) {
        nm?.createNotificationChannel(NotificationChannel(CHANNEL, "Live location", NotificationManager.IMPORTANCE_LOW))
      }
      val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      val pi = open?.let { PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      val stop = PendingIntent.getService(
        ctx,
        1,
        Intent(ctx, LiveLocationService::class.java).setAction(ACTION_STOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
      val b = NotificationCompat.Builder(ctx, CHANNEL)
        .setSmallIcon(ctx.applicationInfo.icon)
        .setContentTitle("Sharing live location")
        .setContentText(text)
        .setOngoing(true)
        .setSilent(true)
        .setContentIntent(pi)
        .addAction(0, "Stop sharing", stop)
      if (until > 0) b.setWhen(until).setUsesChronometer(true).setChronometerCountDown(true).setShowWhen(true)
      return b.build()
    }

    fun start(ctx: Context, text: String, until: Long) {
      val intent = Intent(ctx, LiveLocationService::class.java).putExtra("text", text).putExtra("until", until)
      try {
        ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
      }
    }

    fun stop(ctx: Context) {
      ctx.stopService(Intent(ctx, LiveLocationService::class.java))
    }
  }
}
