/**
 * Relay servers for calls: the same `turn-credentials` function the web app uses (Cloudflare's
 * relay), fetched once an hour. The last good login is kept on the phone for the day it lasts, so
 * a call still gets a relay if the server can't be reached for a moment.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

const STUN: IceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
const SAVED = "ember.call-relay";
// Cloudflare's logins last a day; the saved one is used for up to 20 hours.
const SAVED_FOR = 20 * 3_600_000;

let fetched: { servers: IceServer[]; at: number } | null = null;
let inFlight: Promise<void> | null = null;

async function ask(): Promise<IceServer[] | null> {
  try {
    const { data, error } = await supabase.functions.invoke<{ iceServers?: IceServer[] }>("turn-credentials");
    if (!error && Array.isArray(data?.iceServers) && data.iceServers.length) return data.iceServers;
  } catch {
    // Tried again below.
  }
  return null;
}

export async function loadIceServers() {
  if (fetched && Date.now() - fetched.at < 3_600_000) return;
  inFlight ??= (async () => {
    try {
      const servers = (await ask()) ?? (await new Promise((r) => setTimeout(r, 800)).then(ask));
      if (servers) {
        fetched = { servers, at: Date.now() };
        AsyncStorage.setItem(SAVED, JSON.stringify(fetched)).catch(() => {});
        return;
      }
      // No answer: the relay login saved earlier today, if there is one.
      const raw = await AsyncStorage.getItem(SAVED).catch(() => null);
      const saved = raw ? (JSON.parse(raw) as { servers: IceServer[]; at: number }) : null;
      if (saved && Date.now() - saved.at < SAVED_FOR) fetched = { servers: saved.servers, at: Date.now() - 3_000_000 };
    } catch {
      // Direct connections only.
    } finally {
      inFlight = null;
    }
  })();
  await inFlight;
}

/** STUN, then the relay (TURN) when there is one. */
export const iceServers = (): IceServer[] => [...STUN, ...(fetched?.servers ?? [])];

/** Just the relay servers (group calls bring their own STUN). */
export const relayServers = (): IceServer[] => (fetched?.servers ?? []).filter((x) => String(x.urls).includes("turn"));

export const formatDuration = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60)
    .toString()
    .padStart(h ? 2 : 1, "0");
  const sec = (s % 60).toString().padStart(2, "0");
  return h ? `${h}:${m}:${sec}` : `${m}:${sec}`;
};
