/**
 * The places behind Menu: groups, events, marketplace, pages and watch. The same tables and rules
 * as the web app; reads only what each screen shows.
 */
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "./query";
import { supabase } from "./supabase";

type Author = { full_name: string | null; avatar_url: string | null } | null;

/** group_posts has no link to profiles in the database, so authors are read separately. */
async function withAuthors<T extends { user_id: string }>(rows: T[]): Promise<(T & { profiles: Author })[]> {
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data } = ids.length
    ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
    : { data: [] as { id: string; full_name: string | null; avatar_url: string | null }[] };
  const by = new Map((data ?? []).map((p) => [p.id, p]));
  return rows.map((r) => ({ ...r, profiles: by.get(r.user_id) ?? null }));
}

// Groups ---------------------------------------------------------------------------------------

export type GroupCard = {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  category: string | null;
  is_private: boolean | null;
  members: number | null;
  member: boolean;
  requested: boolean;
  /** Who can post: everyone in the group, or only its admins and moderators. */
  whoCanPost?: "members" | "admins";
  /** New posts wait for an admin before others see them. */
  approvePosts?: boolean;
};

export function useGroups(me: string | null) {
  return useQuery({
    queryKey: ["groups", me],
    enabled: !!me,
    queryFn: async (): Promise<GroupCard[]> => {
      const { data, error } = await supabase
        .from("groups")
        .select("id, name, description, image_url, category, is_private, is_chat")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const list = (data ?? []).filter((g) => g.is_chat !== true);
      const ids = list.map((g) => g.id);
      const [counts, mine, reqs] = await Promise.all([
        ids.length ? supabase.rpc("group_member_counts", { _group_ids: ids }) : Promise.resolve({ data: [], error: null }),
        supabase.from("group_members").select("group_id").eq("user_id", me!),
        supabase.from("group_join_requests").select("group_id").eq("user_id", me!),
      ]);
      const member = new Set((mine.data ?? []).map((m) => m.group_id));
      const requested = new Set((reqs.data ?? []).map((r) => r.group_id));
      const count = new Map<string, number>(
        ((counts.data ?? []) as { group_id: string; member_count: number }[]).map((c) => [c.group_id, Number(c.member_count)])
      );
      return list.map((g) => ({
        id: g.id,
        name: g.name,
        description: g.description,
        image_url: g.image_url,
        category: g.category,
        is_private: g.is_private,
        members: counts.error ? null : (count.get(g.id) ?? 0),
        member: member.has(g.id),
        requested: requested.has(g.id),
      }));
    },
  });
}

/**
 * One group by id, for when it isn't in the list (the list didn't load, or the group is new):
 * so opening a group never sits on an empty screen.
 */
export function useGroup(id: string, me: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["group", id, me],
    enabled: enabled && !!me && !!id,
    retry: 1,
    queryFn: async (): Promise<GroupCard | null> => {
      const { data, error } = await supabase
        .from("groups")
        // "*": the posting rules (who_can_post, approve_posts) arrive with update 7's SQL; until
        // it's run they're simply missing, and everyone in the group can post.
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const rules = data as { who_can_post?: string; approve_posts?: boolean };
      const [mine, req, counts] = await Promise.all([
        supabase.from("group_members").select("group_id").eq("group_id", id).eq("user_id", me!).maybeSingle(),
        supabase.from("group_join_requests").select("group_id").eq("group_id", id).eq("user_id", me!).maybeSingle(),
        supabase.rpc("group_member_counts", { _group_ids: [id] }),
      ]);
      const c = ((counts.data ?? []) as { group_id: string; member_count: number }[])[0];
      return {
        id: data.id,
        name: data.name,
        description: data.description,
        image_url: data.image_url,
        category: data.category,
        is_private: data.is_private,
        whoCanPost: rules.who_can_post === "admins" ? "admins" : "members",
        approvePosts: !!rules.approve_posts,
        members: counts.error ? null : Number(c?.member_count ?? 0),
        member: !!mine.data,
        requested: !!req.data,
      };
    },
  });
}

export const groupMeta = (g: GroupCard) =>
  [g.is_private ? "Private" : "Public", g.members != null ? `${g.members} ${g.members === 1 ? "member" : "members"}` : null, g.category]
    .filter(Boolean)
    .join(" · ");

export async function joinGroup(me: string, g: { id: string; is_private: boolean | null }) {
  const { error } = g.is_private
    ? await supabase.from("group_join_requests").insert({ group_id: g.id, user_id: me })
    : await supabase.from("group_members").insert({ group_id: g.id, user_id: me, role: "member" });
  if (error) throw error;
}

export async function leaveGroup(me: string, id: string) {
  const { error } = await supabase.from("group_members").delete().eq("group_id", id).eq("user_id", me);
  if (error) throw error;
}

export type GroupPost = {
  id: string;
  content: string;
  image_url: string | null;
  created_at: string;
  user_id: string;
  /** "pending": waiting for an admin (only its author and the admins see it). */
  status?: string;
  profiles: Author;
};

export function useGroupPosts(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["group-posts", id],
    enabled,
    queryFn: async (): Promise<GroupPost[]> => {
      const { data, error } = await supabase
        .from("group_posts")
        .select("*")
        .eq("group_id", id)
        .order("created_at", { ascending: false })
        .limit(40);
      if (error) throw error;
      return withAuthors(data ?? []);
    },
  });
}

export type HubPost = GroupPost & { group_id: string };

/** The latest posts from all your groups, and how many are new in each (the web's hub). */
export function useGroupsHub(ids: string[]) {
  return useQuery({
    queryKey: ["groups-hub", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const [{ data, error }, fresh] = await Promise.all([
        supabase
          .from("group_posts")
          .select("*")
          .in("group_id", ids)
          .order("created_at", { ascending: false })
          .limit(30),
        supabase.rpc("my_group_new_posts"),
      ]);
      if (error) throw error;
      // A plain object, not a Map: this is kept on the phone between launches as JSON, and a Map
      // comes back as {} with no .get (that crash left Groups blank after a second).
      const counts: Record<string, number> = {};
      if (!fresh.error)
        for (const r of (fresh.data ?? []) as { group_id: string; new_posts: number }[]) counts[r.group_id] = Number(r.new_posts);
      // Posts waiting for approval stay on their group's page.
      const live = (data ?? []).filter((p) => (p as { status?: string }).status !== "pending");
      return { posts: (await withAuthors(live)) as HubPost[], newPosts: fresh.error ? null : counts };
    },
  });
}

// Events ---------------------------------------------------------------------------------------

export type Rsvp = "going" | "interested";
export type EventCard = {
  id: string;
  name: string;
  description: string | null;
  location: string | null;
  start_date: string;
  end_date: string | null;
  cover_image: string | null;
  created_by: string;
  mine: Rsvp | null;
  going: number;
  interested: number;
};

export function useEvents(me: string | null) {
  return useQuery({
    queryKey: ["events", me],
    enabled: !!me,
    queryFn: async (): Promise<EventCard[]> => {
      const since = new Date(Date.now() - 6 * 3_600_000).toISOString();
      const { data, error } = await supabase
        .from("events")
        .select("id, name, description, location, start_date, end_date, cover_image, created_by")
        .gte("start_date", since)
        .order("start_date", { ascending: true })
        .limit(60);
      if (error) throw error;
      const list = data ?? [];
      const { data: rs } = list.length
        ? await supabase
            .from("event_rsvps")
            .select("event_id, status, user_id")
            .in(
              "event_id",
              list.map((e) => e.id)
            )
        : { data: [] as { event_id: string; status: string; user_id: string }[] };
      return list.map((e) => {
        const mine = (rs ?? []).filter((r) => r.event_id === e.id);
        const own = mine.find((r) => r.user_id === me)?.status;
        return {
          ...e,
          mine: own === "going" || own === "interested" ? own : null,
          going: mine.filter((r) => r.status === "going").length,
          interested: mine.filter((r) => r.status === "interested").length,
        };
      });
    },
  });
}

export async function setRsvp(me: string, id: string, before: Rsvp | null, next: Rsvp | null) {
  const { error } = !next
    ? await supabase.from("event_rsvps").delete().eq("event_id", id).eq("user_id", me)
    : before
      ? await supabase.from("event_rsvps").update({ status: next }).eq("event_id", id).eq("user_id", me)
      : await supabase.from("event_rsvps").insert({ event_id: id, user_id: me, status: next });
  if (error) throw error;
}

// Marketplace ----------------------------------------------------------------------------------

export type Listing = {
  id: string;
  title: string;
  price: number;
  description: string | null;
  category: string | null;
  condition: string | null;
  location: string | null;
  image_urls: string[] | null;
  user_id: string;
  created_at: string;
  profiles: Author;
};

export const MARKET_CATEGORIES = [
  "All",
  "Electronics",
  "Vehicles",
  "Furniture",
  "Clothing",
  "Sports",
  "Books",
  "Home & Garden",
  "Toys",
  "Other",
];
/** Prices are in naira, as the listing form asks: "₦10,000". */
const priceFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const formatPrice = (n: number) => `₦${priceFormat.format(n)}`;

export function useListings() {
  return useQuery({
    queryKey: ["listings"],
    queryFn: async (): Promise<Listing[]> => {
      const { data, error } = await supabase
        .from("marketplace_listings")
        .select(
          "id, title, price, description, category, condition, location, image_urls, user_id, created_at, profiles:user_id (full_name, avatar_url)"
        )
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) throw error;
      return (data ?? []) as unknown as Listing[];
    },
  });
}

// Pages ----------------------------------------------------------------------------------------

export type PageCard = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  about: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  followers_count: number | null;
  website: string | null;
  location: string | null;
  owner_id: string;
  following: boolean;
};

export function usePages(me: string | null) {
  return useQuery({
    queryKey: ["pages", me],
    enabled: !!me,
    queryFn: async (): Promise<PageCard[]> => {
      const [{ data, error }, { data: f }] = await Promise.all([
        supabase
          .from("pages")
          .select("id, name, category, description, about, avatar_url, cover_url, followers_count, website, location, owner_id")
          .order("followers_count", { ascending: false })
          .limit(60),
        supabase.from("page_followers").select("page_id").eq("user_id", me!),
      ]);
      if (error) throw error;
      const following = new Set((f ?? []).map((x) => x.page_id));
      return (data ?? []).map((p) => ({ ...p, following: following.has(p.id) }));
    },
  });
}

export async function setFollow(me: string, id: string, follow: boolean) {
  const { error } = follow
    ? await supabase.from("page_followers").insert({ page_id: id, user_id: me })
    : await supabase.from("page_followers").delete().eq("page_id", id).eq("user_id", me);
  if (error) throw error;
}

export function usePagePosts(id: string) {
  return useQuery({
    queryKey: ["page-posts", id],
    queryFn: async () => {
      const { data } = await supabase
        .from("page_posts")
        .select("id, content, image_url, created_at")
        .eq("page_id", id)
        .order("created_at", { ascending: false })
        .limit(30);
      return data ?? [];
    },
  });
}

// Watch ----------------------------------------------------------------------------------------

export type WatchVideo = {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  thumbnail_url: string | null;
  views_count: number | null;
  duration: number | null;
  category: string | null;
  created_at: string;
  user_id: string;
  profiles: Author;
};

export const minutes = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

const WATCH_SELECT =
  "id, title, description, video_url, thumbnail_url, views_count, duration, category, created_at, user_id, profiles:user_id (full_name, avatar_url)";

/** Watch videos by id, in the order given. */
async function watchByIds(ids: string[]): Promise<WatchVideo[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("watch_videos").select(WATCH_SELECT).in("id", ids);
  if (error) throw error;
  const byId = new Map(((data ?? []) as unknown as WatchVideo[]).map((v) => [v.id, v]));
  return ids.map((id) => byId.get(id)).filter((v): v is WatchVideo => !!v);
}

/**
 * The Watch list, For You: ranked in the database (for_you_watch) by what you watch and like.
 * Until that SQL is run, newest first.
 */
export function useWatch() {
  return useQuery({
    queryKey: ["watch"],
    queryFn: async (): Promise<WatchVideo[]> => {
      const ranked = await supabase.rpc("for_you_watch", { _limit: 30, _exclude: [] });
      if (!ranked.error && ranked.data?.length) return watchByIds(ranked.data.map((r) => r.id));
      const { data, error } = await supabase.from("watch_videos").select(WATCH_SELECT).order("created_at", { ascending: false }).limit(40);
      if (error) throw error;
      return (data ?? []) as unknown as WatchVideo[];
    },
  });
}

/** One Watch video, when it isn't in the list (opened from a link, a hashtag or Up next). */
export function useWatchVideo(id: string, have: boolean) {
  return useQuery({
    queryKey: ["watch-video", id],
    enabled: !have && !!id,
    queryFn: async () => (await watchByIds([id]))[0] ?? null,
  });
}

/** Up next: videos that share this one's hashtags or creator (related_watch), else the list. */
async function fetchUpNext(id: string): Promise<WatchVideo[] | null> {
  const { data, error } = await supabase.rpc("related_watch", { _video: id, _limit: 12 });
  if (error) return null;
  return watchByIds((data ?? []).map((r) => r.id));
}

export function useUpNext(id: string) {
  return useQuery({ queryKey: ["watch-next", id], enabled: !!id, queryFn: () => fetchUpNext(id) });
}

/** Starts loading a Watch video's Up next as a finger touches it, so the page opens with it. */
export function prefetchWatch(id: string) {
  queryClient.prefetchQuery({ queryKey: ["watch-next", id], queryFn: () => fetchUpNext(id), staleTime: 60_000 }).catch(() => {});
}

export function countViews(me: string, id: string) {
  supabase.rpc("increment_watch_views", { _user_id: me, _video_id: id }).then(() => {});
}
