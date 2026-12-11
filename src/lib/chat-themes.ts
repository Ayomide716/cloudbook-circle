import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { features } from "@/lib/features";

/**
 * A chat's theme, the same for both people (as on Messenger): who picked it is saved with it,
 * and the other person's chat changes live. Kept in chat_themes, one row per pair of people.
 */
const pair = (me: string, other: string) => (me < other ? { user_a: me, user_b: other } : { user_a: other, user_b: me });

/**
 * Each chat's theme is also kept on this phone, so a chat opens in its colours from the first
 * frame; the saved copy on the server is checked straight after and wins if it changed.
 * "shared": the theme both people see; "own": the one only you picked.
 */
type ThemeKind = "shared" | "own";
const cacheKey = (kind: ThemeKind, me: string, other: string) => `ember:chat-theme:${kind}:${me}:${other}`;
export function readThemeCache(kind: ThemeKind, me: string | null | undefined, other: string | null | undefined): string | null {
  if (!me || !other) return null;
  try { return localStorage.getItem(cacheKey(kind, me, other)); } catch { return null; }
}
export function writeThemeCache(kind: ThemeKind, me: string, other: string, theme: string | null) {
  try {
    if (theme && theme !== "default") localStorage.setItem(cacheKey(kind, me, other), theme);
    else localStorage.removeItem(cacheKey(kind, me, other));
  } catch { /* only makes the first frame slower */ }
}

export async function saveSharedTheme(me: string, other: string, theme: string) {
  if (!features.chatThemes) return null;
  const { error } = await supabase
    .from("chat_themes")
    .upsert({ ...pair(me, other), theme, updated_by: me, updated_at: new Date().toISOString() }, { onConflict: "user_a,user_b" });
  if (!error) writeThemeCache("shared", me, other, theme);
  return error;
}

/** The chat's shared theme (null until one of you picks one), kept up to date. */
export function useSharedTheme(me: string | null | undefined, other: string | null | undefined) {
  const key = me && other ? `${me}:${other}` : null;
  // The theme read for this chat; until it's in, the copy kept on this phone (no flash of the default).
  const [loaded, setLoaded] = useState<{ key: string | null; theme: string | null }>({ key: null, theme: null });
  useEffect(() => {
    if (!features.chatThemes || !me || !other) return;
    let cancelled = false;
    const k = `${me}:${other}`;
    const { user_a, user_b } = pair(me, other);
    const apply = (theme: string | null) => { setLoaded({ key: k, theme }); writeThemeCache("shared", me, other, theme); };
    void supabase.from("chat_themes").select("theme").eq("user_a", user_a).eq("user_b", user_b).maybeSingle()
      .then(({ data, error }) => { if (!cancelled && !error) apply(data?.theme ?? null); });
    const channel = supabase
      .channel(`chat-theme-${user_a}-${user_b}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_themes", filter: `user_a=eq.${user_a}` }, (payload) => {
        const row = payload.new as { user_b?: string; theme?: string } | null;
        if (row?.user_b === user_b && row.theme) apply(row.theme);
      })
      .subscribe();
    return () => { cancelled = true; void supabase.removeChannel(channel); };
  }, [me, other]);
  if (!features.chatThemes) return null;
  return loaded.key === key ? loaded.theme : readThemeCache("shared", me, other);
}

/** The background behind a chat in each theme: a faint wash of its colour over the wallpaper. */
export const THEME_WASH: Record<string, string> = {
  ocean: "bg-blue-500/[0.07] dark:bg-blue-400/[0.08]",
  sunset: "bg-orange-500/[0.07] dark:bg-orange-400/[0.08]",
  forest: "bg-green-600/[0.07] dark:bg-green-400/[0.08]",
  lavender: "bg-purple-500/[0.07] dark:bg-purple-400/[0.08]",
  crimson: "bg-red-500/[0.06] dark:bg-red-400/[0.08]",
  midnight: "bg-indigo-500/[0.08] dark:bg-indigo-400/[0.1]",
};
