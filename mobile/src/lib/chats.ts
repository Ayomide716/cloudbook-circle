/**
 * One-to-one chats, on the same messages table and live updates as the web app: the chat list,
 * a conversation (newest 50, older on scroll), sending words and photos, read ticks and
 * "typing…" (presence in a room per pair, plus a small inbox channel for the list).
 */
import { rememberLocalVideo } from "./local-videos";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Database } from "@webtypes/supabase";
import { getPrefs } from "./prefs";
import { playSound } from "./sounds";
import { sharedOf } from "./shared-links";
import { isNetworkError, isOnline, queueMessage, queuedFor, type QueuedMessage } from "./outbox";
import { isOnline as isPresent } from "./presence";
import { supabase } from "./supabase";

/** What a view-once message carries. The photo marker is the web app's, so both read it. */
export type ViewOnceKind = "photo" | "video" | "voice" | "text";
export const VIEW_ONCE_MARK: Record<ViewOnceKind, string> = {
  photo: "[view-once]",
  video: "[view-once:video]",
  voice: "[view-once:voice]",
  text: "[view-once:text]",
};
export function viewOnceKind(m: { content?: string | null; view_once?: boolean | null }): ViewOnceKind | null {
  const c = m.content ?? "";
  if (c === VIEW_ONCE_MARK.video) return "video";
  if (c === VIEW_ONCE_MARK.voice) return "voice";
  if (c === VIEW_ONCE_MARK.text) return "text";
  if (c === VIEW_ONCE_MARK.photo || m.view_once) return "photo";
  return null;
}

/** Opens a view-once message you received: its link (or its words), once. Null if it was opened already. */
export async function openViewOnce(id: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("open_view_once", { _message: id });
  if (error) throw error;
  return data ?? null;
}

/** Several sends in one tick (an album) each need their own stand-in id. */
let localSeq = 0;

/**
 * Messages still sending, per chat, kept outside the screen: leave a chat while a video uploads
 * and come back, and it's still there with its progress, not gone until it lands.
 */
const sending = new Map<string, Message[]>();
const pairOf = (me: string, other: string) => `${me}:${other}`;
function keepSending(me: string, other: string, m: Message) {
  const k = pairOf(me, other);
  sending.set(k, [...(sending.get(k) ?? []).filter((x) => x.id !== m.id), m]);
}
function doneSending(me: string, other: string, id: string) {
  const k = pairOf(me, other);
  const left = (sending.get(k) ?? []).filter((x) => x.id !== id);
  if (left.length) sending.set(k, left);
  else sending.delete(k);
}

export type Message = Database["public"]["Tables"]["messages"]["Row"] & {
  _local?: string;
  _failed?: boolean;
  /** Made with no signal: waiting in the outbox to go once Ember is back online. */
  _queued?: boolean;
  /** The placeholder's id, kept once the saved message replaces it, so its bubble isn't redrawn. */
  _key?: string;
};
export type Person = { id: string; full_name: string | null; avatar_url: string | null };
export type Conversation = { person: Person; last: Message; unread: number; online?: boolean };

const between = (me: string, other: string) =>
  `and(sender_id.eq.${me},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${me})`;

/** What a message says in the chat list. */
export function preview(m: Message, me: string) {
  const who = m.sender_id === me ? "You: " : "";
  if (m.deleted_at) return "This message was deleted";
  if (m.content?.startsWith("[sticker]:")) return `${who}Sticker`;
  if (m.content === "GIF") return `${who}GIF`;
  if (m.image_url && /\.(webm|m4a|ogg|mp3|aac)(\?|$)/i.test(m.image_url)) return `${who}Voice message`;
  if (m.image_url && !m.content.trim()) return `${who}Photo`;
  if (m.file) return `${who}File`;
  const shared = sharedOf(m.content);
  if (shared)
    return `${who}${shared.note || (shared.kind === "post" ? "Shared a post" : shared.kind === "reel" ? "Shared a reel" : "Shared a video")}`;
  return who + (m.content || "Photo");
}

export function useConversations(me: string | null) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["chats", me],
    enabled: !!me,
    queryFn: async (): Promise<Conversation[]> => {
      const latest = new Map<string, Message>();
      const unread = new Map<string, number>();
      // Every conversation, however old, from the database (Update 23's SQL). Before that's run:
      // worked out from your last 1,000 messages, as before.
      const rpc = await supabase.rpc("my_conversations" as never);
      const rows = rpc.data as { other_id: string; last_id: string; unread: number }[] | null;
      if (!rpc.error && rows) {
        const lasts: Message[] = [];
        for (let i = 0; i < rows.length; i += 150) {
          const { data, error } = await supabase
            .from("messages")
            .select("*")
            .in(
              "id",
              rows.slice(i, i + 150).map((r) => r.last_id)
            );
          if (error) throw error;
          lasts.push(...((data ?? []) as Message[]));
        }
        const byId = new Map(lasts.map((m) => [m.id, m]));
        const time = (m: Message) => Date.parse(m.created_at ?? "") || 0;
        for (const r of [...rows].sort((x, y) => time(byId.get(y.last_id)!) - time(byId.get(x.last_id)!))) {
          const m = byId.get(r.last_id);
          if (!m) continue;
          latest.set(r.other_id, m);
          if (r.unread) unread.set(r.other_id, r.unread);
        }
      } else {
        const { data, error } = await supabase
          .from("messages")
          .select("*")
          .or(`sender_id.eq.${me},receiver_id.eq.${me}`)
          .order("created_at", { ascending: false })
          .limit(1000);
        if (error) throw error;
        for (const m of data ?? []) {
          const other = m.sender_id === me ? m.receiver_id : m.sender_id;
          if (!latest.has(other)) latest.set(other, m);
          if (m.receiver_id === me && m.sender_id !== me && !m.read) unread.set(other, (unread.get(other) ?? 0) + 1);
        }
      }
      const ids = [...latest.keys()];
      const [{ data: people }, { data: statuses }] = ids.length
        ? await Promise.all([
            supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids),
            supabase.from("user_status").select("user_id, is_online, last_seen").in("user_id", ids),
          ])
        : [{ data: [] }, { data: [] }];
      const online = new Set((statuses ?? []).filter((st) => isPresent(st)).map((st) => st.user_id));
      const byId = new Map((people ?? []).map((p) => [p.id, p]));
      return ids.flatMap((id) => {
        const p = byId.get(id);
        if (!p) return [];
        const self = id === me;
        return [
          {
            person: self ? { ...p, full_name: `${p.full_name || "You"} (You)` } : p,
            last: latest.get(id)!,
            unread: self ? 0 : (unread.get(id) ?? 0),
            online: !self && online.has(id),
          },
        ];
      });
    },
  });
  // Any new or changed message refreshes the list (a few close together make one refresh).
  useEffect(() => {
    if (!me) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ch = supabase
      .channel("native-chat-list")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        clearTimeout(t);
        t = setTimeout(() => qc.invalidateQueries({ queryKey: ["chats", me] }), 250);
      })
      .subscribe();
    return () => {
      clearTimeout(t);
      supabase.removeChannel(ch);
    };
  }, [me, qc]);
  return q;
}

export function usePerson(id: string) {
  return useQuery({
    queryKey: ["person", id],
    queryFn: async () => {
      const [{ data: p }, { data: status }] = await Promise.all([
        supabase.from("profiles").select("id, full_name, avatar_url").eq("id", id).maybeSingle(),
        supabase.from("user_status").select("is_online, last_seen").eq("user_id", id).maybeSingle(),
      ]);
      return { person: p as Person | null, status };
    },
    refetchInterval: 60_000,
  });
}

const PAGE = 50;

/** A conversation, oldest first, kept live. */
/** The last messages of each chat are kept on the phone, so a chat opens at once with what you saw last. */
const THREAD_KEEP = 40;
const threadKey = (me: string, other: string) => ["thread", me, other];

/** Fetches the newest messages of a few chats ahead of time, so the first open is instant too. */
export async function prefetchThreads(qc: ReturnType<typeof useQueryClient>, me: string, others: string[]) {
  for (const other of others) {
    if (qc.getQueryData(threadKey(me, other))) continue;
    const { data } = await supabase
      .from("messages")
      .select("*")
      .or(between(me, other))
      .order("created_at", { ascending: false })
      .limit(THREAD_KEEP);
    if (data && !qc.getQueryData(threadKey(me, other))) qc.setQueryData(threadKey(me, other), (data as Message[]).reverse());
  }
}

/**
 * One listener for all your chats while Ember is open, as WhatsApp does: a new message (or an
 * edit, a read tick) goes straight into that chat's copy on the phone, even with the chat
 * closed, so it's already there when you open it instead of a second later. A chat with no copy
 * yet gets one (its newest messages) the first time something arrives in it.
 */
/**
 * Tells senders their messages reached this phone (their two grey ticks). Calls while one is on
 * its way fold into one more after it. Before the database has the function it fails quietly.
 */
let delivering: Promise<unknown> | null = null;
let deliverAgain = false;
export function markDelivered() {
  if (delivering) {
    deliverAgain = true;
    return;
  }
  delivering = Promise.resolve(supabase.rpc("mark_messages_delivered" as never)).finally(() => {
    delivering = null;
    if (deliverAgain) {
      deliverAgain = false;
      markDelivered();
    }
  });
}

export function useChatsLive(me: string | null) {
  const qc = useQueryClient();
  // Delivered: when Ember opens, comes back on screen, and when a message arrives.
  useEffect(() => {
    if (!me) return;
    markDelivered();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") markDelivered();
    });
    return () => sub.remove();
  }, [me]);
  useEffect(() => {
    if (!me) return;
    const put = (m: Message) => {
      if (m.receiver_id === me) qc.invalidateQueries({ queryKey: ["unread-messages", me] });
      if (m.receiver_id === me && !m.delivered_at) markDelivered();
      const other = m.sender_id === me ? m.receiver_id : m.receiver_id === me ? m.sender_id : null;
      if (!other) return;
      const key = threadKey(me, other);
      const have = qc.getQueryData<Message[]>(key);
      if (!have) {
        prefetchThreads(qc, me, [other]).catch(() => {});
        return;
      }
      const at = have.findIndex((x) => x.id === m.id);
      const next = at >= 0 ? have.map((x) => (x.id === m.id ? { ...x, ...m } : x)) : [...have, m].slice(-THREAD_KEEP);
      qc.setQueryData(key, next);
    };
    const ch = supabase
      .channel(`native-chats-live-${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${me}` }, (p) =>
        put(p.new as Message)
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `receiver_id=eq.${me}` }, (p) =>
        put(p.new as Message)
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `sender_id=eq.${me}` }, (p) =>
        put(p.new as Message)
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, qc]);
}

const queuedAsMessage = (q: QueuedMessage): Message =>
  ({
    id: q.id,
    _local: q.id,
    _queued: true,
    sender_id: q.me,
    receiver_id: q.other,
    content: q.content,
    image_url: null,
    reply_to: q.reply_to,
    created_at: q.created_at,
    read: false,
    read_at: null,
    delivered_at: null,
    deleted_at: null,
    edited: false,
    expires_at: null,
    forwarded: false,
    file: null,
    poll: null,
    event: null,
    quote: null,
    view_once: false,
    view_once_opened_at: null,
  }) as Message;

export function useThread(me: string, other: string) {
  const qc = useQueryClient();
  const [messages, setMessages] = useState<Message[]>(() => [
    ...(qc.getQueryData<Message[]>(threadKey(me, other)) ?? []),
    ...(sending.get(pairOf(me, other)) ?? []),
    ...queuedFor(me, other).map(queuedAsMessage),
  ]);
  const [loading, setLoading] = useState(() => !qc.getQueryData(threadKey(me, other)));
  const [more, setMore] = useState(true);
  /** The server's copy has come in (the cached one shows first). */
  const [fresh, setFresh] = useState(false);
  const loadingOlder = useRef(false);
  const fetched = useRef(false);

  // Keep the newest messages for next time (not ones still sending).
  useEffect(() => {
    if (loading) return;
    const t = setTimeout(() => {
      qc.setQueryData(threadKey(me, other), messages.filter((m) => !m._local).slice(-THREAD_KEEP));
    }, 400);
    return () => clearTimeout(t);
  }, [qc, me, other, messages, loading]);

  const markRead = useCallback(async () => {
    await supabase.from("messages").update({ read: true }).eq("sender_id", other).eq("receiver_id", me).eq("read", false);
    qc.invalidateQueries({ queryKey: ["unread-messages", me] });
  }, [qc, me, other]);

  useEffect(() => {
    let alive = true;
    if (!qc.getQueryData(threadKey(me, other))) setLoading(true);
    supabase
      .from("messages")
      .select("*")
      .or(between(me, other))
      .order("created_at", { ascending: false })
      .limit(PAGE)
      .then(({ data }) => {
        if (!alive) return;
        fetched.current = true;
        const fresh = (data ?? []).reverse() as Message[];
        // Anything you started sending while this loaded stays at the bottom.
        setMessages((prev) => {
          const local = prev.filter((m) => m._local);
          const waiting = queuedFor(me, other)
            .filter((q) => !local.some((m) => m.id === q.id))
            .map(queuedAsMessage);
          return [...fresh, ...local, ...waiting];
        });
        setMore((data ?? []).length >= PAGE);
        setLoading(false);
        setFresh(true);
        markRead();
      });
    const ch = supabase
      .channel(`native-thread-${[me, other].sort().join("-")}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        const m = payload.new as Message;
        if (!m?.id) return;
        const ours = (m.sender_id === me && m.receiver_id === other) || (m.sender_id === other && m.receiver_id === me);
        if (!ours) return;
        if (payload.eventType === "UPDATE") return setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        if (payload.eventType === "INSERT") {
          setMessages((prev) => {
            if (prev.some((x) => x.id === m.id)) return prev;
            // Your own message coming back takes its placeholder's place.
            const i = prev.findIndex(
              (x) => x._local && x.sender_id === m.sender_id && x.content === m.content && !!x.image_url === !!m.image_url
            );
            if (i >= 0) {
              const next = [...prev];
              next[i] = { ...m, _local: undefined, _key: prev[i]._local };
              return next;
            }
            return [...prev, m];
          });
          if (m.sender_id === other) {
            // Read only if you're looking: with the phone locked or Ember in the background it
            // waits until you come back (below).
            if (AppState.currentState === "active") {
              playSound("receive");
              supabase
                .from("messages")
                .update({ read: true })
                .eq("id", m.id)
                .then(() => {});
            }
          }
        }
      })
      .subscribe();
    return () => {
      alive = false;
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other, markRead]);

  // Coming back to an open chat (the phone slept, or Ember was in the background): messages that
  // came in meanwhile are fetched, changes to the ones shown are taken in, and what you can now
  // see is marked read.
  useEffect(() => {
    const at = (m: Message) => Date.parse(m.created_at ?? "") || 0;
    const catchUp = async () => {
      if (!fetched.current) return;
      const { data } = await supabase.from("messages").select("*").or(between(me, other)).order("created_at", { ascending: false }).limit(PAGE);
      if (data) {
        const fresh = (data as Message[]).reverse();
        setMessages((prev) => {
          const byId = new Map(fresh.map((m) => [m.id, m]));
          let next = prev.map((x) => (byId.has(x.id) ? { ...x, ...byId.get(x.id)! } : x));
          const have = new Set(prev.map((x) => x.id));
          const added: Message[] = [];
          for (const m of fresh) {
            if (have.has(m.id)) continue;
            // Your own message that landed while the connection was down takes its placeholder's place.
            const i = next.findIndex((x) => x._local && x.sender_id === m.sender_id && x.content === m.content);
            if (i >= 0) next[i] = { ...m, _local: undefined, _key: next[i]._local };
            else added.push(m);
          }
          if (!added.length) return next;
          const local = next.filter((x) => x._local);
          next = [...next.filter((x) => !x._local), ...added].sort((x, y) => at(x) - at(y));
          return [...next, ...local];
        });
      }
      markRead();
    };
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") catchUp();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other, markRead]);

  const loadOlder = useCallback(async () => {
    if (!fetched.current || !more || loadingOlder.current || !messages.length) return;
    loadingOlder.current = true;
    const { data } = await supabase
      .from("messages")
      .select("*")
      .or(between(me, other))
      .lt("created_at", messages[0].created_at ?? new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(PAGE);
    setMessages((prev) => [...(data ?? []).reverse(), ...prev]);
    setMore((data ?? []).length >= PAGE);
    loadingOlder.current = false;
  }, [me, other, messages, more]);

  /**
   * Shows the message at once, then saves it; a failed one stays with a retry mark.
   * A view-once message carries no picture or words of its own: those are kept apart (in
   * view_once_media) and handed over once, to the receiver, by open_view_once.
   */
  // What each message being sent needs to be sent again, so Retry re-sends a document or a
  // photo with its file, not just its words.
  const jobs = useRef(new Map<string, { fields: Parameters<typeof send>[0]; upload?: () => Promise<string> }>());
  const send = useCallback(
    async (
      fields: {
        content: string;
        image_url?: string | null;
        reply_to?: string | null;
        viewOnce?: ViewOnceKind;
        /** A document, as the web sends it: its address goes in messages.file, not image_url. */
        file?: { name: string; size: number; type: string; localUri: string };
        /** A poll (messages.poll, as the web sends it). */
        poll?: { question: string; options: string[]; multiple: boolean };
      },
      upload?: () => Promise<string>,
      /** Wait for this before saving, so photos sent together keep their order. */
      after?: Promise<unknown>
    ) => {
      const local = `temp-${Date.now()}-${++localSeq}`;
      jobs.current.set(local, { fields, upload });
      const once = fields.viewOnce;
      const content = once ? VIEW_ONCE_MARK[once] : fields.content;
      const draft: Message = {
        id: local,
        _local: local,
        sender_id: me,
        receiver_id: other,
        content,
        image_url: once ? null : (fields.image_url ?? null),
        reply_to: fields.reply_to ?? null,
        created_at: new Date().toISOString(),
        read: false,
        read_at: null,
        delivered_at: null,
        deleted_at: null,
        edited: false,
        expires_at: null,
        forwarded: false,
        file: fields.file ? { name: fields.file.name, size: fields.file.size, type: fields.file.type, url: fields.file.localUri } : null,
        poll: fields.poll ?? null,
        event: null,
        quote: null,
        view_once: !!once,
        view_once_opened_at: null,
      };
      setMessages((prev) => [...prev, draft]);
      keepSending(me, other, draft);
      // Words alone can wait for a connection; photos, files and view-once need one now.
      const plain = !upload && !once && !fields.file && !fields.poll && !fields.image_url;
      const waitForSignal = async () => {
        await queueMessage({ id: local, me, other, content, reply_to: fields.reply_to ?? null, created_at: draft.created_at! });
        jobs.current.delete(local);
        doneSending(me, other, local);
        setMessages((prev) => prev.map((x) => (x.id === local ? { ...x, _queued: true } : x)));
      };
      if (plain && !(await isOnline())) return waitForSignal();
      try {
        const image_url = upload ? await upload() : (fields.image_url ?? null);
        if (after) await after.catch(() => {});
        const { data, error } = await supabase
          .from("messages")
          .insert({
            sender_id: me,
            receiver_id: other,
            content,
            image_url: once || fields.file ? null : image_url,
            reply_to: fields.reply_to ?? null,
            ...(once ? { view_once: true } : {}),
            ...(fields.poll ? { poll: fields.poll } : {}),
            ...(fields.file && image_url
              ? { file: { name: fields.file.name, size: fields.file.size, type: fields.file.type, url: image_url } }
              : {}),
          })
          .select()
          .single();
        if (error) throw error;
        if (once) {
          const kept = once === "text" ? fields.content : image_url;
          const { error: keepError } = await supabase.from("view_once_media").insert({ message_id: data.id, url: kept ?? "" });
          if (keepError) {
            // Without what it carries the message is empty: take it back.
            await supabase.from("messages").update({ deleted_at: new Date().toISOString() }).eq("id", data.id);
            throw keepError;
          }
        }
        playSound("send");
        if (upload && image_url && fields.image_url && /\.(mp4|mov|m4v|webm|3gp)(\?|$)/i.test(image_url)) rememberLocalVideo(image_url, fields.image_url);
        jobs.current.delete(local);
        doneSending(me, other, local);
        setMessages((prev) =>
          prev.some((x) => x.id === data.id)
            ? prev.filter((x) => x.id !== local)
            : prev.map((x) => (x.id === local ? { ...data, _key: local } : x))
        );
      } catch (e) {
        if (plain && isNetworkError(e)) return waitForSignal();
        doneSending(me, other, local);
        setMessages((prev) => prev.map((x) => (x.id === local ? { ...x, _failed: true } : x)));
        throw new Error("Couldn't send. Check your connection and try again.");
      }
    },
    [me, other]
  );

  /** Deletes for everyone, all at once (an album goes in one go). */
  const remove = useCallback(async (ids: string | string[]) => {
    const list = Array.isArray(ids) ? ids : [ids];
    const at = new Date().toISOString();
    setMessages((prev) => prev.map((x) => (list.includes(x.id) ? { ...x, deleted_at: at } : x)));
    const { error } = await supabase.from("messages").update({ deleted_at: at }).in("id", list);
    if (error) throw error;
  }, []);

  /** Sends a failed message again, file and all. False when this message wasn't sent from here. */
  const retry = useCallback(
    (localId: string) => {
      const job = jobs.current.get(localId);
      if (!job) return false;
      jobs.current.delete(localId);
      setMessages((prev) => prev.filter((x) => x.id !== localId));
      send(job.fields, job.upload).catch(() => {});
      return true;
    },
    [send]
  );

  return { messages, setMessages, loading, fresh, more, loadOlder, send, remove, retry };
}

export type ChatActivity = "typing" | "recording" | "choosing";

/**
 * "typing…", "recording audio…", "choosing a photo…", as on WhatsApp. Sent as a quick broadcast
 * in this pair's room (and kept fresh every few seconds while it lasts, so it never sticks if a
 * phone goes quiet), plus presence in the same room for the web, and a note to their inbox for
 * the chat list.
 */
export function useTyping(me: string, other: string) {
  const [theirs, setTheirs] = useState<{ kind: ChatActivity; until: number } | null>(null);
  const [presenceTyping, setPresenceTyping] = useState<ChatActivity | null>(null);
  const room = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const inbox = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const mine = useRef<ChatActivity | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  useEffect(() => {
    const ch = supabase.channel(`typing-${[me, other].sort().join("-")}`);
    room.current = ch;
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState() as Record<string, { userId?: string; isTyping?: boolean; isRecording?: boolean }[]>;
      // Recording a voice note counts as recording, not typing.
      const theirsNow = Object.values(state).flat().filter((p) => p.userId === other);
      setPresenceTyping(
        theirsNow.some((p) => p.isRecording) ? "recording" : theirsNow.some((p) => p.isTyping) ? "typing" : null
      );
    })
      .on("broadcast", { event: "activity" }, ({ payload }) => {
        const p = payload as { from?: string; kind?: ChatActivity | null; ttl?: number };
        if (p.from !== other) return;
        setTheirs(p.kind ? { kind: p.kind, until: Date.now() + Math.min(130_000, p.ttl ?? 6000) } : null);
      })
      .subscribe((s) => {
        if (s === "SUBSCRIBED") ch.track({ userId: me, isTyping: false });
      });
    inbox.current = supabase.channel(`inbox-${other}`);
    inbox.current.subscribe();
    // What they're doing ends by itself if no fresh word comes (a phone that lost signal).
    const sweep = setInterval(() => setTheirs((t) => (t && t.until < Date.now() ? null : t)), 1000);
    return () => {
      clearTimeout(timer.current);
      clearInterval(refresh.current);
      clearInterval(sweep);
      supabase.removeChannel(ch);
      if (inbox.current) supabase.removeChannel(inbox.current);
    };
  }, [me, other]);

  const send = (kind: ChatActivity | null, ttl: number) => {
    room.current?.send({ type: "broadcast", event: "activity", payload: { from: me, kind, ttl } });
  };
  /** Says what you're doing (or null when you stop), repeated while it lasts. */
  const setActivity = (kind: ChatActivity | null, ttl = 6000) => {
    // "Show when you're typing" off: nothing goes out.
    if (kind && !getPrefs().typingIndicator) return;
    if (mine.current === kind) return;
    mine.current = kind;
    clearInterval(refresh.current);
    send(kind, ttl);
    room.current?.track({ userId: me, isTyping: kind === "typing", isRecording: kind === "recording" });
    inbox.current?.send({ type: "broadcast", event: "typing", payload: { from: me, typing: kind !== null, kind } });
    if (kind) refresh.current = setInterval(() => send(kind, ttl), Math.min(4000, ttl / 2));
  };
  /** Call on every keystroke: it sends only when typing starts and when it stops. */
  const onType = () => {
    if (mine.current && mine.current !== "typing") return;
    setActivity("typing");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActivity(null), 2500);
  };
  const stop = () => {
    clearTimeout(timer.current);
    if (mine.current === "typing") setActivity(null);
  };
  const theyDo: ChatActivity | null = theirs?.kind ?? presenceTyping;
  return { theyType: theyDo !== null, theyDo, onType, stop, setActivity };
}

/** Who's typing to you, for "typing…" in the chat list. */
export function useInboxTyping(me: string | null) {
  const [from, setFrom] = useState<Record<string, { at: number; kind: ChatActivity }>>({});
  useEffect(() => {
    if (!me) return;
    const ch = supabase
      .channel(`inbox-${me}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const p = payload as { from?: string; typing?: boolean; kind?: ChatActivity | null };
        if (!p.from || p.from === me) return;
        setFrom((m) => {
          const n = { ...m };
          if (p.typing) n[p.from!] = { at: Date.now(), kind: p.kind ?? "typing" };
          else delete n[p.from!];
          return n;
        });
      })
      .subscribe();
    const sweep = setInterval(() => setFrom((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => Date.now() - v.at < 6000))), 2000);
    return () => {
      clearInterval(sweep);
      supabase.removeChannel(ch);
    };
  }, [me]);
  return from;
}

/** Your friends, for starting a new chat. */
export function useFriends(me: string | null) {
  return useQuery({
    queryKey: ["friends", me],
    enabled: !!me,
    queryFn: async (): Promise<Person[]> => {
      const { data } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .or(`user_id.eq.${me},friend_id.eq.${me}`)
        .eq("status", "accepted");
      const ids = [...new Set((data ?? []).map((f) => (f.user_id === me ? f.friend_id : f.user_id)))];
      if (!ids.length) return [];
      const { data: people } = await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids).order("full_name");
      return people ?? [];
    },
  });
}
