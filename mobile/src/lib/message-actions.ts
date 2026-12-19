/**
 * What you can do to a chat message, on the web's tables: reactions (message_reactions),
 * pins for the pair (chat_pins), stars (starred_messages), delete for me (hidden_messages),
 * edits (messages.edited) and reports. One live connection per chat for reactions and pins.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { supabase } from "./supabase";

/** The six quick faces, as the web saves them (like, heart, …) and shows them. */
export const MESSAGE_FACES = [
  { type: "like", emoji: "👍" },
  { type: "heart", emoji: "❤️" },
  { type: "laugh", emoji: "😂" },
  { type: "wow", emoji: "😮" },
  { type: "sad", emoji: "😢" },
  { type: "angry", emoji: "😡" },
] as const;
export const faceEmoji = (type: string) => MESSAGE_FACES.find((f) => f.type === type)?.emoji ?? type;

export type Reaction = { message_id: string; user_id: string; reaction_type: string };
const pairOf = (me: string, other: string) => [me, other].sort() as [string, string];

/** Reactions on this chat's messages, keyed by message, kept live. */
export function useMessageReactions(me: string, other: string, ids: string[]) {
  const qc = useQueryClient();
  const key = useMemo(() => ["msg-reactions", ...pairOf(me, other)], [me, other]);
  const wanted = ids.filter((id) => !id.startsWith("local-")).slice(-300);
  const sig = wanted.join(",");
  // A new message only asks about its own faces; everything is read again only when a face
  // changes somewhere (the live update below).
  const last = useRef<{ data: Map<string, Reaction[]>; ids: Set<string> } | null>(null);
  const full = useRef(true);
  const q = useQuery({
    queryKey: [...key, sig],
    enabled: wanted.length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const reuse = !full.current && last.current;
      const out = reuse ? new Map(last.current!.data) : new Map<string, Reaction[]>();
      const ask = reuse ? wanted.filter((id) => !last.current!.ids.has(id)) : wanted;
      full.current = false;
      for (let i = 0; i < ask.length; i += 100) {
        const { data } = await supabase
          .from("message_reactions")
          .select("message_id, user_id, reaction_type")
          .in("message_id", ask.slice(i, i + 100));
        for (const r of data ?? []) out.set(r.message_id, [...(out.get(r.message_id) ?? []), r]);
      }
      last.current = { data: out, ids: new Set(wanted) };
      return out;
    },
  });
  const wantedNow = useRef(wanted);
  wantedNow.current = wanted;
  useEffect(() => {
    const ch = supabase
      .channel(`native-reactions-${pairOf(me, other).join("-")}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, (p) => {
        const id = ((p.new as Reaction)?.message_id ?? (p.old as Reaction)?.message_id) as string | undefined;
        if (!id || wantedNow.current.includes(id)) {
          full.current = true;
          qc.invalidateQueries({ queryKey: key });
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // The messages change all the time (read through the ref); the connection stays for the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other]);

  /** One face per person: the same face again takes it off. */
  const react = useCallback(
    async (messageId: string, type: string) => {
      const map = q.data ?? new Map<string, Reaction[]>();
      const mine = map.get(messageId)?.find((r) => r.user_id === me);
      const next = mine?.reaction_type === type ? null : type;
      qc.setQueryData([...key, sig], (old: Map<string, Reaction[]> | undefined) => {
        const m = new Map(old ?? []);
        const list = (m.get(messageId) ?? []).filter((r) => r.user_id !== me);
        m.set(messageId, next ? [...list, { message_id: messageId, user_id: me, reaction_type: next }] : list);
        if (last.current) last.current = { ...last.current, data: m };
        return m;
      });
      if (mine) await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", me);
      if (next) await supabase.from("message_reactions").insert({ message_id: messageId, user_id: me, reaction_type: next });
    },
    [q.data, me, qc, key, sig]
  );
  return { reactions: q.data ?? new Map<string, Reaction[]>(), react };
}

/** Messages pinned in this chat, newest first; either of you can pin or unpin. */
export function useChatPins(me: string, other: string) {
  const qc = useQueryClient();
  const [a, b] = pairOf(me, other);
  const key = ["chat-pins", a, b];
  const q = useQuery({
    queryKey: key,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("chat_pins").select("message_id, pinned_at").eq("user_a", a).eq("user_b", b).order("pinned_at", { ascending: false });
      return (data ?? []).map((p) => p.message_id);
    },
  });
  useEffect(() => {
    const ch = supabase
      .channel(`native-pins-${a}-${b}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_pins", filter: `user_a=eq.${a}` }, () =>
        qc.invalidateQueries({ queryKey: ["chat-pins", a, b] })
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [a, b, qc]);
  const toggle = async (messageId: string) => {
    const pinned = (q.data ?? []).includes(messageId);
    qc.setQueryData(key, (old: string[] | undefined) => (pinned ? (old ?? []).filter((x) => x !== messageId) : [messageId, ...(old ?? [])]));
    const { error } = pinned
      ? await supabase.from("chat_pins").delete().eq("message_id", messageId)
      : await supabase.from("chat_pins").insert({ message_id: messageId, user_a: a, user_b: b, pinned_by: me });
    if (error) {
      qc.invalidateQueries({ queryKey: key });
      throw error;
    }
    return !pinned;
  };
  return { pins: q.data ?? [], toggle };
}

/** Your starred messages (only you see them). */
export function useStarred(me: string) {
  const qc = useQueryClient();
  const key = ["starred", me];
  const q = useQuery({
    queryKey: key,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("starred_messages").select("message_id").eq("user_id", me).eq("chat_kind", "dm");
      return new Set((data ?? []).map((s) => s.message_id));
    },
  });
  const toggle = async (messageId: string) => {
    const on = !(q.data?.has(messageId) ?? false);
    qc.setQueryData(key, (old: Set<string> | undefined) => {
      const s = new Set(old ?? []);
      if (on) s.add(messageId);
      else s.delete(messageId);
      return s;
    });
    const { error } = on
      ? await supabase.from("starred_messages").insert({ message_id: messageId, user_id: me, chat_kind: "dm" })
      : await supabase.from("starred_messages").delete().eq("message_id", messageId).eq("user_id", me);
    if (error) {
      qc.invalidateQueries({ queryKey: key });
      throw error;
    }
    return on;
  };
  return { starred: q.data ?? new Set<string>(), toggle };
}

/** Messages you deleted for yourself only. */
export function useHiddenMessages(me: string) {
  const qc = useQueryClient();
  const key = ["hidden-messages", me];
  const q = useQuery({
    queryKey: key,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("hidden_messages").select("message_id").eq("user_id", me);
      return new Set((data ?? []).map((h) => h.message_id));
    },
  });
  const hide = async (ids: string[]) => {
    qc.setQueryData(key, (old: Set<string> | undefined) => new Set([...(old ?? []), ...ids]));
    const { error } = await supabase.from("hidden_messages").insert(ids.map((message_id) => ({ user_id: me, message_id })));
    if (error) {
      qc.invalidateQueries({ queryKey: key });
      throw error;
    }
  };
  return { hidden: q.data ?? new Set<string>(), hide };
}

/** A text you sent can be changed for 15 minutes; it then shows "edited". */
export const EDIT_MS = 15 * 60_000;
/** Delete for everyone works for two days, as on WhatsApp. */
export const UNSEND_MS = 48 * 3600_000;

export async function editMessage(id: string, content: string) {
  const { error } = await supabase.from("messages").update({ content, edited: true }).eq("id", id);
  if (error) throw error;
}

export async function reportMessage(me: string, id: string, reason: string) {
  const { error } = await supabase.from("reports").insert({ reporter_id: me, reported_type: "message", reported_id: id, reason });
  if (error) throw error;
}

/** Sends messages on, marked "Forwarded", to people and chat groups. Returns how many failed. */
export async function forwardMessages(
  me: string,
  messages: { content: string; image_url: string | null }[],
  targets: { kind: "person" | "group"; id: string }[]
) {
  let failed = 0;
  for (const t of targets) {
    for (const m of messages) {
      const base = { content: m.content, image_url: m.image_url, forwarded: true };
      const { error } =
        t.kind === "person"
          ? await supabase.from("messages").insert({ ...base, sender_id: me, receiver_id: t.id })
          : await supabase.from("group_messages").insert({ ...base, user_id: me, group_id: t.id });
      if (error) failed++;
    }
  }
  return failed;
}
