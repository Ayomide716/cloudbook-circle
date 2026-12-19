package expo.modules.embercalls

import android.app.Activity
import android.app.NotificationManager
import android.app.PictureInPictureParams
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Rational
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class EmberCallsModule : Module() {
  /** The screens are listening for call actions (set once they ask for a pending one). */
  @Volatile private var actionsReady = false

  companion object {
    @Volatile private var instance: EmberCallsModule? = null
    /** An action that came before the screens were listening (Ember opened from a call). */
    @Volatile private var pending: Map<String, String>? = null
    var activity: WeakReference<Activity>? = null
    var pipEnabled = false
    var pipAspect = Rational(9, 16)
    /** Ember is on screen (resumed). Calls ring in the app then, as a notification otherwise. */
    @Volatile var foreground = false
    /** The buttons in the floating window: "play", "pause", "hangup", "mute", "unmute". */
    var pipActions: List<String> = emptyList()

    fun deliver(action: String, payload: String) {
      val event = mapOf("action" to action, "payload" to payload)
      val module = instance
      if (module != null && module.actionsReady) module.sendEvent("onCallAction", event) else pending = event
    }

    fun pictureInPicture(active: Boolean) {
      instance?.sendEvent("onPictureInPicture", mapOf("active" to active))
    }

    fun pipAction(action: String) {
      instance?.sendEvent("onPipAction", mapOf("action" to action))
    }

    fun pipParams(): PictureInPictureParams? {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
      val b = PictureInPictureParams.Builder().setAspectRatio(pipAspect)
      val ctx = activity?.get()
      if (ctx != null) b.setActions(PipActionReceiver.actions(ctx, pipActions))
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(pipEnabled).setSeamlessResizeEnabled(true)
      return b.build()
    }
  }

  private val context get() = requireNotNull(appContext.reactContext)

  private fun onUi(block: (Activity) -> Unit) {
    val a = appContext.currentActivity ?: activity?.get() ?: return
    a.runOnUiThread { block(a) }
  }

  override fun definition() = ModuleDefinition {
    Name("EmberCalls")
    Events("onCallAction", "onPictureInPicture", "onPipAction")

    OnCreate { instance = this@EmberCallsModule }
    OnDestroy { if (instance === this@EmberCallsModule) instance = null }

    Function("takePendingAction") {
      actionsReady = true
      val p = pending
      pending = null
      p
    }

    Function("showIncomingCall") { callerId: String, name: String, isVideo: Boolean, payload: String ->
      CallNotifications.showIncoming(context, callerId, name, isVideo, payload)
    }

    Function("cancelIncomingCall") { callerId: String ->
      CallNotifications.cancelIncoming(context, callerId)
    }

    /** While a call is on screen it shows over the lock screen and wakes the display. */
    Function("setShowOverLockScreen") { on: Boolean ->
      onUi { a ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
          a.setShowWhenLocked(on)
          a.setTurnScreenOn(on)
        }
      }
    }

    /** Earbud and headset buttons answer or end calls while this is on (ringing or in a call). */
    Function("setHeadsetButtons") { on: Boolean -> HeadsetButtons.enable(context, on) }

    Function("startOngoingCall") { name: String, isVideo: Boolean -> OngoingCallService.start(context, name, isVideo) }
    Function("stopOngoingCall") { OngoingCallService.stop(context) }

    /** Leaving Ember shrinks the screen into a small floating window while this is on. */
    Function("setAutoPictureInPicture") { enabled: Boolean, width: Int, height: Int ->
      pipEnabled = enabled
      if (width > 0 && height > 0) {
        // Android only takes shapes between 1:2.39 and 2.39:1.
        val r = (width.toDouble() / height).coerceIn(0.42, 2.38)
        pipAspect = Rational((r * 1000).toInt(), 1000)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) onUi { a -> pipParams()?.let { runCatching { a.setPictureInPictureParams(it) } } }
    }

    /** The floating window's buttons, from the screen that's showing (a video, or a call). */
    Function("setPipActions") { actions: List<String> ->
      pipActions = actions.take(3)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) onUi { a -> pipParams()?.let { runCatching { a.setPictureInPictureParams(it) } } }
    }

    Function("enterPictureInPicture") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) onUi { a -> pipParams()?.let { runCatching { a.enterPictureInPictureMode(it) } } }
    }

    /** Android 14 asks people to allow full-screen call alerts; false when they're switched off. */
    Function("canRingFullScreen") {
      if (Build.VERSION.SDK_INT >= 34) context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent() else true
    }

    Function("openFullScreenSettings") {
      if (Build.VERSION.SDK_INT >= 34) {
        val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
      }
    }
  }
}
