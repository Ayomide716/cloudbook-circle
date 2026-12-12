/**
 * Live location: your position, updated as you move, for 15 minutes, 1 hour or 8 hours, seen
 * only by the person you share it with. It keeps going with the screen locked or Ember in the
 * background (Android shows "Sharing live location" with Stop), and ends by itself.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Location from "expo-location";
import { useEffect, useSyncExternalStore } from "react";
import { liveLocation } from "../../modules/ember-media";
import { liveMessage } from "./message-votes";
import { supabase } from "./supabase";

export const LIVE_DURATIONS = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 480, label: "8 hours" },
];

type Active = {
  id: string;
  other: string;
  until: number;
  watch: Location.LocationSubscription | null;
  timer: ReturnType<typeof setTimeout>;
};
let active: Active | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

liveLocation.onStop(() => {
  stopLive().catch(() => {});
});

/** Whether a live location share is on right now (in this run of Ember). */
export const isSharingLive = () => !!active && active.until > Date.now();

let snapshot: { other: string; until: number; id: string } | null = null;
// useSyncExternalStore needs the same object while nothing changed.
const current = () => {
  if (!active) return (snapshot = null);
  if (!snapshot || snapshot.id !== active.id) snapshot = { other: active.other, until: active.until, id: active.id };
  return snapshot;
};
export function useLiveShare() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
}

/** Starts sharing; resolves with the message text to send into the chat. */
export async function startLive(me: string, other: string, otherName: string, minutes: number): Promise<string> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new Error("Allow Ember to use your location in your phone's settings, then try again.");
  await stopLive().catch(() => {});
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  const until = Date.now() + minutes * 60_000;
  const { data, error } = await supabase
    .from("live_locations")
    .insert({
      user_id: me,
      shared_with: other,
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? null,
      expires_at: new Date(until).toISOString(),
    })
    .select("id")
    .single();
  if (error) {
    if (/live_locations/.test(error.message)) throw new Error("Live location needs a small server update first.");
    throw error;
  }
  const id = data.id;
  // Keeps Ember allowed to follow you with the screen off.
  liveLocation.start(`With ${otherName.split(" ")[0] || "your friend"}`, until);
  let last = 0;
  const watch = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 15_000, distanceInterval: 20 }, (p) => {
    if (Date.now() - last < 10_000) return;
    last = Date.now();
    supabase
      .from("live_locations")
      .update({
        lat: p.coords.latitude,
        lng: p.coords.longitude,
        accuracy: p.coords.accuracy ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .then(() => {});
  }).catch(() => null);
  const timer = setTimeout(() => {
    stopLive(false).catch(() => {});
  }, until - Date.now());
  active = { id, other, until, watch, timer };
  emit();
  return liveMessage(id, pos.coords.latitude, pos.coords.longitude);
}

/** Stops sharing now (marked stopped), or at its end time (it simply runs out). */
export async function stopLive(early = true) {
  const a = active;
  if (!a) return;
  active = null;
  clearTimeout(a.timer);
  a.watch?.remove();
  liveLocation.stop();
  emit();
  if (early) await supabase.from("live_locations").update({ stopped: true, updated_at: new Date().toISOString() }).eq("id", a.id);
}

export type LiveRow = { lat: number; lng: number; updated_at: string; expires_at: string; stopped: boolean; user_id: string };

/** One live location, kept up to date as it moves. */
export function useLiveRow(id: string) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["live-location", id],
    staleTime: 10_000,
    queryFn: async (): Promise<LiveRow | null> => {
      const { data } = await supabase
        .from("live_locations")
        .select("lat, lng, updated_at, expires_at, stopped, user_id")
        .eq("id", id)
        .maybeSingle();
      return data ?? null;
    },
  });
  const row = q.data;
  const live = !!row && !row.stopped && Date.parse(row.expires_at) > Date.now();
  useEffect(() => {
    if (!live) return;
    const ch = supabase
      .channel(`live-location-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_locations", filter: `id=eq.${id}` }, (payload) => {
        qc.setQueryData(["live-location", id], payload.new as LiveRow);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, live, qc]);
  return { row, live };
}
