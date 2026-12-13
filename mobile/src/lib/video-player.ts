/**
 * expo-video's player with a cap on how much video it holds in memory. Android's default lets a
 * player hold up to about 130 MB ahead, and a video straight from the phone's camera (high
 * quality, not yet shrunk) filled that and closed Ember (Sentry EMBER-MOBILE-W, ExoPlayer ran out
 * of memory). 16 MB is still well over a minute of a normal 720p video.
 */
import { useVideoPlayer as useExpoVideoPlayer, type VideoPlayer, type VideoSource } from "expo-video";

const BUFFER = { maxBufferBytes: 16 * 1024 * 1024, preferredForwardBufferDuration: 15, minBufferForPlayback: 2 };

export function useVideoPlayer(source: VideoSource, setup?: (player: VideoPlayer) => void): VideoPlayer {
  return useExpoVideoPlayer(source, (player) => {
    try {
      player.bufferOptions = BUFFER;
    } catch {
      // Older players without these options keep their own.
    }
    setup?.(player);
  });
}
