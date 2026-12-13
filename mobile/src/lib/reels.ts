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

const toReel = (me: string | null, r: Row): Reel => ({
  id: r.id,
  video: r.video_url,
  thumbnail: r.thumbnail_url,
  caption: r.caption ?? "",
  createdAt: r.created_at,
  author: { id: r.user_id, name: r.profiles?.full_name || "Someone", avatar: r.profiles?.avatar_url ?? null },
  likes: r.reel_likes.length,
  liked: r.reel_likes.some((l) => l.user_id === me),
  comments: r.reel_comments.length,
});

/** For You ranks in the database (for_you_reels). Until update 8's SQL is run, it's newest first. */
let rankOff = false;
const RANKED = 10;
type Page = { shown: string[]; before: string | null };

/** One reel by itself (to open one that isn't in the feed, like the one you just posted). */
export async function fetchReel(me: string | null, id: string): Promise<Reel | null> {
  const { data } = await supabase.from("reels").select(SELECT).eq("id", id).maybeSingle();
  return data ? toReel(me, data as unknown as Row) : null;
}

async function myRecentReels(me: string): Promise<Reel[]> {
  const since = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
  const { data } = await supabase
    .from("reels")
    .select(SELECT)
    .eq("user_id", me)
    .gt("created_at", since)
    .order("created_at", { ascending: false })
    .limit(3);
  return ((data ?? []) as unknown as Row[]).map((r) => toReel(me, r));
}

export function useReels(me: string | null, feed: ReelFeed) {
  return useInfiniteQuery({
    queryKey: ["reels", feed, me],
    enabled: !!me,
    // The list you were watching stays put when you come back to Ember, so the reels you already
    // saw play from the phone's copy. (It used to re-rank on every return, which swapped in new
    // reels that had to download.) Pull down for new ones; after half an hour it refreshes.
    staleTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    initialPageParam: { shown: [], before: null } as Page,
    queryFn: async ({ pageParam }) => {
      if (feed === "foryou" && !rankOff) {
        const ranked = await supabase.rpc("for_you_reels", { _limit: RANKED, _exclude: pageParam.shown.slice(-300) });
        if (!ranked.error) {
          const ids = (ranked.data ?? []).map((r) => r.id);
          // Your own reels from the last three days come first, so you see what you posted.
          const mine = pageParam.shown.length === 0 ? await myRecentReels(me!) : [];
          let picked: Reel[] = [];
          if (ids.length) {
            const { data, error } = await supabase.from("reels").select(SELECT).in("id", ids);
            if (error) throw error;
            const byId = new Map(((data ?? []) as unknown as Row[]).map((r) => [r.id, toReel(me, r)]));
            picked = ids.map((id) => byId.get(id)).filter((r): r is Reel => !!r);
          }
          const page = [...mine, ...picked];
          // Once the ranked reels run out (a small Ember, or you've seen them), the rest follow
          // newest first, yours included, so no reel goes missing from the feed.
          if (picked.length < RANKED) {
            const taken = new Set([...pageParam.shown, ...page.map((r) => r.id)]);
            const { data } = await supabase.from("reels").select(SELECT).order("created_at", { ascending: false }).limit(200);
            const rest = ((data ?? []) as unknown as Row[]).filter((r) => !taken.has(r.id)).slice(0, PAGE - page.length);
            page.push(...rest.map((r) => toReel(me, r)));
          }
          return page;
        }
        rankOff = true;
      }
      let q = supabase.from("reels").select(SELECT).order("created_at", { ascending: false }).limit(PAGE);
      if (pageParam.before) q = q.lt("created_at", pageParam.before);
      if (feed === "friends") {
        // Your friends' reels, and yours among them.
        const ids = [...(await friendIds(me!)), me!];
        q = q.in("user_id", ids);
      }
      const { data, error } = await q;
      if (error) throw error;
      return ((data ?? []) as unknown as Row[]).map((r) => toReel(me, r));
    },
    getNextPageParam: (last, all): Page | null => {
      if (!last.length) return null;
      const ranked = feed === "foryou" && !rankOff;
      if (!ranked && last.length < PAGE) return null;
      // Ranked pages can come out in any time order, so the oldest shown marks the newest-first fallback.
      const oldest = all.flat().reduce((a, r) => (r.createdAt < a ? r.createdAt : a), last[0].createdAt);
      return { shown: all.flat().map((r) => r.id), before: ranked ? oldest : last[last.length - 1].createdAt };
    },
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
