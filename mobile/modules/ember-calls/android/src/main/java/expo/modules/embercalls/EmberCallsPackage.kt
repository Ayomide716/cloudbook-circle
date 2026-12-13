package expo.modules.embercalls

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

class EmberCallsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(CallActivityListener())

  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application?) {
        // Screen sharing: react-native-webrtc runs Android's required "sharing your screen"
        // service itself once this is on. Set by name, so Ember builds without it too.
        runCatching {
          val options = Class.forName("com.oney.WebRTCModule.WebRTCModuleOptions")
          val instance = options.getMethod("getInstance").invoke(null)
          options.getField("enableMediaProjectionService").setBoolean(instance, true)
        }
      }
    })
}

/** Ember opened from a call's notification: says what was tapped, and shows over the lock screen. */
class CallActivityListener : ReactActivityLifecycleListener {
  private var watchingPip = false

  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    if (activity == null) return
    EmberCallsModule.activity = WeakReference(activity)
    handle(activity, activity.intent)
    if (!watchingPip) {
      (activity as? ComponentActivity)?.addOnPictureInPictureModeChangedListener { info ->
        EmberCallsModule.pictureInPicture(info.isInPictureInPictureMode)
      }
      watchingPip = true
    }
  }

  override fun onResume(activity: Activity?) {
    if (activity != null) EmberCallsModule.activity = WeakReference(activity)
    EmberCallsModule.foreground = true
  }

  override fun onPause(activity: Activity?) {
    // In the floating window Ember is paused too, and a call should still ring as a notification.
    EmberCallsModule.foreground = false
  }

  override fun onDestroy(activity: Activity?) {
    EmberCallsModule.foreground = false
  }

  override fun onNewIntent(intent: Intent?): Boolean {
    val a = EmberCallsModule.activity?.get()
    if (a != null && intent != null) handle(a, intent)
    return false
  }

  /** Before Android 12, the floating window has to be asked for as you leave. */
  override fun onUserLeaveHint(activity: Activity?) {
    if (activity == null || !EmberCallsModule.pipEnabled) return
    if (Build.VERSION.SDK_INT in Build.VERSION_CODES.O until Build.VERSION_CODES.S) {
      EmberCallsModule.pipParams()?.let { runCatching { activity.enterPictureInPictureMode(it) } }
    }
  }

  private fun handle(activity: Activity, intent: Intent) {
    val action = intent.getStringExtra(CallNotifications.EXTRA_ACTION) ?: return
    val payload = intent.getStringExtra(CallNotifications.EXTRA_PAYLOAD) ?: ""
    intent.removeExtra(CallNotifications.EXTRA_ACTION)
    intent.removeExtra(CallNotifications.EXTRA_PAYLOAD)
    if (action == "answer" || action == "open") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.setShowWhenLocked(true)
        activity.setTurnScreenOn(true)
      }
    }
    EmberCallsModule.deliver(action, payload)
  }
}
