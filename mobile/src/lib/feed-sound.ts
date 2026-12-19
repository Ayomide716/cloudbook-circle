import { useSyncExternalStore } from "react";

/**
 * Whether videos in the feed play with sound. Off at first; once you turn sound on for one video,
 * the next ones play with sound too until you mute one, as on Instagram and Facebook. Forgotten
 * when Ember closes.
 */
let soundOn = false;
const listeners = new Set<() => void>();

export function setFeedSound(on: boolean) {
  if (on === soundOn) return;
  soundOn = on;
  listeners.forEach((l) => l());
}

export function useFeedSound() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => soundOn
  );
}
