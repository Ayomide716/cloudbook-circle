/**
 * Whether Ember is showing as a small floating window (picture-in-picture) right now. The tab
 * bar hides then, and Reels shows only the reel that's playing.
 */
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
