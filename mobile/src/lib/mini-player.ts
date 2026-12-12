/**
 * The small floating player inside Ember, like YouTube's: close a full screen video (the arrow,
 * a swipe down, or Back) while it plays and it keeps playing in a corner. Drag it to any corner,
 * tap it to open it full screen again, swipe it off the side to close it.
 */
import { useSyncExternalStore } from "react";

export type Mini = { postId: string; uri: string; time: number; ratio: number; muted: boolean };

let mini: Mini | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** What the full screen player is showing now, kept up to date while it plays. */
let watching: (Mini & { playing: boolean }) | null = null;
export function noteWatching(w: (Mini & { playing: boolean }) | null) {
  watching = w;
}

/** Closing the full screen player: if a video was playing, it carries on in the corner. */
export function minimizeWatching() {
  if (watching?.playing && watching.uri) {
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

export function useMini() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mini
  );
}
