package expo.modules.embermedia

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.ByteBuffer

class TrimException(message: String) : CodedException(message)

/**
 * Ember's own small media helper. trimVideo cuts a video to [start, end] without re-encoding
 * (Android's extractor and muxer copy the samples as they are), so it's quick, keeps the
 * quality and adds almost nothing to the app. The cut starts on the keyframe at or before
 * `start`, usually a fraction of a second earlier.
 */
@OptIn(UnstableApi::class)
class EmberMediaModule : Module() {
  companion object {
    @Volatile private var instance: EmberMediaModule? = null
    fun emitLiveStop() {
      instance?.sendEvent("onLiveStop", mapOf<String, Any>())
    }
  }

  override fun definition() = ModuleDefinition {
    Name("EmberMedia")
    Events("onShare", "onLiveStop")

    OnCreate { instance = this@EmberMediaModule }
    OnDestroy { if (instance === this@EmberMediaModule) instance = null }

    // Something shared into Ember while it was already open.
    OnNewIntent { intent ->
      val ctx = appContext.reactContext ?: return@OnNewIntent
      val shared = SharedIntent.read(ctx, intent) ?: return@OnNewIntent
      sendEvent("onShare", shared)
    }

    // Something shared into Ember that opened it.
    AsyncFunction("takeShared") {
      val ctx = appContext.reactContext ?: return@AsyncFunction null
      SharedIntent.read(ctx, appContext.currentActivity?.intent)
    }

    // Android's share sheet with one of Ember's files (a Wrapped card, a saved reel).
    AsyncFunction("shareFile") { contentUri: String, mime: String, text: String? ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val uri = Uri.parse(contentUri)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = mime
        putExtra(Intent.EXTRA_STREAM, uri)
        if (!text.isNullOrBlank()) putExtra(Intent.EXTRA_TEXT, text)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
      true
    }

    /**
     * After a successful sign-in: tells Android the form is done, so a password manager (Samsung
     * Pass, Google) offers to save the login. Ember is one screen, so Android never sees it end.
     */
    Function("commitAutofill") {
      val activity = appContext.currentActivity
      if (activity != null && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        activity.runOnUiThread {
          runCatching { activity.getSystemService(android.view.autofill.AutofillManager::class.java)?.commit() }
        }
      }
      true
    }

    /** Sends a file straight to one app (WhatsApp, for its Status). False when it isn't installed. */
    AsyncFunction("shareFileTo") { contentUri: String, mime: String, text: String?, pkg: String ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val uri = Uri.parse(contentUri)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = mime
        setPackage(pkg)
        putExtra(Intent.EXTRA_STREAM, uri)
        if (!text.isNullOrBlank()) putExtra(Intent.EXTRA_TEXT, text)
        clipData = ClipData.newRawUri("", uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      runCatching { activity.startActivity(send) }.isSuccess
    }

    AsyncFunction("brandVideo") { uri: String, name: String, promise: Promise ->
      val context = appContext.reactContext ?: return@AsyncFunction promise.reject(TrimException("Ember isn't ready yet"))
      Branding.brand(context, uri, name, promise)
    }.runOnQueue(Queues.MAIN)

    Function("startTransfer") { title: String, text: String, pct: Int ->
      appContext.reactContext?.let { TransferService.start(it, title, text, pct) }
      Unit
    }
    Function("updateTransfer") { title: String, text: String, pct: Int ->
      appContext.reactContext?.let { TransferService.update(it, title, text, pct) }
      Unit
    }
    Function("stopTransfer") {
      appContext.reactContext?.let { TransferService.stop(it) }
      Unit
    }

    Function("startLiveLocation") { text: String, until: Double ->
      appContext.reactContext?.let { LiveLocationService.start(it, text, until.toLong()) }
      Unit
    }
    Function("stopLiveLocation") {
      appContext.reactContext?.let { LiveLocationService.stop(it) }
      Unit
    }

    Function("updateWidget") { unread: Int, birthdays: String, memory: String ->
      appContext.reactContext?.let { EmberWidget.save(it, unread, birthdays, memory) }
      Unit
    }

    // Long-press Ember's icon: New post, Camera, Chats, Search.
    Function("setShortcuts") { list: List<Map<String, String>> ->
      val ctx = appContext.reactContext ?: return@Function false
      try {
        val icon = IconCompat.createWithResource(ctx, ctx.applicationInfo.icon)
        val shortcuts = list.take(4).mapIndexedNotNull { i, s ->
          val id = s["id"] ?: return@mapIndexedNotNull null
          val label = s["label"] ?: return@mapIndexedNotNull null
          val path = s["path"] ?: ""
          val intent = Intent(Intent.ACTION_VIEW, Uri.parse("ember://$path")).setPackage(ctx.packageName)
          ShortcutInfoCompat.Builder(ctx, id).setShortLabel(label).setLongLabel(label).setIcon(icon).setIntent(intent).setRank(i).build()
        }
        ShortcutManagerCompat.setDynamicShortcuts(ctx, shortcuts)
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("trimVideo") { uri: String, startMs: Double, endMs: Double ->
      val context = appContext.reactContext ?: throw TrimException("Ember isn't ready yet")
      trim(context, uri, (startMs * 1000).toLong(), (endMs * 1000).toLong())
    }

    // Re-encodes a video to H.264 with its short side at most `shortSide` px and about
    // `bitrate` bits a second (AAC sound), with the phone's hardware encoder. Resolves with the
    // new file, or the original when it's already small enough. Transformer runs on the main
    // thread's looper; the encoding itself happens in the background.
    AsyncFunction("compressVideo") { uri: String, shortSide: Int, bitrate: Int, promise: Promise ->
      val context = appContext.reactContext ?: return@AsyncFunction promise.reject(TrimException("Ember isn't ready yet"))
      compress(context, uri, shortSide, bitrate, promise)
    }.runOnQueue(Queues.MAIN)
  }

  private fun compress(context: Context, input: String, shortSide: Int, bitrate: Int, promise: Promise) {
    val uri = Uri.parse(input)
    // Already small (short side and bit rate both within the target): keep it as it is.
    val r = MediaMetadataRetriever()
    try {
      if (uri.scheme == "file") r.setDataSource(uri.path) else r.setDataSource(context, uri)
      val w = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
      val h = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
      val br = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toIntOrNull() ?: Int.MAX_VALUE
      if (w > 0 && h > 0 && minOf(w, h) <= shortSide && br <= bitrate * 3 / 2) {
        promise.resolve(input)
        return
      }
    } catch (_: Exception) {
    } finally {
      try {
        r.release()
      } catch (_: Exception) {
      }
    }

    val out = File(context.cacheDir, "ember-video-${System.currentTimeMillis()}.mp4")
    val item = EditedMediaItem.Builder(MediaItem.fromUri(uri))
      .setEffects(Effects(listOf(), listOf(Presentation.createForShortSide(shortSide))))
      .build()
    val encoders = DefaultEncoderFactory.Builder(context)
      .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(bitrate).build())
      .setEnableFallback(true)
      .build()
    val transformer = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(encoders)
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) {
          promise.resolve(Uri.fromFile(out).toString())
        }

        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
          out.delete()
          promise.reject(TrimException("Couldn't prepare that video: ${exportException.message ?: "unknown problem"}"))
        }
      })
      .build()
    transformer.start(item, out.absolutePath)
  }

  private fun setSource(context: Context, extractor: MediaExtractor, uri: Uri) {
    if (uri.scheme == "file") extractor.setDataSource(uri.path!!) else extractor.setDataSource(context, uri, null)
  }

  private fun rotationOf(context: Context, uri: Uri): Int {
    val r = MediaMetadataRetriever()
    return try {
      if (uri.scheme == "file") r.setDataSource(uri.path) else r.setDataSource(context, uri)
      r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
    } catch (e: Exception) {
      0
    } finally {
      r.release()
    }
  }

  private fun trim(context: Context, input: String, startUs: Long, endUs: Long): String {
    if (endUs <= startUs) throw TrimException("Pick a longer part of the video")
    val uri = Uri.parse(input)
    val out = File(context.cacheDir, "ember-trim-${System.currentTimeMillis()}.mp4")
    val extractor = MediaExtractor()
    var muxer: MediaMuxer? = null
    try {
      setSource(context, extractor, uri)
      val m = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxer = m
      val tracks = HashMap<Int, Int>()
      var bufferSize = 1 shl 20
      for (i in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(i)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
        if (!mime.startsWith("video/") && !mime.startsWith("audio/")) continue
        extractor.selectTrack(i)
        tracks[i] = m.addTrack(format)
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
          bufferSize = maxOf(bufferSize, format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
        }
      }
      if (tracks.isEmpty()) throw TrimException("That file has no video in it")
      m.setOrientationHint(rotationOf(context, uri))
      m.start()

      extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
      val base = maxOf(0L, extractor.sampleTime)
      val buffer = ByteBuffer.allocate(bufferSize)
      val info = MediaCodec.BufferInfo()
      while (true) {
        val size = extractor.readSampleData(buffer, 0)
        if (size < 0) break
        val time = extractor.sampleTime
        if (time > endUs) break
        val track = tracks[extractor.sampleTrackIndex]
        if (track != null && time >= base) {
          info.offset = 0
          info.size = size
          info.presentationTimeUs = time - base
          info.flags = if (extractor.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
          m.writeSampleData(track, buffer, info)
        }
        extractor.advance()
      }
      m.stop()
      return Uri.fromFile(out).toString()
    } catch (e: TrimException) {
      out.delete()
      throw e
    } catch (e: Exception) {
      out.delete()
      throw TrimException("Couldn't trim that video: ${e.message ?: "unknown problem"}")
    } finally {
      try {
        muxer?.release()
      } catch (_: Exception) {
      }
      extractor.release()
    }
  }
}
