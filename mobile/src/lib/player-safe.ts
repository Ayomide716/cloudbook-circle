import type { VideoPlayer } from "expo-video";

type Settable = "playbackRate" | "muted" | "loop" | "volume";

/**
 * Sets a video player's speed, sound or looping without crashing. Once a player has been let go
 * (the reel scrolled away, the screen closed) the phone makes these read-only, and a late tap
 * setting one would throw (Sentry: "Cannot assign to property 'playbackRate'").
 */
export function setPlayer<K extends Settable>(player: VideoPlayer | null | undefined, key: K, value: VideoPlayer[K]) {
  if (!player) return;
  try {
    (player as unknown as Record<string, unknown>)[key] = value;
  } catch {
    // The player is gone; nothing to change.
  }
}
