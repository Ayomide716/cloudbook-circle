/**
 * Call history: each one-to-one call is kept in `call_logs` by the caller's phone (it knows how
 * the call went), so both people see it in their chat and in the list of calls. A call marked
 * missed sends the other person a "Missed voice call" alert from the server.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";

export type CallStatus = "ringing" | "answered" | "missed" | "declined" | "busy";
export type CallLog = {
  id: string;
  caller_id: string;
  callee_id: string;
  video: boolean;
  status: CallStatus;
  started_at: string;
  duration: number | null;
};
export type CallRow = CallLog & { other: { id: string; full_name: string | null; avatar_url: string | null } | null };

/** Starts a call's entry (it says "ringing" until the call ends). Null if it couldn't be saved. */
export async function startLog(callee: string, me: string, video: boolean): Promise<string | null> {
  try {
    const { data, error } = await supabase.from("call_logs").insert({ caller_id: me, callee_id: callee, video }).select("id").single();
    return error ? null : data.id;
  } catch {
    return null;
  }
}

export function markAnswered(id: Promise<string | null> | undefined) {
  id?.then((x) => {
    if (x)
      supabase
        .from("call_logs")
        .update({ status: "answered", answered_at: new Date().toISOString() })
        .eq("id", x)
        .then(() => {});
  });
}

/** How the call ended: answered calls get their length, the rest say why they weren't. */
export function finishLog(id: Promise<string | null> | undefined, outcome: { answeredAt?: number; status?: CallStatus }) {
  id?.then((x) => {
    if (!x) return;
    const now = Date.now();
    const change = outcome.answeredAt
      ? { status: "answered", ended_at: new Date(now).toISOString(), duration: Math.round((now - outcome.answeredAt) / 1000) }
      : { status: outcome.status ?? "missed", ended_at: new Date(now).toISOString() };
    supabase
      .from("call_logs")
      .update(change)
      .eq("id", x)
      .then(() => {});
  });
}

/** A call that turned into answering theirs (you both called at once): it never was. */
export function dropLog(id: Promise<string | null> | undefined) {
  id?.then((x) => {
    if (x)
      supabase
        .from("call_logs")
        .delete()
        .eq("id", x)
        .then(() => {});
  });
}

export const callLogsKey = (me: string | null) => ["call-logs", me];

/** Your calls, newest first, with who was on the other end. */
export function useCallLogs(me: string | null) {
  return useQuery({
    queryKey: callLogsKey(me),
    enabled: !!me,
    queryFn: async (): Promise<CallRow[]> => {
      const { data, error } = await supabase
        .from("call_logs")
        .select("id, caller_id, callee_id, video, status, started_at, duration")
        .or(`caller_id.eq.${me},callee_id.eq.${me}`)
        .order("started_at", { ascending: false })
        .limit(150);
      if (error) throw error;
      const rows = (data ?? []) as CallLog[];
      const ids = [...new Set(rows.map((r) => (r.caller_id === me ? r.callee_id : r.caller_id)))];
      const { data: people } = ids.length
        ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
        : { data: [] as CallRow["other"][] };
      const byId = new Map((people ?? []).map((p) => [p!.id, p]));
      return rows.map((r) => ({ ...r, other: byId.get(r.caller_id === me ? r.callee_id : r.caller_id) ?? null }));
    },
  });
}

/** The calls between you and one person, for their chat. */
export function useChatCalls(me: string | null, other: string) {
  return useQuery({
    queryKey: [...callLogsKey(me), other],
    enabled: !!me && !!other,
    queryFn: async (): Promise<CallLog[]> => {
      const { data, error } = await supabase
        .from("call_logs")
        .select("id, caller_id, callee_id, video, status, started_at, duration")
        .or(`and(caller_id.eq.${me},callee_id.eq.${other}),and(caller_id.eq.${other},callee_id.eq.${me})`)
        .order("started_at", { ascending: false })
        .limit(60);
      // Before the Update 21 SQL is run there's no table: no calls to show.
      if (error) return [];
      return (data ?? []) as CallLog[];
    },
  });
}

/** Calls change as they happen (one ends, the other side's phone sees it). */
export function useCallLogsLive(me: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!me) return;
    const again = () => qc.invalidateQueries({ queryKey: callLogsKey(me) });
    const ch = supabase
      .channel(`native-call-logs-${me}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "call_logs", filter: `caller_id=eq.${me}` }, again)
      .on("postgres_changes", { event: "*", schema: "public", table: "call_logs", filter: `callee_id=eq.${me}` }, again)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, qc]);
}

/** "Missed voice call", "Video call · 3:12", "Declined", for a call as you saw it. */
export function describeCall(c: CallLog, me: string) {
  const mine = c.caller_id === me;
  const kind = c.video ? "video call" : "voice call";
  const len = c.duration ? ` · ${Math.floor(c.duration / 60)}:${String(c.duration % 60).padStart(2, "0")}` : "";
  if (c.status === "answered") return { text: `${mine ? "Outgoing" : "Incoming"} ${kind}${len}`, missed: false };
  if (c.status === "ringing") return { text: `${mine ? "Outgoing" : "Incoming"} ${kind}`, missed: false };
  if (mine)
    return {
      text: `${kind[0].toUpperCase()}${kind.slice(1)} · ${c.status === "declined" ? "Declined" : c.status === "busy" ? "Busy" : "No answer"}`,
      missed: false,
    };
  return { text: `Missed ${kind}`, missed: true };
}
