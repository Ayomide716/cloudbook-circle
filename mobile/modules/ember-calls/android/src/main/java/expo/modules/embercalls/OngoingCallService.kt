package expo.modules.embercalls

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps a call alive while Ember is in the background, with Android's "ongoing call"
 * notification (the caller's name, how long it's been, and Hang up). It also notices when a
 * normal phone call takes the line, so Ember's call can go on hold until it ends.
 */
class OngoingCallService : Service() {
  private var modeListener: Any? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val name = intent?.getStringExtra("name") ?: "Ember call"
    val isVideo = intent?.getBooleanExtra("video", false) ?: false
    val since = intent?.getLongExtra("since", System.currentTimeMillis()) ?: System.currentTimeMillis()
    val notification = CallNotifications.ongoing(this, name, isVideo, since)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
          if (isVideo) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        }
        ServiceCompat.startForeground(this, CallNotifications.ONGOING_ID, notification, type)
      } else {
        startForeground(CallNotifications.ONGOING_ID, notification)
      }
    } catch (e: Exception) {
      // Android refused (for example a permission it wasn't given): the call goes on without it.
      stopSelf()
      return START_NOT_STICKY
    }
    watchPhoneCalls()
    return START_NOT_STICKY
  }

  private fun watchPhoneCalls() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || modeListener != null) return
    val am = getSystemService(AudioManager::class.java) ?: return
    val listener = AudioManager.OnModeChangedListener { mode ->
      // A normal phone call has the line (MODE_IN_CALL); back to ours when it ends.
      EmberCallsModule.deliver(if (mode == AudioManager.MODE_IN_CALL) "hold" else "unhold", "")
    }
    am.addOnModeChangedListener(ContextCompat.getMainExecutor(this), listener)
    modeListener = listener
  }

  override fun onDestroy() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (modeListener as? AudioManager.OnModeChangedListener)?.let { getSystemService(AudioManager::class.java)?.removeOnModeChangedListener(it) }
    }
    modeListener = null
    super.onDestroy()
  }

  companion object {
    fun start(ctx: Context, name: String, isVideo: Boolean) {
      val intent = Intent(ctx, OngoingCallService::class.java)
        .putExtra("name", name)
        .putExtra("video", isVideo)
        .putExtra("since", System.currentTimeMillis())
      try {
        ContextCompat.startForegroundService(ctx, intent)
      } catch (_: Exception) {
        // Not allowed from the background on this phone: the call still works while Ember is open.
      }
    }

    fun stop(ctx: Context) {
      ctx.stopService(Intent(ctx, OngoingCallService::class.java))
    }
  }
}
