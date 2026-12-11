package expo.modules.embermedia

import android.content.Context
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
  override fun definition() = ModuleDefinition {
    Name("EmberMedia")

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
