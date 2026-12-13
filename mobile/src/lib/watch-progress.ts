/**
 * How far you got in each Watch video and saved video, kept on this phone, so a video picks up
 * where you stopped and Watch can show "Continue watching". A video watched to the end (or
 * nearly) is forgotten.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

export type Progress = { at: number; duration: number; updated: number };
type Store = Record<string, Progress>;

const KEY = "ember.watch-progress";
const KEEP = 60;
let store: Store = {};
const listeners = new Set<() => void>();
let writeTimer: ReturnType<typeof setTimeout> | undefined;

AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) store = { ...JSON.parse(raw), ...store };
    listeners.forEach((l) => l());
  })
  .catch(() => {});

const write = () => {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(store)).catch(() => {}), 800);
};

/** Where to start this video: where you stopped, unless that was in the first or last few seconds. */
export function resumeAt(id: string | null | undefined): number {
  const p = id ? store[id] : undefined;
  if (!p || p.at < 5 || (p.duration && p.at > p.duration - 8)) return 0;
  return p.at;
}

export function saveProgress(id: string | null | undefined, at: number, duration: number) {
  if (!id || !duration || !Number.isFinite(at)) return;
  const done = at >= duration * 0.95 || at > duration - 8;
  if (done || at < 5) {
    if (!store[id]) return;
    const { [id]: _gone, ...rest } = store;
    store = rest;
  } else {
    store = { ...store, [id]: { at, duration, updated: Date.now() } };
    // Only the most recent ones are kept.
    const ids = Object.keys(store);
    if (ids.length > KEEP) {
      const oldest = ids.sort((a, b) => store[a].updated - store[b].updated).slice(0, ids.length - KEEP);
      store = Object.fromEntries(Object.entries(store).filter(([k]) => !oldest.includes(k)));
    }
  }
  listeners.forEach((l) => l());
  write();
}

/** Everything you're part way through, most recent first. */
export function useProgress(): Store {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => store
  );
}
