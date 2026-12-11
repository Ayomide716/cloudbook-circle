/** Reels: the same table, likes and comments as the web app. For you is everyone's, newest first. */
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { supabase } from "./supabase";

const PAGE = 6;
const SELECT =
  "id, video_url, thumbnail_url, caption, created_at, user_id, profiles (full_name, avatar_url), reel_likes (user_id), reel_comments (id)";

export type ReelFeed = "foryou" | "friends";
export type Reel = {
  id: string;
  video: string;
  thumbnail: string | null;
  caption: string;
  createdAt: string;
  author: { id: string; name: string; avatar: string | null };
  likes: number;
  liked: boolean;
  comments: number;
};

type Row = {
  id: string;
  video_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  created_at: string;
  user_id: string;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
  reel_likes: { user_id: string }[];
  reel_comments: { id: string }[];
};

async function friendIds(me: string) {
  const { data } = await supabase
    .from("friendships")
    .select("user_id, friend_id")
    .or(`user_id.eq.${me},friend_id.eq.${me}`)
    .eq("status", "accepted");
  return (data ?? []).map((f) => (f.user_id === me ? f.friend_id : f.user_id));
}

export function useReels(me: string | null, feed: ReelFeed) {
  return useInfiniteQuery({
    queryKey: ["reels", feed, me],
    enabled: !!me,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      let q = supabase.from("reels").select(SELECT).order("created_at", { ascending: false }).limit(PAGE);
      if (pageParam) q = q.lt("created_at", pageParam);
      if (feed === "friends") {
        const ids = await friendIds(me!);
        if (!ids.length) return [] as Reel[];
        q = q.in("user_id", ids);
      }
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? []) as unknown as Row[]).map(
        (r): Reel => ({
          id: r.id,
          video: r.video_url,
          thumbnail: r.thumbnail_url,
          caption: r.caption ?? "",
          createdAt: r.created_at,
          author: { id: r.user_id, name: r.profiles?.full_name || "Someone", avatar: r.profiles?.avatar_url ?? null },
          likes: r.reel_likes.length,
          liked: r.reel_likes.some((l) => l.user_id === me),
          comments: r.reel_comments.length,
        })
      );
    },
    getNextPageParam: (last) => (last.length < PAGE ? null : last[last.length - 1].createdAt),
  });
}

/** Changes one reel in every cached feed. */
export function useUpdateReel() {
  const qc = useQueryClient();
  return (id: string, fn: (r: Reel) => Reel) => {
    qc.setQueriesData<InfiniteData<Reel[]>>({ queryKey: ["reels"] }, (d) =>
      d ? { ...d, pages: d.pages.map((p) => p.map((r) => (r.id === id ? fn(r) : r))) } : d
    );
  };
}

export async function setReelLike(me: string, id: string, like: boolean) {
  const { error } = like
    ? await supabase.from("reel_likes").insert({ reel_id: id, user_id: me })
    : await supabase.from("reel_likes").delete().eq("reel_id", id).eq("user_id", me);
  // Already liked (from the web, or a tap that crossed with this one): that's the state we want.
  if (error && !(like && error.code === "23505")) throw error;
}

/** Deletes your own reel and takes it out of every cached feed. */
export async function deleteReel(me: string, id: string) {
  const { error } = await supabase.from("reels").delete().eq("id", id).eq("user_id", me);
  if (error) throw error;
}

export function useRemoveReel() {
  const qc = useQueryClient();
  return (id: string) =>
    qc.setQueriesData<InfiniteData<Reel[]>>({ queryKey: ["reels"] }, (d) =>
      d ? { ...d, pages: d.pages.map((p) => p.filter((r) => r.id !== id)) } : d
    );
}

/**
 * The reel you just posted, as TikTok does it: Reels opens while it uploads, then goes to it
 * and plays it the moment it's up. Reels reads it once, then forgets it.
 */
let justPosted: string | null = null;
const postedListeners = new Set<() => void>();
export function announceReel(id: string) {
  justPosted = id;
  postedListeners.forEach((l) => l());
}
export function takeJustPosted() {
  const id = justPosted;
  justPosted = null;
  return id;
}
export function onReelPosted(fn: () => void) {
  postedListeners.add(fn);
  return () => void postedListeners.delete(fn);
}
