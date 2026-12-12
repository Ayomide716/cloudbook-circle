package expo.modules.embermedia

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.StaticOverlaySettings
import androidx.media3.effect.TextureOverlay
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import com.google.common.collect.ImmutableList
import expo.modules.kotlin.Promise
import java.io.File

/**
 * Saved reels carry Ember's mark, as TikTok's do: "ember." and the poster's name in a soft
 * pill in the top-left corner, drawn into the video by the phone's own encoder.
 */
@OptIn(UnstableApi::class)
object Branding {
  fun brand(context: Context, input: String, name: String, promise: Promise) {
    val uri = Uri.parse(input)
    var width = 720
    var height = 1280
    val r = MediaMetadataRetriever()
    try {
      if (uri.scheme == "file") r.setDataSource(uri.path) else r.setDataSource(context, uri)
      val w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
      val h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
      val rot = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      if (w > 0 && h > 0) {
        width = if (rot == 90 || rot == 270) h else w
        height = if (rot == 90 || rot == 270) w else h
      }
    } catch (_: Exception) {
    } finally {
      try {
        r.release()
      } catch (_: Exception) {
      }
    }

    val badge = badge(minOf(width, height), name)
    val settings = StaticOverlaySettings.Builder()
      // Overlay's own top-left corner, a little in from the frame's top-left.
      .setOverlayFrameAnchor(-1f, 1f)
      .setBackgroundFrameAnchor(-0.93f, 0.95f)
      .build()
    val overlay: TextureOverlay = BitmapOverlay.createStaticBitmapOverlay(badge, settings)
    val effect = OverlayEffect(ImmutableList.of(overlay))
    val out = File(context.cacheDir, "ember-reel-${System.currentTimeMillis()}.mp4")
    val item = EditedMediaItem.Builder(MediaItem.fromUri(uri))
      .setEffects(Effects(listOf(), listOf(effect)))
      .build()
    val transformer = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          promise.resolve(Uri.fromFile(out).toString())
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          out.delete()
          promise.reject(TrimException("Couldn't add Ember's mark: ${exportException.message ?: "unknown problem"}"))
        }
      })
      .build()
    transformer.start(item, out.absolutePath)
  }

  /** The mark itself, sized to the video: about a third of its short side wide. */
  private fun badge(shortSide: Int, name: String): Bitmap {
    val unit = shortSide / 360f
    val brandPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.WHITE
      textSize = 22f * unit
      typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD)
      setShadowLayer(3f * unit, 0f, 1f * unit, Color.argb(140, 0, 0, 0))
    }
    val namePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.argb(235, 255, 255, 255)
      textSize = 12f * unit
      typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
      setShadowLayer(3f * unit, 0f, 1f * unit, Color.argb(140, 0, 0, 0))
    }
    val label = if (name.isBlank()) "" else "@" + name.trim().take(28)
    val pad = 8f * unit
    val w = maxOf(brandPaint.measureText("ember."), namePaint.measureText(label)) + pad * 2
    val h = brandPaint.textSize + (if (label.isEmpty()) 0f else namePaint.textSize + 2f * unit) + pad * 2
    val bmp = Bitmap.createBitmap(w.toInt().coerceAtLeast(1), h.toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val bg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(70, 0, 0, 0) }
    c.drawRoundRect(RectF(0f, 0f, w, h), 10f * unit, 10f * unit, bg)
    var y = pad + brandPaint.textSize * 0.85f
    c.drawText("ember.", pad, y, brandPaint)
    if (label.isNotEmpty()) {
      y += namePaint.textSize + 2f * unit
      c.drawText(label, pad, y, namePaint)
    }
    return bmp
  }
}
