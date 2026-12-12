/**
 * Videos saved to the phone to watch with no connection (⋯ → Save for offline), as on the web,
 * but kept as real files: they stay until you remove them, and play from the phone at once.
 * A short list of what's saved lives in AsyncStorage; the videos are in the app's own folder.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { transferEnd, transferProgress, transferStart } from "./transfers";
import { useSyncExternalStore } from "react";

export type OfflineVideo = {
  url: string;
  title: string;
  thumb: string | null;
  kind: "reel" | "post" | "watch";
  /** Where it opens in the app when you're online again. */
  id: string;
  file: string;
  bytes: number;
  savedAt: number;
};

const KEY = "ember.offline-videos";
const DIR = `${FS.documentDirectory}offline/`;

let list: OfflineVideo[] = [];
/** Downloads in progress, by video address: 0 to 1. */
let progress: Record<string, number> = {};
const listeners = new Set<() => void>();
let snap = { list, progress };
const emit = () => {
  snap = { list, progress };
  listeners.forEach((l) => l());
};
const persist = () => AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});

AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) list = JSON.parse(raw);
    emit();
  })
  .catch(() => {});

const nameFor = (url: string) => {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) | 0;
  const ext = url.split("?")[0].match(/\.(mp4|mov|m4v|webm)$/i)?.[1] ?? "mp4";
  return `v${(h >>> 0).toString(36)}.${ext}`;
};

/** The phone's copy of a video, if it's saved; else the address it streams from. */
export function playable(url: string | null | undefined): string | null {
  if (!url) return null;
  return list.find((v) => v.url === url)?.file ?? url;
}

export async function saveOffline(v: Omit<OfflineVideo, "file" | "bytes" | "savedAt">) {
  if (list.some((x) => x.url === v.url) || progress[v.url] !== undefined) return;
  progress = { ...progress, [v.url]: 0 };
  emit();
  transferStart(`down-${v.url}`, "down");
  try {
    await FS.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
    const file = DIR + nameFor(v.url);
    const task = FS.createDownloadResumable(v.url, file, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) {
        progress = { ...progress, [v.url]: p.totalBytesWritten / p.totalBytesExpectedToWrite };
        transferProgress(`down-${v.url}`, p.totalBytesWritten / p.totalBytesExpectedToWrite);
        emit();
      }
    });
    const done = await task.downloadAsync();
    if (!done || done.status >= 400) throw new Error("The video couldn't be saved. Try again.");
    const info = await FS.getInfoAsync(done.uri);
    list = [{ ...v, file: done.uri, bytes: info.exists ? (info.size ?? 0) : 0, savedAt: Date.now() }, ...list];
    persist();
  } finally {
    transferEnd(`down-${v.url}`);
    const { [v.url]: _gone, ...rest } = progress;
    progress = rest;
    emit();
  }
}

export async function removeOffline(url: string) {
  const v = list.find((x) => x.url === url);
  list = list.filter((x) => x.url !== url);
  persist();
  emit();
  if (v) await FS.deleteAsync(v.file, { idempotent: true }).catch(() => {});
}

export async function removeAllOffline() {
  list = [];
  persist();
  emit();
  await FS.deleteAsync(DIR, { idempotent: true }).catch(() => {});
}

export function useOffline() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => snap
  );
}

export const sizeLabel = (b: number) =>
  b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`;
