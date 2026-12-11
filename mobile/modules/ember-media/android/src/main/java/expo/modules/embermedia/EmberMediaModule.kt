package expo.modules.embermedia

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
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
class EmberMediaModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EmberMedia")

    AsyncFunction("trimVideo") { uri: String, startMs: Double, endMs: Double ->
      val context = appContext.reactContext ?: throw TrimException("Ember isn't ready yet")
      trim(context, uri, (startMs * 1000).toLong(), (endMs * 1000).toLong())
    }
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
