package expo.modules.embermedia

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import java.io.File

/**
 * What another app shared into Ember (Android's Share menu): photos, videos and files are
 * copied into Ember's own cache straight away (the other app's permission to read them is
 * short-lived), and text or links come as they are.
 */
object SharedIntent {
  fun read(context: Context, intent: Intent?): Map<String, Any?>? {
    if (intent == null) return null
    val action = intent.action
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return null
    val uris = ArrayList<Uri>()
    if (action == Intent.ACTION_SEND) {
      stream(intent)?.let { uris.add(it) }
    } else {
      streams(intent)?.let { uris.addAll(it) }
    }
    val items = uris.take(30).mapNotNull { copy(context, it, intent.type) }
    val text = intent.getStringExtra(Intent.EXTRA_TEXT)
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
    // Read once: a rotation or coming back to Ember mustn't share it again.
    intent.action = "ember.shared.done"
    if (items.isEmpty() && text.isNullOrBlank()) return null
    return mapOf("items" to items, "text" to text, "subject" to subject)
  }

  @Suppress("DEPRECATION")
  private fun stream(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri

  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri>? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)

  private fun copy(context: Context, uri: Uri, fallbackType: String?): Map<String, Any?>? {
    return try {
      val resolver = context.contentResolver
      val mime = resolver.getType(uri) ?: fallbackType ?: "application/octet-stream"
      var name: String? = null
      var size = 0L
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          name = c.getString(0)
          size = c.getLong(1)
        }
      }
      val dir = File(context.cacheDir, "shared-in").apply { mkdirs() }
      val ext = (name?.substringAfterLast('.', "") ?: "").take(8)
      val out = File(dir, "shared-${System.nanoTime()}" + if (ext.isNotEmpty()) ".$ext" else "")
      resolver.openInputStream(uri)?.use { input -> out.outputStream().use { input.copyTo(it) } } ?: return null
      mapOf("uri" to Uri.fromFile(out).toString(), "mime" to mime, "name" to (name ?: out.name), "size" to (if (size > 0) size else out.length()).toDouble())
    } catch (_: Exception) {
      null
    }
  }
}
