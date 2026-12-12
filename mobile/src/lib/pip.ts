/**
 * Whether Ember is showing as a small floating window (picture-in-picture) right now. The tab
 * bar hides then, and Reels shows only the reel that's playing.
 */
import type { VideoPlayer } from "expo-video";
import { useSyncExternalStore } from "react";
import { nativeCalls } from "../../modules/ember-calls";

let pip = false;
const listeners = new Set<() => void>();
let sub: { remove: () => void } | null = null;

function start() {
  if (sub) return;
  sub = nativeCalls.onPip((on: boolean) => {
    if (on === pip) return;
    pip = on;
    listeners.forEach((l) => l());
  });
}

export function usePipMode() {
  return useSyncExternalStore(
    (l) => {
      start();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pip
  );
}

/**
 * The reel that's playing now, so the floating window can show just its video, in its own shape.
 * Reels keep their own player; the floating window borrows it, and the reel takes it back after.
 */
type Playing = { player: VideoPlayer; ratio: number | null };
let playing: Playing | null = null;
const playingListeners = new Set<() => void>();

export function setPlayingReel(p: Playing | null) {
  if (p === playing || (p && playing && p.player === playing.player && p.ratio === playing.ratio)) return;
  playing = p;
  playingListeners.forEach((l) => l());
}
export function clearPlayingReel(player: VideoPlayer) {
  if (playing?.player === player) setPlayingReel(null);
}
export function usePlayingReel() {
  return useSyncExternalStore(
    (l) => {
      playingListeners.add(l);
      return () => playingListeners.delete(l);
    },
    () => playing
  );
}

/** A shape Android accepts for the floating window: between 9:16 and 16:9. */
export function pipShape(ratio: number | null | undefined): [number, number] {
  const r = Math.min(16 / 9, Math.max(9 / 16, ratio || 9 / 16));
  return [Math.round(r * 1000), 1000];
}
