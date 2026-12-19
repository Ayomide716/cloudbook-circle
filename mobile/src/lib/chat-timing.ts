/**
 * Disappearing messages (a timer you and the other person share) and scheduled messages
 * (written now, sent at the time you pick).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "./supabase";

export const TIMER_CHOICES: { minutes: number | null; label: string; hint: string }[] = [
  { minutes: null, label: "Off", hint: "Messages stay until someone deletes them" },
  { minutes: 1440, label: "24 hours", hint: "New messages disappear a day after they're sent" },
  { minutes: 10080, label: "7 days", hint: "New messages disappear a week after they're sent" },
  { minutes: 129600, label: "90 days", hint: "New messages disappear 90 days after they're sent" },
];
export const timerLabel = (m: number | null | undefined) => TIMER_CHOICES.find((c) => c.minutes === (m ?? null))?.label ?? "Off";

/** This chat's timer (null when off). Missing until update 13's SQL is run, then it reads as off. */
export function useChatTimer(other: string) {
  return useQuery({
    queryKey: ["chat-timer", other],
    staleTime: 60_000,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await supabase.rpc("chat_timer" as never, { _other: other } as never);
      if (error) return null;
      return (data as number | null) ?? null;
    },
  });
}

export async function setChatTimer(other: string, minutes: number | null) {
  const { error } = await supabase.rpc("set_chat_timer" as never, { _other: other, _minutes: minutes } as never);
  if (error) throw error;
}

export type Scheduled = { id: string; content: string; send_at: string };

export function useScheduled(me: string, other: string) {
  const qc = useQueryClient();
  const key = ["scheduled", me, other];
  const q = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Scheduled[]> => {
      const { data, error } = await supabase
        .from("scheduled_messages" as never)
        .select("id, content, send_at")
        .eq("sender_id", me)
        .eq("receiver_id", other)
        .order("send_at");
      if (error) return [];
      return (data ?? []) as Scheduled[];
    },
  });
  // What's due goes out now (the server's minute timer also does this).
  useEffect(() => {
    supabase.rpc("send_my_due_messages" as never).then(
      () => qc.invalidateQueries({ queryKey: key }),
      () => {}
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other]);
  return q;
}

export async function scheduleMessage(me: string, other: string, content: string, at: Date) {
  const { error } = await supabase
    .from("scheduled_messages" as never)
    .insert({ sender_id: me, receiver_id: other, content, send_at: at.toISOString() } as never);
  if (error) throw error;
}

export async function cancelScheduled(id: string) {
  const { error } = await supabase.from("scheduled_messages" as never).delete().eq("id", id);
  if (error) throw error;
}

/** Sends a scheduled message straight away. */
export async function sendScheduledNow(id: string) {
  const { error } = await supabase
    .from("scheduled_messages" as never)
    .update({ send_at: new Date(Date.now() + 1000).toISOString() } as never)
    .eq("id", id);
  if (error) throw error;
  await new Promise((r) => setTimeout(r, 1200));
  await supabase.rpc("send_my_due_messages" as never);
}

/** "Today at 9:00 PM", "Tomorrow at 9:00 AM", "Sat 14 Dec at 8:30 AM". */
export function whenLabel(at: Date) {
  const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86_400_000);
  if (at.toDateString() === today.toDateString()) return `Today at ${time}`;
  if (at.toDateString() === tomorrow.toDateString()) return `Tomorrow at ${time}`;
  return `${at.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} at ${time}`;
}
