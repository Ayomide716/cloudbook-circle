/**
 * How a chat looks.
 *
 * Theme: the colour of your sent bubbles and the send button, the same for both people (as on
 * Messenger), kept in chat_themes, one row per pair, the same table and theme names the web uses.
 *
 * Wallpaper: what's behind the bubbles, only on this phone (as on WhatsApp). One for all chats,
 * and any chat can have its own.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import * as FS from "expo-file-system/legacy";
import { getPrefs, setPref, usePrefs } from "./prefs";
import { supabase } from "./supabase";

/* ------------------------------------------------------------------ themes */

/** Each is dark enough that the light words on a sent bubble stay easy to read (4.5:1 or more). */
export const CHAT_THEMES = [
  { id: "default", label: "Ember", color: null },
  { id: "ocean", label: "Ocean", color: "#2563EB" },
  { id: "sunset", label: "Sunset", color: "#C2410C" },
  { id: "forest", label: "Forest", color: "#15803D" },
  { id: "lavender", label: "Lavender", color: "#9333EA" },
  { id: "crimson", label: "Crimson", color: "#DC2626" },
  { id: "midnight", label: "Midnight", color: "#4F46E5" },
] as const;

export const themeColor = (id: string | null | undefined) => CHAT_THEMES.find((t) => t.id === id)?.color ?? null;
export const themeLabel = (id: string | null | undefined) => CHAT_THEMES.find((t) => t.id === id)?.label ?? "Ember";

const pair = (me: string, other: string) => (me < other ? { user_a: me, user_b: other } : { user_a: other, user_b: me });
export type SharedTheme = { theme: string; updated_by: string | null; updated_at: string } | null;

/** The chat's theme, kept up to date when the other person changes it. */
export function useChatTheme(me: string, other: string) {
  const qc = useQueryClient();
  const key = ["chat-theme", me, other];
  const q = useQuery({
    queryKey: key,
    enabled: !!me && !!other,
    staleTime: 60_000,
    queryFn: async (): Promise<SharedTheme> => {
      const { user_a, user_b } = pair(me, other);
      const { data } = await supabase.from("chat_themes").select("theme, updated_by, updated_at").eq("user_a", user_a).eq("user_b", user_b).maybeSingle();
      return data ?? null;
    },
  });
  useEffect(() => {
    if (!me || !other) return;
    const { user_a, user_b } = pair(me, other);
    const ch = supabase
      .channel(`chat-theme-native-${user_a}-${user_b}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_themes", filter: `user_a=eq.${user_a}` }, (payload) => {
        const row = payload.new as { user_b?: string; theme?: string; updated_by?: string | null; updated_at?: string } | null;
        if (row?.user_b === user_b && row.theme)
          qc.setQueryData(key, { theme: row.theme, updated_by: row.updated_by ?? null, updated_at: row.updated_at ?? new Date().toISOString() });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other]);
  return q.data ?? null;
}

export async function saveChatTheme(me: string, other: string, theme: string) {
  const row = { ...pair(me, other), theme, updated_by: me, updated_at: new Date().toISOString() };
  const { error } = await supabase.from("chat_themes").upsert(row, { onConflict: "user_a,user_b" });
  if (error) throw error;
  return { theme, updated_by: me, updated_at: row.updated_at };
}

/* --------------------------------------------------------------- wallpapers */

export type WallpaperKind = "plain" | "pattern" | "solid" | "photo";
export type Wallpaper = { kind: WallpaperKind; id: string; uri?: string; dim?: number };

export const PATTERNS = [
  { id: "dots", label: "Dots" },
  { id: "grid", label: "Grid" },
  { id: "waves", label: "Waves" },
  { id: "embers", label: "Embers" },
] as const;

/** Soft colours: a light and a dark one each, so bubbles and the day labels stay readable. */
export const SOLIDS = [
  { id: "sand", label: "Sand", light: "#EFE6D6", dark: "#2A251E" },
  { id: "sage", label: "Sage", light: "#DFE7DA", dark: "#1F2A22" },
  { id: "dusk", label: "Dusk", light: "#E2E0EE", dark: "#22212F" },
  { id: "clay", label: "Clay", light: "#F1DDD3", dark: "#2E211C" },
  { id: "sky", label: "Sky", light: "#DCE8F2", dark: "#1C2630" },
] as const;

/** A wallpaper as saved: "plain", "pattern:dots", "solid:sand" or "photo:<dim>:<file>". */
export function parseWallpaper(v: string | undefined): Wallpaper {
  if (!v || v === "plain") return { kind: "plain", id: "plain" };
  const [kind, a, ...rest] = v.split(":");
  if (kind === "pattern" && a) return { kind, id: a };
  if (kind === "solid" && a) return { kind, id: a };
  if (kind === "photo" && rest.length) return { kind, id: "photo", dim: Number(a) || 0, uri: rest.join(":") };
  return { kind: "plain", id: "plain" };
}

/** The wallpaper behind a chat: its own, or the one for all chats. */
export function useWallpaper(other: string) {
  const prefs = usePrefs();
  return parseWallpaper(prefs.chatWallpapers[other] ?? prefs.chatWallpaper);
}

/** Whether this chat has a wallpaper of its own. */
export const hasOwnWallpaper = (other: string) => other in getPrefs().chatWallpapers;

export function setWallpaper(value: string, scope: { other: string; all: boolean }) {
  const p = getPrefs();
  if (scope.all) {
    // For all chats: this chat follows it too.
    const own = { ...p.chatWallpapers };
    delete own[scope.other];
    setPref("chatWallpapers", own);
    setPref("chatWallpaper", value);
  } else {
    setPref("chatWallpapers", { ...p.chatWallpapers, [scope.other]: value });
  }
  sweepPhotos().catch(() => {});
}

const DIR = `${FS.documentDirectory ?? ""}wallpapers/`;

/** Keeps a picked photo in Ember's own folder, so it's still there after the phone clears caches. */
export async function keepWallpaperPhoto(uri: string) {
  await FS.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
  const to = `${DIR}${Date.now()}.jpg`;
  await FS.copyAsync({ from: uri, to });
  return to;
}

/** Removes kept photos no chat uses any more. */
async function sweepPhotos() {
  const p = getPrefs();
  const used = new Set(
    [p.chatWallpaper, ...Object.values(p.chatWallpapers)].map((v) => parseWallpaper(v)).filter((w) => w.kind === "photo").map((w) => w.uri)
  );
  const files = await FS.readDirectoryAsync(DIR).catch(() => [] as string[]);
  await Promise.all(files.map((f) => (used.has(DIR + f) ? null : FS.deleteAsync(DIR + f, { idempotent: true }).catch(() => {}))));
}

/* ------------------------------------------------------------------- mutes */

export type Mute = { until: string | null } | null;

/** Whether you've muted this chat's notifications, and until when (null: always). */
export function useChatMute(me: string, other: string) {
  return useQuery({
    queryKey: ["chat-mute", me, other],
    enabled: !!me && !!other,
    queryFn: async (): Promise<Mute> => {
      const { data, error } = await supabase.from("chat_mutes").select("until").eq("user_id", me).eq("other_id", other).maybeSingle();
      if (error) return null;
      if (!data) return null;
      if (data.until && new Date(data.until).getTime() < Date.now()) return null;
      return { until: data.until };
    },
  });
}

/** Mutes for so many hours, for always (null), or unmutes (0). */
export async function setChatMute(me: string, other: string, hours: number | null) {
  if (hours === 0) {
    const { error } = await supabase.from("chat_mutes").delete().eq("user_id", me).eq("other_id", other);
    if (error) throw error;
    return null;
  }
  const until = hours === null ? null : new Date(Date.now() + hours * 3600_000).toISOString();
  const { error } = await supabase.from("chat_mutes").upsert({ user_id: me, other_id: other, until }, { onConflict: "user_id,other_id" });
  if (error) throw error;
  return { until };
}
