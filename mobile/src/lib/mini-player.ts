/**
 * The small floating player inside Ember, like YouTube's: tap the mini player button on a full
 * screen video and it keeps playing in a corner. Closing a full screen video (the arrow, a swipe
 * down, or Back) just closes it. Drag the small player to any corner, tap it to open it full
 * screen again, swipe it off the side to close it. One video plays at a time: another video
 * starting closes it, and feed videos wait instead of playing on their own while it's up.
 */
import type { VideoPlayer } from "expo-video";
import { useEffect, useSyncExternalStore } from "react";
import { stopAnySound } from "./now-playing";

export type Mini = { postId: string; uri: string; time: number; ratio: number; muted: boolean };

let mini: Mini | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** What the full screen player is showing now, kept up to date while it plays. */
let watching: (Mini & { playing: boolean }) | null = null;
export function noteWatching(w: (Mini & { playing: boolean }) | null) {
  watching = w;
}

/** The mini player button: what's on the full screen player carries on in the corner. */
export function minimizeWatching() {
  if (watching?.uri) {
    const { playing: _p, ...rest } = watching;
    mini = rest;
    emit();
  }
  watching = null;
}

export function closeMini() {
  if (!mini) return;
  mini = null;
  emit();
}

/** Another video started playing with sound: the small player and any voice note stop, so only one plays at a time. */
export function useClosesMini(player: VideoPlayer | null | undefined) {
  useEffect(() => {
    if (!player) return;
    const sub = player.addListener("playingChange", ({ isPlaying }) => {
      // A muted video in the feed playing on its own doesn't count: only one with sound.
      if (isPlaying && !player.muted) {
        closeMini();
        stopAnySound();
      }
    });
    return () => sub.remove();
  }, [player]);
}

export function useMini() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mini
  );
}
