/**
 * The outbox: messages and posts made with no signal wait on this phone and go out by themselves
 * once Ember is back online (when the connection returns, when Ember comes to the front, and
 * every half minute while anything waits).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Network from "expo-network";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { queryClient } from "./query";
import { supabase } from "./supabase";

export type QueuedMessage = {
  kind: "message";
  id: string;
  me: string;
  other: string;
  content: string;
  reply_to: string | null;
  created_at: string;
};
export type QueuedPost = {
  kind: "post";
  id: string;
  me: string;
  /** The row to insert, as the composer would have sent it. */
  row: Record<string, unknown>;
  tagged: string[];
  created_at: string;
};
export type Queued = QueuedMessage | QueuedPost;

const KEY = "ember.outbox.v1";
let items: Queued[] = [];
const ready = AsyncStorage.getItem(KEY)
  .then((raw) => {
    items = raw ? (JSON.parse(raw) as Queued[]) : [];
  })
  .catch(() => {})
  .finally(() => {
    emit();
    if (items.length) flush();
  });
const listeners = new Set<() => void>();
function emit() {
  listeners.forEach((l) => l());
}
async function store(next: Queued[]) {
  items = next;
  emit();
  await AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export function useOutbox(): Queued[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items
  );
}

/** Whether the phone has a connection right now (true when it can't tell). */
export async function isOnline() {
  try {
    const s = await Network.getNetworkStateAsync();
    return s.isConnected !== false && s.isInternetReachable !== false;
  } catch {
    return true;
  }
}

/** An error that came from having no connection, not from Ember saying no. */
export function isNetworkError(e: unknown) {
  const text = String((e as { message?: string })?.message ?? e ?? "");
  return /network request failed|failed to fetch|network|timed? ?out|load failed|aborted/i.test(text);
}

/** Messages waiting to go to this person, as they'd show in the chat. */
export function queuedFor(me: string, other: string): QueuedMessage[] {
  return items.filter((x): x is QueuedMessage => x.kind === "message" && x.me === me && x.other === other);
}

export async function queueMessage(m: Omit<QueuedMessage, "kind">) {
  await ready;
  await store([...items.filter((x) => x.id !== m.id), { kind: "message", ...m }]);
  schedule();
}

export async function queuePost(p: Omit<QueuedPost, "kind" | "id" | "created_at">) {
  await ready;
  const id = `post-${Date.now()}`;
  await store([...items, { kind: "post", id, created_at: new Date().toISOString(), ...p }]);
  schedule();
}

export async function dropQueued(id: string) {
  await ready;
  await store(items.filter((x) => x.id !== id));
}

let flushing = false;
/** Sends what's waiting, oldest first; stops at the first sign the connection is still down. */
export async function flush() {
  await ready;
  if (flushing || !items.length) return;
  if (!(await isOnline())) return;
  const { data } = await supabase.auth.getSession();
  const me = data.session?.user.id;
  if (!me) return;
  flushing = true;
  try {
    for (const it of [...items]) {
      // Only what this account made; another account's waits for it.
      if (it.me !== me) continue;
      try {
        if (it.kind === "message") {
          const { error } = await supabase
            .from("messages")
            .insert({ sender_id: me, receiver_id: it.other, content: it.content, reply_to: it.reply_to });
          if (error) throw error;
        } else {
          const { data: rows, error } = await supabase.from("posts").insert(it.row as never).select("id");
          if (error) throw error;
          const post = (rows as { id: string }[] | null)?.[0];
          if (post && it.tagged.length) {
            await supabase.from("post_tags").insert(it.tagged.map((id) => ({ post_id: post.id, user_id: id })));
          }
          queryClient.invalidateQueries({ queryKey: ["feed"] });
        }
        await store(items.filter((x) => x.id !== it.id));
      } catch (e) {
        if (isNetworkError(e)) break;
        // Refused for good (blocked, held, gone): it won't go, so it leaves the queue.
        await store(items.filter((x) => x.id !== it.id));
      }
    }
  } finally {
    flushing = false;
  }
  if (items.some((x) => x.me === me)) schedule();
}

let timer: ReturnType<typeof setTimeout> | null = null;
function schedule() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 30_000);
}

// Back online, or back in front: try at once.
try {
  Network.addNetworkStateListener((s) => {
    if (s.isConnected && s.isInternetReachable !== false) flush();
  });
} catch {
  // No network events on this phone; the timer and app state still cover it.
}
AppState.addEventListener("change", (s) => {
  if (s === "active") flush();
});
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN") setTimeout(flush, 1500);
});
