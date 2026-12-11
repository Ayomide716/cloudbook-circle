/**
 * Relay servers for calls: the same `turn-credentials` function the web app uses, fetched once
 * an hour, with public STUN and a best-effort public relay as the fallback.
 */
import { supabase } from "@/lib/supabase";

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

const STUN: IceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const FALLBACK_TURN: IceServer[] = [
  {
    urls: ["turn:openrelay.metered.ca:80", "turn:openrelay.metered.ca:443?transport=tcp"],
    username: "openrelayproject",
    credential: "openrelayproject",
  },
];

let fetched: { servers: IceServer[]; at: number } | null = null;
let inFlight: Promise<void> | null = null;

export async function loadIceServers() {
  if (fetched && Date.now() - fetched.at < 3_600_000) return;
  inFlight ??= (async () => {
    try {
      const { data, error } = await supabase.functions.invoke<{ iceServers?: IceServer[] }>("turn-credentials");
      if (!error && Array.isArray(data?.iceServers)) fetched = { servers: data.iceServers, at: Date.now() };
    } catch {
      // Use the fallbacks.
    } finally {
      inFlight = null;
    }
  })();
  await inFlight;
}

export const iceServers = (): IceServer[] => [...STUN, ...(fetched?.servers.length ? fetched.servers : FALLBACK_TURN)];

export const formatDuration = (s: number) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60)
    .toString()
    .padStart(h ? 2 : 1, "0");
  const sec = (s % 60).toString().padStart(2, "0");
  return h ? `${h}:${m}:${sec}` : `${m}:${sec}`;
};
