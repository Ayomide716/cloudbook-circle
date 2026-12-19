/** Posts you've hidden, kept on the phone (the web keeps its own list the same way). */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

const KEY = "ember.hiddenPosts";
let hidden = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) hidden = new Set(JSON.parse(raw) as string[]);
    emit();
  })
  .catch(() => {});

const save = () => AsyncStorage.setItem(KEY, JSON.stringify([...hidden].slice(-500))).catch(() => {});

export function hidePost(id: string) {
  hidden = new Set(hidden).add(id);
  emit();
  save();
}

export function unhidePost(id: string) {
  const next = new Set(hidden);
  next.delete(id);
  hidden = next;
  emit();
  save();
}

export function useHiddenPosts() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => hidden
  );
}
