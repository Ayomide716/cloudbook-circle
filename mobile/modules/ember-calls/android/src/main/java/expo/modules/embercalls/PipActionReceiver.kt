package expo.modules.embercalls

import android.app.PendingIntent
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi

/** The buttons in Ember's floating window (play/pause a video; mute or hang up a call). */
class PipActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.getStringExtra(EXTRA) ?: return
    if (action == "hangup") EmberCallsModule.deliver("hangup", "")
    EmberCallsModule.pipAction(action)
  }

  companion object {
    private const val EXTRA = "pip_action"
    private val labels = mapOf(
      "play" to "Play",
      "pause" to "Pause",
      "hangup" to "Hang up",
      "mute" to "Mute",
      "unmute" to "Unmute",
    )

    private fun icon(action: String): Int = when (action) {
      "play" -> android.R.drawable.ic_media_play
      "pause" -> android.R.drawable.ic_media_pause
      "hangup" -> android.R.drawable.ic_menu_close_clear_cancel
      "mute" -> android.R.drawable.ic_lock_silent_mode
      else -> android.R.drawable.ic_lock_silent_mode_off
    }

    fun actions(ctx: Context, list: List<String>): List<RemoteAction> {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return emptyList()
      return list.filter { labels.containsKey(it) }.mapIndexed { i, a -> remote(ctx, a, i) }
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun remote(ctx: Context, action: String, i: Int): RemoteAction {
      val intent = Intent(ctx, PipActionReceiver::class.java).putExtra(EXTRA, action).setPackage(ctx.packageName)
      val pending = PendingIntent.getBroadcast(ctx, 9100 + i, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val label = labels[action] ?: action
      return RemoteAction(Icon.createWithResource(ctx, icon(action)), label, label, pending)
    }
  }
}
