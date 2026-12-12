/**
 * Whether Ember is showing as a small floating window (picture-in-picture) right now. The tab
 * bar hides then, and Reels shows only the reel that's playing.
 */
import type { VideoPlayer } from "expo-video";
import { useSyncExternalStore } from "react";
import { Dimensions, Platform } from "react-native";
import { nativeCalls } from "../../modules/ember-calls";

let native = false;
let small = false;
let pip = false;
const listeners = new Set<() => void>();
let sub: { remove: () => void } | null = null;

// Android's word that Ember went into the floating window doesn't always reach the app (its
// listener can be switched off when another call listener is removed). So the window's own size
// counts too: Ember shrinks to a few hundred points across only in the floating window.
const isSmall = ({ width, height }: { width: number; height: number }) =>
  Platform.OS === "android" && Math.min(width, height) < 320 && Math.max(width, height) < 700;

function update() {
  const next = native || small;
  if (next === pip) return;
  pip = next;
  listeners.forEach((l) => l());
}

function start() {
  if (sub) return;
  small = isSmall(Dimensions.get("window"));
  const a = nativeCalls.onPip((on: boolean) => {
    native = on;
    update();
  });
  const b = Dimensions.addEventListener("change", ({ window }: { window: { width: number; height: number } }) => {
    small = isSmall(window);
    // Back to full size: the floating window is over, whatever Android said.
    if (!small) native = false;
    update();
  });
  sub = {
    remove() {
      a.remove();
      b.remove();
    },
  };
  update();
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
