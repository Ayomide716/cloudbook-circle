package expo.modules.embercalls

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.Person

/** The ringing notification (full screen over the lock screen) and the ongoing-call one. */
object CallNotifications {
  const val RING_CHANNEL = "ember_ringing"
  const val ONGOING_CHANNEL = "ember_ongoing_call"
  const val ONGOING_ID = 7301
  const val EXTRA_ACTION = "ember_call_action"
  const val EXTRA_PAYLOAD = "ember_call_payload"
  const val ACTION_DECLINE = "app.ember.call.DECLINE"
  const val ACTION_HANGUP = "app.ember.call.HANGUP"

  fun incomingId(callerId: String) = 7000 + (callerId.hashCode() and 0xFFF)

  private fun icon(ctx: Context): Int {
    val res = ctx.resources.getIdentifier("notification_icon", "drawable", ctx.packageName)
    return if (res != 0) res else ctx.applicationInfo.icon
  }

  private fun ensureChannels(ctx: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = ctx.getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(RING_CHANNEL) == null) {
      val ring = NotificationChannel(RING_CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Rings when someone calls you on Ember"
        setSound(
          RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 600, 800, 600, 800)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      nm.createNotificationChannel(ring)
    }
    if (nm.getNotificationChannel(ONGOING_CHANNEL) == null) {
      val ongoing = NotificationChannel(ONGOING_CHANNEL, "Ongoing calls", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shows while you're on an Ember call"
        setSound(null, null)
        enableVibration(false)
      }
      nm.createNotificationChannel(ongoing)
    }
  }

  /** Opens Ember with what was tapped (answer, or just the call screen). */
  private fun launch(ctx: Context, action: String, payload: String, code: Int): PendingIntent {
    val intent = (ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: Intent()).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      putExtra(EXTRA_ACTION, action)
      putExtra(EXTRA_PAYLOAD, payload)
    }
    return PendingIntent.getActivity(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun broadcast(ctx: Context, action: String, payload: String, extraId: Int, code: Int): PendingIntent {
    val intent = Intent(ctx, CallActionReceiver::class.java).apply {
      this.action = action
      putExtra(EXTRA_PAYLOAD, payload)
      putExtra("notification_id", extraId)
    }
    return PendingIntent.getBroadcast(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  fun showIncoming(ctx: Context, callerId: String, name: String, isVideo: Boolean, payload: String) {
    ensureChannels(ctx)
    val id = incomingId(callerId)
    val person = Person.Builder().setName(name).setImportant(true).build()
    val answer = launch(ctx, "answer", payload, id * 10 + 1)
    val open = launch(ctx, "open", payload, id * 10 + 2)
    val decline = broadcast(ctx, ACTION_DECLINE, payload, id, id * 10 + 3)
    val builder = NotificationCompat.Builder(ctx, RING_CHANNEL)
      .setSmallIcon(icon(ctx))
      .setContentTitle(name)
      .setContentText(if (isVideo) "Incoming video call" else "Incoming voice call")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setContentIntent(open)
      .setFullScreenIntent(open, true)
      .setTimeoutAfter(45_000)
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer).setIsVideo(isVideo))
    val n = builder.build()
    // Keeps ringing until it's answered, declined or the caller gives up.
    n.flags = n.flags or Notification.FLAG_INSISTENT
    ctx.getSystemService(NotificationManager::class.java).notify(id, n)
  }

  fun cancelIncoming(ctx: Context, callerId: String) {
    ctx.getSystemService(NotificationManager::class.java).cancel(incomingId(callerId))
  }

  fun ongoing(ctx: Context, name: String, isVideo: Boolean, since: Long): Notification {
    ensureChannels(ctx)
    val person = Person.Builder().setName(name).setImportant(true).build()
    val hangUp = broadcast(ctx, ACTION_HANGUP, "", ONGOING_ID, ONGOING_ID * 10 + 1)
    val open = launch(ctx, "return", "", ONGOING_ID * 10 + 2)
    return NotificationCompat.Builder(ctx, ONGOING_CHANNEL)
      .setSmallIcon(icon(ctx))
      .setContentTitle(name)
      .setContentText(if (isVideo) "Ongoing video call" else "Ongoing voice call")
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setOngoing(true)
      .setUsesChronometer(true)
      .setWhen(since)
      .setShowWhen(true)
      .setContentIntent(open)
      .setStyle(NotificationCompat.CallStyle.forOngoingCall(person, hangUp).setIsVideo(isVideo))
      .build()
  }
}
