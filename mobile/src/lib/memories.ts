/**
 * On this day: your own posts from this date in earlier years. Only what you posted yourself,
 * so nothing of anyone else's comes back to you. Memories you hide stay hidden.
 */
import { useQuery } from "@tanstack/react-query";
import { fetchPostsByIds, type Post } from "./feed";
import { getPrefs } from "./prefs";
import { supabase } from "./supabase";

type Stamp = { id: string; at: Date };

let stamps: { me: string; at: number; list: Stamp[] } | null = null;

/** When each of your posts was made (just the ids and times, so it's small), kept for an hour. */
export async function myPostStamps(me: string): Promise<Stamp[]> {
  if (stamps && stamps.me === me && Date.now() - stamps.at < 60 * 60_000) return stamps.list;
  const { data, error } = await supabase
    .from("posts")
    .select("id, created_at")
    .eq("user_id", me)
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) throw error;
  const list = (data ?? []).filter((r) => r.created_at).map((r) => ({ id: r.id, at: new Date(r.created_at!) }));
  stamps = { me, at: Date.now(), list };
  return list;
}

/** Ids of your posts from this month and day in earlier years, newest year first. */
export function memoryIdsOn(list: Stamp[], day: Date) {
  const hidden = new Set(getPrefs().hiddenMemories);
  return list
    .filter(
      (s) =>
        s.at.getMonth() === day.getMonth() &&
        s.at.getDate() === day.getDate() &&
        s.at.getFullYear() < day.getFullYear() &&
        !hidden.has(s.id)
    )
    .map((s) => s.id);
}

export type Memory = { years: number; post: Post };

export async function fetchMemories(me: string, day = new Date()): Promise<Memory[]> {
  const ids = memoryIdsOn(await myPostStamps(me), day);
  const posts = await fetchPostsByIds(ids, me);
  return posts.map((post) => ({ post, years: day.getFullYear() - new Date(post.created_at).getFullYear() }));
}

const todayKey = () => new Date().toDateString();

export function useMemories(me: string | null) {
  return useQuery({
    queryKey: ["memories", me, todayKey()],
    enabled: !!me,
    staleTime: 60 * 60_000,
    queryFn: () => fetchMemories(me!),
  });
}

export const yearsAgo = (n: number) => (n === 1 ? "1 year ago" : `${n} years ago`);
