package expo.modules.embercalls

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Decline on the ringing notification, and Hang up on the ongoing one. */
class CallActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val payload = intent.getStringExtra(CallNotifications.EXTRA_PAYLOAD) ?: ""
    val id = intent.getIntExtra("notification_id", 0)
    when (intent.action) {
      CallNotifications.ACTION_DECLINE -> {
        if (id != 0) context.getSystemService(NotificationManager::class.java).cancel(id)
        EmberCallsModule.deliver("decline", payload)
      }
      CallNotifications.ACTION_HANGUP -> EmberCallsModule.deliver("hangup", payload)
    }
  }
}
