/**
 * How far along a chat upload is, by the local file it started from, so the bubble that shows
 * that file can show it: "Preparing" while a video is shrunk, then the share sent.
 */
import { useSyncExternalStore } from "react";
import { transferEnd, transferProgress, transferStart } from "./transfers";

type Stage = { phase: "preparing" | "sending"; pct: number };
const stages = new Map<string, Stage>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setUploadStage(key: string, stage: Stage | null) {
  if (stage) {
    if (!stages.has(key)) transferStart(`chat-${key}`, "up");
    else transferProgress(`chat-${key}`, stage.pct > 1 ? stage.pct / 100 : stage.pct);
    stages.set(key, stage);
  } else {
    stages.delete(key);
    transferEnd(`chat-${key}`);
  }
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
