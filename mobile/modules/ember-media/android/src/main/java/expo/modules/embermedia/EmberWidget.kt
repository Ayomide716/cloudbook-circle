package expo.modules.embermedia

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews

/**
 * Ember on the home screen: unread chats, friends' birthdays today and a memory, kept up to
 * date by the app each time it opens (the widget itself never goes online). A tap opens Ember.
 */
class EmberWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    render(context, manager, ids)
  }

  companion object {
    private const val PREFS = "ember_widget"

    fun save(context: Context, unread: Int, birthdays: String, memory: String) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putInt("unread", unread)
        .putString("birthdays", birthdays)
        .putString("memory", memory)
        .apply()
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, EmberWidget::class.java))
      if (ids.isNotEmpty()) render(context, manager, ids)
    }

    private fun link(context: Context, path: String, code: Int): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("ember://$path")).setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val unread = p.getInt("unread", 0)
      val birthdays = p.getString("birthdays", "") ?: ""
      val memory = p.getString("memory", "") ?: ""
      for (id in ids) {
        val v = RemoteViews(context.packageName, R.layout.ember_widget)
        v.setTextViewText(
          R.id.ember_widget_chats,
          when (unread) {
            0 -> "No unread chats"
            1 -> "1 unread chat"
            else -> "$unread unread chats"
          }
        )
        v.setViewVisibility(R.id.ember_widget_birthdays, if (birthdays.isEmpty()) View.GONE else View.VISIBLE)
        v.setTextViewText(R.id.ember_widget_birthdays, birthdays)
        v.setViewVisibility(R.id.ember_widget_memory, if (memory.isEmpty()) View.GONE else View.VISIBLE)
        v.setTextViewText(R.id.ember_widget_memory, memory)
        v.setOnClickPendingIntent(R.id.ember_widget_root, link(context, "", 10))
        v.setOnClickPendingIntent(R.id.ember_widget_chats, link(context, "chats", 11))
        v.setOnClickPendingIntent(R.id.ember_widget_memory, link(context, "memories", 12))
        manager.updateAppWidget(id, v)
      }
    }
  }
}
