/**
 * The Home feed: the same ranked feed as the web app (get_ranked_posts), plus each post's
 * photos, place, poll, reactions and whether you saved it.
 */
import { useInfiniteQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";

const PAGE_SIZE = 10;

export type FeedFilter = "foryou" | "friends";

export type Post = {
  id: string;
  content: string;
  image_url: string | null;
  image_urls: string[];
  image_previews: string[];
  video_url: string | null;
  location: string | null;
  background: string | null;
  created_at: string;
  user_id: string;
  author: { id: string; name: string; avatar: string | null; verified: boolean };
  poll: { id: string; question: string; options: string[] } | null;
  /** Friends tagged as being with the author. */
  tags?: { id: string; name: string }[];
  reactions: Record<string, number>;
  myReaction: string | null;
  /** Up to three of your friends who reacted, for "Tunde and 99 others" under the post. */
  friendLikers?: { id: string; name: string; avatar: string | null }[];
  comments: number;
  saved: boolean;
  score: number;
  /** Who can see it: everyone (public) or the author's friends. */
  audience?: "public" | "friends";
  /** Changed after it went up ("Edited" under the name). */
  edited?: boolean;
  /** Times shared to chats, stories or other apps. */
  shares?: number;
};

export type FeedPage = { posts: Post[]; next: { score: number; id: string } | null };

// People you snoozed for 30 days: their posts stay out of the feed. Kept a few minutes (low data).
let snoozeCache: { me: string; ids: Set<string>; at: number } | null = null;
export async function snoozedIds(me: string): Promise<Set<string>> {
  if (snoozeCache && snoozeCache.me === me && Date.now() - snoozeCache.at < 5 * 60_000) return snoozeCache.ids;
  const { data, error } = await supabase.from("post_snoozes").select("snoozed_id").eq("user_id", me).gt("until", new Date().toISOString());
  const ids = new Set((data ?? []).map((r) => r.snoozed_id));
  if (!error) snoozeCache = { me, ids, at: Date.now() };
  return ids;
}

/** Snooze (or un-snooze) someone for 30 days. Their posts leave the feed at once. */
export async function setSnoozed(qc: QueryClient, me: string, who: string, on: boolean) {
  const ids = await snoozedIds(me).catch(() => new Set<string>());
  if (on) ids.add(who);
  else ids.delete(who);
  snoozeCache = { me, ids, at: Date.now() };
  if (on)
    qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }, (d) =>
      d ? { ...d, pages: d.pages.map((pg) => ({ ...pg, posts: pg.posts.filter((p) => p.user_id !== who) })) } : d
    );
  const { error } = on
    ? await supabase.from("post_snoozes").upsert({ user_id: me, snoozed_id: who, until: new Date(Date.now() + 30 * 864e5).toISOString() })
    : await supabase.from("post_snoozes").delete().eq("user_id", me).eq("snoozed_id", who);
  if (!on) qc.invalidateQueries({ queryKey: ["feed"] });
  if (error) throw error;
}

async function fetchPage(userId: string, filter: FeedFilter, cursor: { score: number; id: string } | null): Promise<FeedPage> {
  const { data: ranked, error } = await supabase.rpc("get_ranked_posts", {
    _user_id: userId,
    _feed_filter: filter,
    _cursor_score: cursor?.score,
    _cursor_id: cursor?.id,
    _page_size: PAGE_SIZE,
  });
  if (error) throw error;
  const rows = ranked ?? [];
  const posts: Post[] = rows.map((r) => ({
    id: r.id,
    content: r.content ?? "",
    image_url: r.image_url,
    image_urls: r.image_url ? [r.image_url] : [],
    image_previews: [],
    video_url: r.video_url,
    location: null,
    background: r.background ?? null,
    created_at: r.created_at,
    user_id: r.user_id,
    author: { id: r.profile_id, name: r.profile_full_name || "Someone", avatar: r.profile_avatar_url, verified: !!r.profile_is_verified },
    poll: null,
    reactions: {},
    myReaction: null,
    comments: Number(r.comment_count ?? 0),
    saved: false,
    score: Number(r.engagement_score ?? 0),
  }));

  // Your own posts from the last few hours go first: a new post has no likes yet, so the
  // ranking alone could put it below older, busier ones (as on the web).
  if (!cursor) {
    const since = new Date(Date.now() - 3 * 3600_000).toISOString();
    const [{ data: mine }, { data: me }] = await Promise.all([
      supabase
        .from("posts")
        .select("*, comments (count)")
        .eq("user_id", userId)
        .gt("created_at", since)
        .order("created_at", { ascending: false })
        .limit(3),
      supabase.from("profiles").select("id, full_name, avatar_url, is_verified").eq("id", userId).maybeSingle(),
    ]);
    const fresh = (mine ?? []).filter((p) => !p.expires_at || new Date(p.expires_at) > new Date());
    if (fresh.length && me) {
      const ids = new Set(fresh.map((p) => p.id));
      const own: Post[] = fresh.map((p) => ({
        ...posts.find((x) => x.id === p.id),
        id: p.id,
        content: p.content ?? "",
        image_url: p.image_url,
        image_urls: p.image_urls?.length ? p.image_urls : p.image_url ? [p.image_url] : [],
        image_previews: p.image_previews ?? [],
        video_url: p.video_url,
        location: p.location ?? null,
        background: p.background ?? null,
        created_at: p.created_at ?? new Date().toISOString(),
        user_id: p.user_id,
        author: { id: me.id, name: me.full_name || "You", avatar: me.avatar_url, verified: !!me.is_verified },
        poll: null,
        reactions: {},
        myReaction: null,
        // Fresh posts may not be in the ranked page yet, so count their comments here.
        comments: posts.find((x) => x.id === p.id)?.comments ?? (p as { comments?: { count: number }[] }).comments?.[0]?.count ?? 0,
        saved: false,
        score: 0,
      }));
      posts.splice(0, posts.length, ...own, ...posts.filter((p) => !ids.has(p.id)));
    }
  }

  const snoozed = await snoozedIds(userId).catch(() => new Set<string>());
  if (snoozed.size) posts.splice(0, posts.length, ...posts.filter((p) => !snoozed.has(p.user_id)));
  await enrich(posts, userId);

  const last = rows[rows.length - 1];
  return { posts, next: rows.length === PAGE_SIZE && last ? { score: Number(last.engagement_score), id: last.id } : null };
}

// Your friends, kept for a few minutes so each feed page doesn't read them again (low data).
let friendsCache: { me: string; ids: Set<string>; at: number } | null = null;
export async function myFriendIds(me: string): Promise<Set<string>> {
  if (friendsCache && friendsCache.me === me && Date.now() - friendsCache.at < 5 * 60_000) return friendsCache.ids;
  const { data, error } = await supabase
    .from("friendships")
    .select("user_id, friend_id")
    .or(`user_id.eq.${me},friend_id.eq.${me}`)
    .eq("status", "accepted");
  const ids = new Set((data ?? []).map((f) => (f.user_id === me ? f.friend_id : f.user_id)));
  if (!error) friendsCache = { me, ids, at: Date.now() };
  return ids;
}

/** Each post's photos, place, poll, reactions and whether you saved it (the ranking returns the basics). */
async function enrich(posts: Post[], userId: string) {
  if (posts.length) {
    const ids = posts.map((p) => p.id);
    const [{ data: extra }, { data: polls }, { data: reacts }, { data: saved }, { data: tags }] = await Promise.all([
      supabase.from("posts").select("id, image_urls, image_previews, location").in("id", ids),
      supabase.from("polls").select("id, post_id, question, options").in("post_id", ids),
      supabase.from("reactions").select("post_id, user_id, reaction_type").in("post_id", ids).order("created_at"),
      supabase.from("saved_posts").select("post_id").eq("user_id", userId).in("post_id", ids),
      supabase.from("post_tags").select("post_id, user_id").in("post_id", ids),
    ]);
    const friends = await myFriendIds(userId).catch(() => new Set<string>());
    // Friends who reacted to each post (newest first, three at most), named under the post.
    const friendLikerIds = new Map<string, string[]>();
    for (const r of [...(reacts ?? [])].reverse()) {
      if (r.user_id === userId || !friends.has(r.user_id)) continue;
      const list = friendLikerIds.get(r.post_id) ?? [];
      if (list.length < 3 && !list.includes(r.user_id)) list.push(r.user_id);
      friendLikerIds.set(r.post_id, list);
    }
    const savedIds = new Set((saved ?? []).map((s) => s.post_id));
    // Read on their own, so the feed still loads before each part of the SQL has been run.
    const [{ data: audiences }, { data: edits }, { data: shareRows }] = await Promise.all([
      supabase.from("posts").select("id, audience").in("id", ids),
      supabase.from("posts").select("id, edited_at").in("id", ids).not("edited_at", "is", null),
      supabase.from("post_shares").select("post_id").in("post_id", ids),
    ]);
    const editedIds = new Set((edits ?? []).map((e) => e.id));
    const shareCount = new Map<string, number>();
    for (const r of shareRows ?? []) shareCount.set(r.post_id, (shareCount.get(r.post_id) ?? 0) + 1);
    const audienceOf = new Map((audiences ?? []).map((a) => [a.id, a.audience]));
    // post_tags has no link to profiles in the database, so names are read separately, in one
    // read with the friends who reacted.
    const tagIds = [...new Set((tags ?? []).map((t) => t.user_id))];
    const peopleIds = [...new Set([...tagIds, ...[...friendLikerIds.values()].flat()])];
    const { data: tagPeople } = peopleIds.length
      ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", peopleIds)
      : { data: [] as { id: string; full_name: string | null; avatar_url: string | null }[] };
    const tagNames = new Map((tagPeople ?? []).map((x) => [x.id, x.full_name ?? "a friend"]));
    const people = new Map((tagPeople ?? []).map((x) => [x.id, x]));
    for (const p of posts) {
      const e = extra?.find((x) => x.id === p.id);
      if (e?.image_urls?.length) p.image_urls = e.image_urls;
      if (e?.image_previews?.length) p.image_previews = e.image_previews;
      if (e?.location) p.location = e.location;
      const poll = polls?.find((x) => x.post_id === p.id);
      if (poll) p.poll = { id: poll.id, question: poll.question, options: (poll.options as string[]) ?? [] };
      for (const r of reacts ?? []) {
        if (r.post_id !== p.id) continue;
        p.reactions[r.reaction_type] = (p.reactions[r.reaction_type] ?? 0) + 1;
        if (r.user_id === userId) p.myReaction = r.reaction_type;
      }
      p.saved = savedIds.has(p.id);
      p.audience = audienceOf.get(p.id) === "friends" ? "friends" : "public";
      p.edited = editedIds.has(p.id);
      p.shares = shareCount.get(p.id) ?? 0;
      const mine = (tags ?? []).filter((t) => t.post_id === p.id);
      if (mine.length) p.tags = mine.map((t) => ({ id: t.user_id, name: tagNames.get(t.user_id) ?? "a friend" }));
      const likers = (friendLikerIds.get(p.id) ?? []).flatMap((id) => {
        const who = people.get(id);
        return who?.full_name ? [{ id, name: who.full_name, avatar: who.avatar_url }] : [];
      });
      if (likers.length) p.friendLikers = likers;
    }
  }
}

type PostRow = {
  id: string;
  content: string | null;
  image_url: string | null;
  image_urls: string[] | null;
  image_previews: string[] | null;
  video_url: string | null;
  location: string | null;
  background: string | null;
  created_at: string | null;
  user_id: string;
  profiles: { id: string; full_name: string | null; avatar_url: string | null; is_verified: boolean | null } | null;
  comments?: { count: number }[];
};

const POST_SELECT = "*, profiles:user_id (id, full_name, avatar_url, is_verified), comments (count)";

function rowToPost(p: PostRow): Post {
  const prof = p.profiles;
  return {
    id: p.id,
    content: p.content ?? "",
    image_url: p.image_url,
    image_urls: p.image_urls?.length ? p.image_urls : p.image_url ? [p.image_url] : [],
    image_previews: p.image_previews ?? [],
    video_url: p.video_url,
    location: p.location ?? null,
    background: p.background ?? null,
    created_at: p.created_at ?? new Date().toISOString(),
    user_id: p.user_id,
    author: {
      id: prof?.id ?? p.user_id,
      name: prof?.full_name || "Someone",
      avatar: prof?.avatar_url ?? null,
      verified: !!prof?.is_verified,
    },
    poll: null,
    reactions: {},
    myReaction: null,
    comments: p.comments?.[0]?.count ?? 0,
    saved: false,
    score: 0,
  };
}

/** A post already on the phone (the feed, a profile, a hashtag list), so its page opens at once. */
export function cachedPost(qc: QueryClient, id: string): Post | undefined {
  for (const [, d] of qc.getQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] })) {
    for (const page of d?.pages ?? []) {
      const hit = page.posts.find((p) => p.id === id);
      if (hit) return hit;
    }
  }
  for (const [, list] of qc.getQueriesData<Post[]>({ queryKey: ["post-list"] })) {
    const hit = Array.isArray(list) ? list.find((p) => p.id === id) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

/** One post, for its own page. */
export async function fetchPost(id: string, userId: string): Promise<Post | null> {
  const { data, error } = await supabase.from("posts").select(POST_SELECT).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const post = rowToPost(data as unknown as PostRow);
  await enrich([post], userId);
  return post;
}

/** Someone's posts, newest first, for their profile. */
export async function fetchPostsBy(authorId: string, userId: string, limit = 30): Promise<Post[]> {
  const { data, error } = await supabase
    .from("posts")
    .select(POST_SELECT)
    .eq("user_id", authorId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const posts = ((data ?? []) as unknown as PostRow[]).map(rowToPost);
  await enrich(posts, userId);
  return posts;
}

/** Posts by id, in the order given (Memories). */
export async function fetchPostsByIds(ids: string[], userId: string): Promise<Post[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("posts").select(POST_SELECT).in("id", ids);
  if (error) throw error;
  const byId = new Map(((data ?? []) as unknown as PostRow[]).map((r) => [r.id, rowToPost(r)]));
  const posts = ids.map((id) => byId.get(id)).filter((p): p is Post => !!p);
  await enrich(posts, userId);
  return posts;
}

/** The posts you saved, the latest save first. */
export async function fetchSavedPosts(userId: string): Promise<Post[]> {
  const { data: saved, error } = await supabase
    .from("saved_posts")
    .select("post_id, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) throw error;
  const ids = (saved ?? []).map((s) => s.post_id);
  if (!ids.length) return [];
  const { data } = await supabase.from("posts").select(POST_SELECT).in("id", ids);
  const byId = new Map(((data ?? []) as unknown as PostRow[]).map((r) => [r.id, rowToPost(r)]));
  const posts = ids.map((id) => byId.get(id)).filter((p): p is Post => !!p);
  await enrich(posts, userId);
  return posts;
}

export const feedKey = (userId: string | null, filter: FeedFilter) => ["feed", userId, filter] as const;

export function useFeed(userId: string | null, filter: FeedFilter) {
  return useInfiniteQuery({
    queryKey: feedKey(userId, filter),
    enabled: !!userId,
    initialPageParam: null as FeedPage["next"],
    queryFn: ({ pageParam }) => fetchPage(userId!, filter, pageParam),
    getNextPageParam: (last) => last.next,
    // A post never shows twice, even if a page boundary shifts while you scroll.
    select: (data) => {
      const seen = new Set<string>();
      return data.pages.flatMap((p) => p.posts).filter((p) => !seen.has(p.id) && !!seen.add(p.id));
    },
  });
}

/** Change one post everywhere it's cached, at once (likes, saves, comment counts). */
export function useUpdatePost() {
  const qc = useQueryClient();
  return (id: string, change: (p: Post) => Post) => {
    qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }, (data) =>
      data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, posts: pg.posts.map((p) => (p.id === id ? change(p) : p)) })) } : data
    );
    // Lists of posts elsewhere (a profile, Saved) and a post's own page.
    qc.setQueriesData<Post[]>({ queryKey: ["post-list"] }, (list) => list?.map((p) => (p.id === id ? change(p) : p)));
    qc.setQueryData<Post | null>(["post", id], (p) => (p ? change(p) : p));
  };
}

/** Tapping your reaction removes it; another one replaces it (the web's rule). */
export function toggleReaction(p: Post, type: string): Post {
  const counts = { ...p.reactions };
  const prev = p.myReaction;
  if (prev) counts[prev] = Math.max(0, (counts[prev] ?? 1) - 1);
  if (prev !== type) counts[type] = (counts[type] ?? 0) + 1;
  return { ...p, reactions: counts, myReaction: prev === type ? null : type };
}

export async function saveReaction(postId: string, userId: string, before: string | null, type: string) {
  if (before === type) {
    const { error } = await supabase.from("reactions").delete().eq("post_id", postId).eq("user_id", userId);
    if (error) throw error;
  } else {
    // Adding or changing is one "insert or update", so it can't trip over a reaction already
    // saved (from the web, or before this list loaded it). The web does the same.
    const { error } = await supabase
      .from("reactions")
      .upsert({ post_id: postId, user_id: userId, reaction_type: type }, { onConflict: "post_id,user_id" });
    if (error) throw error;
  }
}

export async function setSaved(postId: string, userId: string, saved: boolean) {
  const { error } = saved
    ? await supabase.from("saved_posts").insert({ post_id: postId, user_id: userId })
    : await supabase.from("saved_posts").delete().eq("post_id", postId).eq("user_id", userId);
  // Already saved (from the web, or a tap that crossed with this one): that's the state we want.
  if (error && !(saved && error.code === "23505")) throw error;
}

/** Changes who can see your post. Throws if the audience SQL hasn't been run yet. */
export async function setPostAudience(userId: string, postId: string, audience: "public" | "friends") {
  const { data, error } = await supabase.from("posts").update({ audience }).eq("id", postId).eq("user_id", userId).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("That post couldn't be changed.");
}

/** Posts that use a hashtag, newest first (matched as a whole tag, so #art doesn't find #artist). */
/** Posts whose words contain the search, newest first (who can see them is up to the server). */
export async function fetchPostsMatching(term: string, userId: string, limit = 30): Promise<Post[]> {
  const q = term.trim().replace(/[%_\\]/g, "");
  if (q.length < 2) return [];
  const { data, error } = await supabase
    .from("posts")
    .select(POST_SELECT)
    .ilike("content", `%${q}%`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const posts = ((data ?? []) as unknown as PostRow[]).map(rowToPost);
  await enrich(posts, userId);
  return posts;
}

export async function fetchPostsTagged(tag: string, userId: string, limit = 40): Promise<Post[]> {
  const { data, error } = await supabase
    .from("posts")
    .select(POST_SELECT)
    .ilike("content", `%#${tag}%`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const re = new RegExp(`#${tag}(?![A-Za-z0-9_À-ɏͰ-ϿЀ-ӿ֐-ۿऀ-ॿ぀-ヿ一-鿿가-힯])`, "i");
  const posts = ((data ?? []) as unknown as PostRow[]).filter((r) => re.test(r.content ?? "")).map(rowToPost);
  await enrich(posts, userId);
  return posts;
}
