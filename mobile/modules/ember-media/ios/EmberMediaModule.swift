import AVFoundation
import ExpoModulesCore

/// Ember's own small media helper. trimVideo cuts a video to [start, end] without re-encoding.
public class EmberMediaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EmberMedia")

    AsyncFunction("trimVideo") { (uri: String, startMs: Double, endMs: Double, promise: Promise) in
      guard let url = URL(string: uri), endMs > startMs else {
        promise.reject("E_TRIM", "Pick a longer part of the video")
        return
      }
      let asset = AVURLAsset(url: url)
      guard let session = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough) else {
        promise.reject("E_TRIM", "Couldn't trim that video")
        return
      }
      let out = FileManager.default.temporaryDirectory
        .appendingPathComponent("ember-trim-\(Int(Date().timeIntervalSince1970 * 1000)).mp4")
      session.outputURL = out
      session.outputFileType = .mp4
      session.timeRange = CMTimeRange(
        start: CMTime(seconds: startMs / 1000, preferredTimescale: 600),
        end: CMTime(seconds: endMs / 1000, preferredTimescale: 600)
      )
      session.exportAsynchronously {
        if session.status == .completed {
          promise.resolve(out.absoluteString)
        } else {
          promise.reject("E_TRIM", session.error?.localizedDescription ?? "Couldn't trim that video")
        }
      }
    }
  }
}
