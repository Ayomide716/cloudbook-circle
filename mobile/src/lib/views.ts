/**
 * For You: what you watch, saved in small batches (to save data), and "Not interested".
 * The ranking itself happens in the database (for_you_reels, for_you_watch, related_watch).
 */
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";

type View = { kind: "reel" | "watch"; item_id: string; seconds: number; completed: boolean; rewatched: boolean; skipped: boolean };

let me: string | null = null;
let queue: View[] = [];
let off = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Who's watching (set once signed in). */
export function setViewer(id: string | null) {
  me = id;
}

async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (off || !me || !queue.length) return;
  const batch = queue.splice(0, 50).map((v) => ({ ...v, user_id: me!, seconds: Math.round(v.seconds * 10) / 10 }));
  const { error } = await supabase.from("media_views").insert(batch);
  if (error) {
    // Before update 8's SQL is run there's no table: stop trying until the app restarts.
    if (/media_views|relation|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) off = true;
    else if (queue.length < 200) queue.unshift(...batch.map(({ user_id: _u, ...rest }) => rest));
  }
}

AppState.addEventListener("change", (s) => {
  if (s !== "active") flush().catch(() => {});
});

function log(v: View) {
  if (off) return;
  queue.push(v);
  if (queue.length >= 10) flush().catch(() => {});
  else if (!timer) timer = setTimeout(() => flush().catch(() => {}), 20_000);
}

/**
 * Tracks one video while it's the one on screen: how long it played, whether it reached the end,
 * played again, or was swiped past within two seconds. Saved when it stops being on screen.
 */
export function useWatchLog(kind: "reel" | "watch", id: string | undefined, active: boolean, time: number, duration: number) {
  const s = useRef({ watched: 0, last: 0, loops: 0, end: false });
  const dur = useRef(duration);
  dur.current = duration;
  useEffect(() => {
    const st = s.current;
    if (!active) return;
    const dt = time - st.last;
    if (dt > 0 && dt < 3) st.watched += dt;
    // Jumped back to the start: it looped or was replayed.
    if (dt < -1 && st.last > dur.current * 0.8) {
      st.loops += 1;
      st.end = true;
    }
    if (dur.current > 0 && time >= dur.current - 0.6) st.end = true;
    st.last = time;
  }, [time, active]);
  useEffect(() => {
    const st = s.current;
    const save = () => {
      if (!id || st.watched < 0.3) return;
      const d = dur.current;
      log({
        kind,
        item_id: id,
        seconds: st.watched,
        completed: st.end || (d > 0 && st.watched >= d * 0.9),
        rewatched: st.loops > 0,
        skipped: st.watched < 2 && !st.end && d > 4,
      });
      s.current = { watched: 0, last: 0, loops: 0, end: false };
    };
    if (!active) return;
    st.last = 0;
    return () => save();
  }, [active, id, kind]);
}

/** "Not interested": fewer like it, or none from a creator or with a hashtag. */
export async function notInterested(kind: "reel" | "watch", itemId: string, what?: { creator?: string; tag?: string }) {
  // The video itself counts as skipped, which lowers its hashtags and creator for you.
  log({ kind, item_id: itemId, seconds: 0, completed: false, rewatched: false, skipped: true });
  flush().catch(() => {});
  if (!me || (!what?.creator && !what?.tag)) return;
  const row = what.creator ? { user_id: me, kind: "creator", value: what.creator } : { user_id: me, kind: "tag", value: what.tag!.toLowerCase() };
  const { error } = await supabase.from("not_interested").upsert(row, { onConflict: "user_id,kind,value" });
  if (error && !/not_interested|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) throw error;
}
