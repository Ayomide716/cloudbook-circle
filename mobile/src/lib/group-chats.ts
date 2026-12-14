/**
 * Group chats, as on WhatsApp: every group you're in has a chat (group_messages), listed on Chats
 * beside your one-to-one chats, with its latest message and how many came in since you last read
 * it (group_members.last_read_at). Invites to groups wait at the top of Chats until you answer.
 * The database side already exists for the website; this is the app's half.
 */
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";
import type { Message, Person } from "./chats";

export type GroupChat = {
  id: string;
  name: string;
  image: string | null;
  isChat: boolean;
  joinedAt: string;
  last: { content: string; image_url: string | null; created_at: string; user_id: string; senderName: string | null } | null;
  unread: number;
  muted: boolean;
};

export type GroupInvite = { id: string; name: string; image: string | null; invitedBy: string | null; at: string };

export type GroupMessage = {
  id: string;
  group_id: string;
  user_id: string;
  content: string;
  image_url: string | null;
  created_at: string;
  reply_to: string | null;
  edited_at: string | null;
  forwarded: boolean | null;
  file: unknown;
  poll: unknown;
  _local?: string;
  _failed?: boolean;
};

export const groupChatsKey = (me: string | null) => ["group-chats", me];

type Row = Record<string, unknown>;

async function loadGroupChats(me: string): Promise<{ chats: GroupChat[]; invites: GroupInvite[] }> {
  const { data: memberships, error } = await supabase
    .from("group_members")
    .select("joined_at, last_read_at, muted_until, groups (*)")
    .eq("user_id", me);
  if (error) throw error;
  const mine = (
    (memberships ?? []) as unknown as { joined_at: string; last_read_at: string | null; muted_until: string | null; groups: Row | null }[]
  ).filter((m) => m.groups);
  const ids = mine.map((m) => m.groups!.id as string);
  const { data: recent } = ids.length
    ? await supabase
        .from("group_messages")
        .select("group_id, user_id, content, image_url, created_at")
        .in("group_id", ids)
        .order("created_at", { ascending: false })
        .limit(Math.min(1000, ids.length * 60))
    : { data: [] as never[] };
  const senders = [...new Set((recent ?? []).map((m) => m.user_id))];
  const { data: names } = senders.length
    ? await supabase.from("profiles").select("id, full_name").in("id", senders)
    : { data: [] as never[] };
  const nameOf = new Map((names ?? []).map((p) => [p.id, p.full_name]));
  const chats: GroupChat[] = mine.map((m) => {
    const g = m.groups!;
    const msgs = (recent ?? []).filter((r) => r.group_id === g.id);
    const since = m.last_read_at ?? m.joined_at;
    const last = msgs[0];
    return {
      id: g.id as string,
      name: (g.name as string) || "Group",
      image: (g.image_url as string | null) ?? null,
      isChat: !!g.is_chat,
      joinedAt: m.joined_at,
      last: last ? { ...last, senderName: nameOf.get(last.user_id) ?? null } : null,
      unread: msgs.filter((r) => r.user_id !== me && r.created_at > since).length,
      muted: !!m.muted_until && Date.parse(m.muted_until) > Date.now(),
    };
  });

  let invites: GroupInvite[] = [];
  const inv = await supabase
    .from("group_invites")
    .select("created_at, invited_by, groups (id, name, image_url)")
    .eq("user_id", me)
    .order("created_at", { ascending: false });
  if (!inv.error) {
    const rows = (inv.data ?? []) as unknown as { created_at: string; invited_by: string; groups: Row | null }[];
    const inviters = [...new Set(rows.map((r) => r.invited_by))];
    const { data: who } = inviters.length
      ? await supabase.from("profiles").select("id, full_name").in("id", inviters)
      : { data: [] as never[] };
    const whoOf = new Map((who ?? []).map((p) => [p.id, p.full_name]));
    invites = rows
      .filter((r) => r.groups)
      .map((r) => ({
        id: r.groups!.id as string,
        name: (r.groups!.name as string) || "Group",
        image: (r.groups!.image_url as string | null) ?? null,
        invitedBy: whoOf.get(r.invited_by) ?? null,
        at: r.created_at,
      }));
  }
  return { chats, invites };
}

/** Your groups as chats (without live updates of its own: Chats keeps them fresh). */
export function useGroupChatsData(me: string | null) {
  return useQuery({
    queryKey: groupChatsKey(me),
    enabled: !!me,
    queryFn: () => loadGroupChats(me!),
    staleTime: 15_000,
  });
}

/** Your groups as chats, kept fresh as messages, joins and invites come in. */
export function useGroupChats(me: string | null) {
  const qc = useQueryClient();
  const q = useGroupChatsData(me);
  useEffect(() => {
    if (!me) return;
    const refresh = () => qc.invalidateQueries({ queryKey: groupChatsKey(me) });
    const ch = supabase
      .channel(`native-group-chats-${me}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "group_messages" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `user_id=eq.${me}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_invites", filter: `user_id=eq.${me}` }, refresh)
      .subscribe();
    const app = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => {
      app.remove();
      supabase.removeChannel(ch);
    };
  }, [me, qc]);
  return q;
}

/** What a group chat says in the list: "Ada: see you there". */
export function groupPreview(g: GroupChat, me: string) {
  const l = g.last;
  if (!l) return g.isChat ? "Say hi to the group" : "No messages yet";
  const who = l.user_id === me ? "You" : (l.senderName ?? "Someone").split(" ")[0];
  const what =
    l.image_url && !l.content.trim() ? (/\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(l.image_url) ? "Video" : "Photo") : l.content || "Photo";
  return `${who}: ${what}`;
}

export const groupActivity = (g: GroupChat) => g.last?.created_at ?? g.joinedAt;

/** Reads a group's chat up to now (the count on Chats goes back to zero). */
export async function markGroupRead(qc: QueryClient, me: string, groupId: string) {
  qc.setQueryData<{ chats: GroupChat[]; invites: GroupInvite[] }>(groupChatsKey(me), (d) =>
    d ? { ...d, chats: d.chats.map((c) => (c.id === groupId ? { ...c, unread: 0 } : c)) } : d
  );
  const { error } = await supabase.rpc("mark_group_read", { _group: groupId } as never);
  if (error) {
    await supabase
      .from("group_members")
      .update({ last_read_at: new Date().toISOString() } as never)
      .eq("group_id", groupId)
      .eq("user_id", me);
  }
}

export async function answerInvite(groupId: string, accept: boolean) {
  const { error } = await supabase.rpc(accept ? "accept_group_invite" : "decline_group_invite", { _group: groupId } as never);
  if (error) throw error;
}

/** Makes a group chat: you as its admin, an invite for each friend picked. Returns its id. */
export async function createGroupChat(
  me: string,
  name: string,
  people: string[],
  photo?: () => Promise<string | null>
): Promise<{ id: string; failed: number }> {
  const { data: group, error } = await supabase
    .from("groups")
    .insert({ name, created_by: me, is_chat: true } as never)
    .select("id")
    .single();
  if (error || !group) throw error ?? new Error("Couldn't make the group.");
  const id = (group as { id: string }).id;
  await supabase.from("group_members").insert({ group_id: id, user_id: me, role: "admin" } as never);
  if (photo) {
    const url = await photo().catch(() => null);
    if (url)
      await supabase
        .from("groups")
        .update({ image_url: url } as never)
        .eq("id", id);
  }
  const results = await Promise.all(people.map((p) => supabase.rpc("add_group_member", { _group: id, _user: p } as never)));
  return { id, failed: results.filter((r) => r.error).length };
}

const PAGE = 50;

/** A group's messages, newest last, live; with the people who sent them. */
export function useGroupThread(groupId: string, me: string) {
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);

  const addPeople = useCallback(async (ids: string[]) => {
    const missing = ids.filter((id) => id && !people.has(id));
    if (!missing.length) return;
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name, avatar_url")
      .in("id", [...new Set(missing)]);
    if (data?.length) setPeople((m) => new Map([...m, ...data.map((p) => [p.id, p] as const)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchPage = useCallback(
    async (before?: string) => {
      let q = supabase.from("group_messages").select("*").eq("group_id", groupId).order("created_at", { ascending: false }).limit(PAGE);
      if (before) q = q.lt("created_at", before);
      const { data, error } = await q;
      if (error) throw error;
      const rows = ((data ?? []) as unknown as GroupMessage[]).reverse();
      const { data: hidden } = await supabase.from("hidden_group_messages").select("message_id").eq("user_id", me);
      const gone = new Set((hidden ?? []).map((h) => h.message_id));
      return rows.filter((m) => !gone.has(m.id));
    },
    [groupId, me]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchPage()
      .then((rows) => {
        if (!alive) return;
        setMessages((prev) => [...rows, ...prev.filter((m) => m._local)]);
        setMore(rows.length >= PAGE);
        addPeople(rows.map((m) => m.user_id));
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    const ch = supabase
      .channel(`native-group-thread-${groupId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "group_messages", filter: `group_id=eq.${groupId}` }, (payload) => {
        if (payload.eventType === "DELETE") {
          const old = payload.old as { id?: string };
          setMessages((prev) => prev.filter((m) => m.id !== old.id));
          return;
        }
        const m = payload.new as GroupMessage;
        addPeople([m.user_id]);
        setMessages((prev) => {
          if (payload.eventType === "UPDATE") return prev.map((x) => (x.id === m.id ? { ...x, ...m } : x));
          if (prev.some((x) => x.id === m.id)) return prev;
          // Your own message coming back takes its placeholder's place.
          const i = prev.findIndex((x) => x._local && x.user_id === m.user_id && x.content === m.content);
          if (i >= 0) {
            const next = [...prev];
            next[i] = m;
            return next;
          }
          return [...prev, m];
        });
      })
      .subscribe();
    // Back from the background: catch up on anything missed.
    const app = AppState.addEventListener("change", (s) => {
      if (s !== "active") return;
      fetchPage()
        .then((rows) =>
          setMessages((prev) => {
            const have = new Set(prev.map((m) => m.id));
            const added = rows.filter((m) => !have.has(m.id));
            return added.length
              ? [...prev.filter((m) => !m._local), ...added, ...prev.filter((m) => m._local)].sort((a, b) =>
                  a.created_at < b.created_at ? -1 : 1
                )
              : prev;
          })
        )
        .catch(() => {});
    });
    return () => {
      alive = false;
      app.remove();
      supabase.removeChannel(ch);
    };
  }, [groupId, fetchPage, addPeople]);

  const loadOlder = useCallback(async () => {
    if (!more || !messages.length) return;
    const rows = await fetchPage(messages[0].created_at).catch(() => []);
    setMore(rows.length >= PAGE);
    addPeople(rows.map((m) => m.user_id));
    setMessages((prev) => [...rows.filter((r) => !prev.some((p) => p.id === r.id)), ...prev]);
  }, [more, messages, fetchPage, addPeople]);

  /** Sends a message: it shows at once, and goes up with its photo or video first if it has one. */
  const send = useCallback(
    async (content: string, opts: { reply_to?: string | null; media?: string | null; upload?: () => Promise<string> } = {}) => {
      const local = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const draft: GroupMessage = {
        id: local,
        _local: local,
        group_id: groupId,
        user_id: me,
        content,
        image_url: opts.media ?? null,
        created_at: new Date().toISOString(),
        reply_to: opts.reply_to ?? null,
        edited_at: null,
        forwarded: false,
        file: null,
        poll: null,
      };
      setMessages((prev) => [...prev, draft]);
      try {
        const image_url = opts.upload ? await opts.upload() : null;
        const { data, error } = await supabase
          .from("group_messages")
          .insert({ group_id: groupId, user_id: me, content, image_url, reply_to: opts.reply_to ?? null } as never)
          .select()
          .single();
        if (error) throw error;
        const saved = data as unknown as GroupMessage;
        setMessages((prev) =>
          prev.some((x) => x.id === saved.id) ? prev.filter((x) => x.id !== local) : prev.map((x) => (x.id === local ? saved : x))
        );
      } catch (e) {
        setMessages((prev) => prev.map((x) => (x.id === local ? { ...x, _failed: true } : x)));
        throw e;
      }
    },
    [groupId, me]
  );

  const remove = useCallback(
    async (id: string, forEveryone: boolean) => {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      const { error } = forEveryone
        ? await supabase.from("group_messages").delete().eq("id", id)
        : await supabase.from("hidden_group_messages").insert({ user_id: me, message_id: id } as never);
      if (error) throw error;
    },
    [me]
  );

  return { messages, people, loading, more, loadOlder, send, remove, setMessages };
}

/** A group message in the shape the chat bubbles draw. */
export function asBubble(m: GroupMessage): Message {
  return {
    id: m.id,
    _local: m._local,
    _failed: m._failed,
    sender_id: m.user_id,
    receiver_id: m.group_id,
    content: m.content,
    image_url: m.image_url,
    reply_to: m.reply_to,
    created_at: m.created_at,
    read: false,
    read_at: null,
    delivered_at: null,
    deleted_at: null,
    edited: !!m.edited_at,
    expires_at: null,
    forwarded: !!m.forwarded,
    file: (m.file as Message["file"]) ?? null,
    poll: (m.poll as Message["poll"]) ?? null,
    event: null,
    quote: null,
    view_once: false,
    view_once_opened_at: null,
  } as Message;
}

/** A steady colour for each person's name in a group, as WhatsApp does (clay, ochre, olive…). */
const NAME_COLOURS = ["#C2643A", "#A07C1E", "#6A8A35", "#2F8A80", "#4A6CA8", "#8C5596", "#B04A62", "#7A6A58"];
export function nameColour(userId: string) {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) >>> 0;
  return NAME_COLOURS[h % NAME_COLOURS.length];
}
