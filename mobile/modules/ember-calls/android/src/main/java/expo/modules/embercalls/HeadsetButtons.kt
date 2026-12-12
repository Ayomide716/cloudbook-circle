package expo.modules.embercalls

import android.content.Context
import android.content.Intent
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.view.KeyEvent

/**
 * Earbud and headset buttons during a call: one press answers a ringing call or ends the one
 * that's going on (Ember decides which). Works with wired headsets and Bluetooth earbuds that
 * send the usual play/pause press.
 */
object HeadsetButtons {
  private var session: MediaSession? = null

  fun enable(context: Context, on: Boolean) {
    if (!on) {
      session?.run {
        isActive = false
        release()
      }
      session = null
      return
    }
    if (session != null) return
    val s = MediaSession(context.applicationContext, "EmberCallButtons")
    s.setCallback(object : MediaSession.Callback() {
      override fun onMediaButtonEvent(intent: Intent): Boolean {
        val event = if (Build.VERSION.SDK_INT >= 33) {
          intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT, KeyEvent::class.java)
        } else {
          @Suppress("DEPRECATION")
          intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT) as? KeyEvent
        } ?: return false
        if (event.action != KeyEvent.ACTION_UP) return true
        when (event.keyCode) {
          KeyEvent.KEYCODE_HEADSETHOOK,
          KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
          KeyEvent.KEYCODE_MEDIA_PLAY,
          KeyEvent.KEYCODE_MEDIA_PAUSE,
          KeyEvent.KEYCODE_CALL,
          KeyEvent.KEYCODE_ENDCALL -> EmberCallsModule.deliver("button", "")
          else -> return false
        }
        return true
      }
    })
    s.setPlaybackState(
      PlaybackState.Builder()
        .setActions(PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE)
        .setState(PlaybackState.STATE_PLAYING, 0L, 1f)
        .build()
    )
    s.isActive = true
    session = s
  }
}
