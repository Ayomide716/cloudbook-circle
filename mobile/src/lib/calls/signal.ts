/**
 * Ringing works exactly as on the web, so a phone on the native app and a phone on the web app
 * can call each other: each signed-in person listens on `calls-<their id>`, and a caller sends
 * call-request / call-ended / call-rejected / call-busy to it in one HTTP request.
 */
import { supabase } from "@/lib/supabase";

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/** call-ringing: the callee's phone is ringing (the native app sends it; the web ignores it). */
/** call-answered: the caller tells the callee's other devices to stop ringing. */
export type RingEvent = "call-request" | "call-ringing" | "call-ended" | "call-rejected" | "call-busy" | "call-answered";
export const RING_EVENTS: RingEvent[] = ["call-request", "call-ringing", "call-ended", "call-rejected", "call-busy", "call-answered"];
export const userCallTopic = (userId: string) => `calls-${userId}`;
/** The two people's ids, sorted and joined: the same room name the web app uses. */
export const callRoom = (a: string, b: string) => `video-call-${[a, b].sort().join("-")}`;

export async function ring(to: string, event: RingEvent, payload: Record<string, unknown>) {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  try {
    await fetch(`${URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${token ?? KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: userCallTopic(to), event, payload: { ...payload, to }, private: false }] }),
    });
  } catch {
    // Offline: the other side's ring times out by itself.
  }
}

/** Rings (or stops ringing) the other phone through its notification, for when Ember is closed there. */
export function pushRing(to: string, action: "ring" | "cancel", isVoiceOnly = false) {
  supabase.functions.invoke("call-push", { body: { to, action, isVoiceOnly } }).catch(() => {});
}

/**
 * Rings a group's members through their notifications too, for those with Ember closed. Sent as
 * `members`, which only the newer call-push understands; an older one turns it down, rings nobody.
 */
export function pushRingGroup(group: { id: string }, members: string[], isVoiceOnly: boolean) {
  if (!members.length) return;
  supabase.functions.invoke("call-push", { body: { groupId: group.id, members, action: "ring", isVoiceOnly } }).catch(() => {});
}

/** supabase.channel() hands back an existing channel with the same name; a call needs a fresh one. */
export async function freshChannel(name: string, opts?: Parameters<typeof supabase.channel>[1]) {
  const stale = supabase.getChannels().filter((c) => c.topic === `realtime:${name}`);
  await Promise.all(stale.map((c) => supabase.removeChannel(c)));
  return supabase.channel(name, opts);
}

/** The event that tells a group's members a call started, as on the web. */
export async function ringGroup(memberIds: string[], payload: Record<string, unknown>) {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  try {
    await fetch(`${URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${token ?? KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: memberIds.map((to) => ({
          topic: userCallTopic(to),
          event: "group-call-started",
          payload: { ...payload, to },
          private: false,
        })),
      }),
    });
  } catch {
    // Offline: people can still join from the group.
  }
}
