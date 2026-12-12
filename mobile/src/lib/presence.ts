/**
 * "Online" as the web does it: while Ember is open on screen it says so every 30 seconds, and
 * a minute in the background or signing out says you've left. Others treat a status older than
 * five minutes as offline, so a phone that died or lost signal doesn't stay "online".
 */
import { useEffect } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";

export const ONLINE_FRESH_MS = 5 * 60 * 1000;
/** How long you can be out of Ember (picking a photo, say) before you show as offline. */
const GRACE_MS = 60_000;

/** Online only if they said so recently. */
export const isOnline = (s: { is_online: boolean | null; last_seen: string | null } | null | undefined) =>
  !!s?.is_online && !!s.last_seen && Date.parse(s.last_seen) > Date.now() - ONLINE_FRESH_MS;

async function mark(userId: string, online: boolean) {
  const row = { is_online: online, last_seen: new Date().toISOString() };
  const { data } = await supabase.from("user_status").update(row).eq("user_id", userId).select("id");
  if (!data?.length) await supabase.from("user_status").insert({ user_id: userId, ...row });
}

export function usePresence(userId: string | null) {
  useEffect(() => {
    if (!userId) return;
    let beat: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      mark(userId, true).catch(() => {});
      if (!beat) beat = setInterval(() => mark(userId, true).catch(() => {}), 30_000);
    };
    const stop = () => {
      if (beat) clearInterval(beat);
      beat = null;
      mark(userId, false).catch(() => {});
    };
    // A quick trip out of Ember (to the phone's gallery for a photo, or the camera) isn't
    // leaving: you only go offline after a minute away, as on WhatsApp.
    let away: ReturnType<typeof setTimeout> | null = null;
    const leaveSoon = () => {
      if (beat) clearInterval(beat);
      beat = null;
      if (away) clearTimeout(away);
      away = setTimeout(() => {
        away = null;
        stop();
      }, GRACE_MS);
    };
    const back = () => {
      if (away) clearTimeout(away);
      away = null;
      start();
    };
    if (AppState.currentState === "active") start();
    const sub = AppState.addEventListener("change", (s) => (s === "active" ? back() : s === "background" ? leaveSoon() : undefined));
    return () => {
      sub.remove();
      if (away) clearTimeout(away);
      stop();
    };
  }, [userId]);
}
