/**
 * How far along a chat upload is, by the local file it started from, so the bubble that shows
 * that file can show it: "Preparing" while a video is shrunk, then the share sent.
 */
import { useSyncExternalStore } from "react";

type Stage = { phase: "preparing" | "sending"; pct: number };
const stages = new Map<string, Stage>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setUploadStage(key: string, stage: Stage | null) {
  if (stage) stages.set(key, stage);
  else stages.delete(key);
  emit();
}

export function useUploadStage(key: string | null | undefined) {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (key ? (stages.get(key) ?? null) : null)
  );
}
