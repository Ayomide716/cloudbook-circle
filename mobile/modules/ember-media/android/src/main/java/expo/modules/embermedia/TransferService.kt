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
 * Keeps Ember running while something uploads or downloads, so a big video carries on when
 * you leave the app or the screen locks: a quiet "Uploading… 45%" notification while it does.
 */
class TransferService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra("title") ?: "Ember"
    val text = intent?.getStringExtra("text") ?: ""
    val pct = intent?.getIntExtra("pct", -1) ?: -1
    try {
      val n = notification(this, title, text, pct)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceCompat.startForeground(this, ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(ID, n)
      }
    } catch (_: Exception) {
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int) {
    // Android's daily limit for this kind of work: stop quietly; the transfer goes on while Ember is open.
    stopSelf()
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  companion object {
    const val ID = 7301
    private const val CHANNEL = "ember_transfers"

    fun notification(ctx: Context, title: String, text: String, pct: Int): android.app.Notification {
      val nm = ctx.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm?.getNotificationChannel(CHANNEL) == null) {
        nm?.createNotificationChannel(NotificationChannel(CHANNEL, "Uploads and downloads", NotificationManager.IMPORTANCE_LOW))
      }
      val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      val pi = open?.let { PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      return NotificationCompat.Builder(ctx, CHANNEL)
        .setSmallIcon(ctx.applicationInfo.icon)
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setProgress(100, pct.coerceIn(0, 100), pct < 0)
        .setContentIntent(pi)
        .build()
    }

    fun start(ctx: Context, title: String, text: String, pct: Int) {
      val intent = Intent(ctx, TransferService::class.java).putExtra("title", title).putExtra("text", text).putExtra("pct", pct)
      try {
        ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
        // Not allowed right now (Ember in the background): the transfer goes on while it can.
      }
    }

    fun update(ctx: Context, title: String, text: String, pct: Int) {
      try {
        ctx.getSystemService(NotificationManager::class.java)?.notify(ID, notification(ctx, title, text, pct))
      } catch (_: Exception) {
      }
    }

    fun stop(ctx: Context) {
      ctx.stopService(Intent(ctx, TransferService::class.java))
    }
  }
}
