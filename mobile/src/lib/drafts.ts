/**
 * Unsent words and voice notes, kept per chat like WhatsApp: leave a chat mid-message and it's
 * waiting in the box when you come back, with "Draft" on the chat in your list. A voice note
 * recorded but not sent is kept too, as a file on this phone.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FS from "expo-file-system/legacy";
import { useSyncExternalStore } from "react";

export type VoiceDraft = { uri: string; seconds: number; once: boolean };
type Draft = { text?: string; voice?: VoiceDraft; at: number };

const KEY = "ember.drafts.v1";
let drafts: Record<string, Draft> = {};
let loaded = false;
const loading = AsyncStorage.getItem(KEY)
  .then((raw) => {
    drafts = raw ? (JSON.parse(raw) as Record<string, Draft>) : {};
  })
  .catch(() => {})
  .finally(() => {
    loaded = true;
    emit();
  });

const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function save() {
  emit();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(drafts)).catch(() => {}), 400);
}

const keyOf = (me: string, chat: string) => `${me}:${chat}`;

export const draftsReady = () => loading;
export const isDraftsLoaded = () => loaded;

export function getDraft(me: string, chat: string): Draft | undefined {
  return drafts[keyOf(me, chat)];
}

function put(me: string, chat: string, change: Partial<Draft>) {
  const k = keyOf(me, chat);
  const next: Draft = { ...drafts[k], ...change, at: Date.now() };
  if (!next.text?.trim()) delete next.text;
  if (!next.voice) delete next.voice;
  if (!next.text && !next.voice) {
    if (!drafts[k]) return;
    const { [k]: _gone, ...rest } = drafts;
    drafts = rest;
  } else drafts = { ...drafts, [k]: next };
  save();
}

export function setTextDraft(me: string, chat: string, text: string) {
  if ((drafts[keyOf(me, chat)]?.text ?? "") === text) return;
  put(me, chat, { text });
}

/** Keeps a recording as this chat's voice draft, moved out of the cache so the phone keeps it. */
export async function setVoiceDraft(me: string, chat: string, uri: string, seconds: number, once: boolean) {
  let kept = uri;
  try {
    const dir = `${FS.documentDirectory}voice-drafts/`;
    await FS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    kept = `${dir}${chat}-${Date.now()}.m4a`;
    await FS.copyAsync({ from: uri, to: kept });
  } catch {
    kept = uri;
  }
  const old = drafts[keyOf(me, chat)]?.voice;
  put(me, chat, { voice: { uri: kept, seconds, once } });
  if (old && old.uri !== kept) FS.deleteAsync(old.uri, { idempotent: true }).catch(() => {});
}

/** Drops the voice draft. Pass keepFile when it's being sent (the upload still needs the file). */
export function clearVoiceDraft(me: string, chat: string, keepFile = false) {
  const old = drafts[keyOf(me, chat)]?.voice;
  put(me, chat, { voice: undefined });
  if (old && !keepFile) FS.deleteAsync(old.uri, { idempotent: true }).catch(() => {});
}

/** Every draft of yours, by chat (for "Draft:" in the chat list). */
export function useDrafts(me: string | null): Record<string, Draft> {
  const all = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => drafts
  );
  if (!me) return {};
  const prefix = `${me}:`;
  const out: Record<string, Draft> = {};
  for (const k in all) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = all[k];
  return out;
}
