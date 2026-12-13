package expo.modules.embercalls

import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject

/**
 * Firebase messages reach Ember here first. A call rings straight away from native code, so it
 * rings full screen even when Ember is closed and its JavaScript isn't running yet; everything
 * (calls included) then goes on to expo-notifications as before.
 */
class EmberMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    runCatching { handleCall(remoteMessage.data) }
    super.onMessageReceived(remoteMessage)
  }

  private fun handleCall(data: Map<String, String>) {
    val callerId = data["callerId"] ?: return
    when (data["type"]) {
      "call" -> {
        // With Ember on screen the call rings inside the app.
        if (EmberCallsModule.foreground) return
        val sent = data["sentAt"]?.toLongOrNull() ?: 0L
        if (sent > 0 && System.currentTimeMillis() - sent > RING_FRESH_MS) return
        val name = data["callerName"]?.takeIf { it.isNotBlank() } ?: "Someone"
        val payload = JSONObject(data as Map<*, *>).toString()
        CallNotifications.showIncoming(this, callerId, name, data["isVoiceOnly"] != "1", payload)
      }
      "call-cancel" -> CallNotifications.cancelIncoming(this, callerId)
    }
  }

  companion object {
    private const val RING_FRESH_MS = 45_000L
  }
}
