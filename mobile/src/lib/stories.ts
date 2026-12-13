/**
 * Stories from you and your friends that haven't expired, grouped by person: you first, then
 * people with stories you haven't watched, then the rest. The same tables as the web app.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { storyReplyImage } from "@shared/story-reply";
import { preparePhoto, rememberLocal, uploadMedia, uploadPhoto } from "./media";
import { myFriendIds } from "./feed";
import { pickPhotos } from "./pick";
import { queryClient } from "./query";
import { supabase } from "./supabase";

export type Story = {
  id: string;
  userId: string;
  url: string;
  type: "image" | "video";
  caption: string | null;
  createdAt: string;
  seen: boolean;
  overlay: StoryOverlay | null;
  /** "close_friends" for a close friends story; such a story can't be shared on. */
  audience: string;
};

/** What can be tapped on a story (the web's stories.overlay); positions are 0..1 of the 9:16 frame. */
export type StoryOverlay = {
  poll?: { question: string; options: string[]; x: number; y: number };
  mentions?: { id: string; name: string; x: number; y: number }[];
  post_id?: string;
  /** Someone's story you put on yours ("From Ada"). */
  from?: { story_id: string; user_id: string; name: string };
};
export type StoryGroup = {
  userId: string;
  name: string;
  avatar: string | null;
  stories: Story[];
  unseen: boolean;
  /** You held their bubble and muted their stories: last in the row, no ring, skipped when watching. */
  muted: boolean;
  /** When their newest story went up. */
  latest: string;
};

type Row = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  caption: string | null;
  overlay: unknown;
  audience?: string | null;
  created_at: string;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
};

export const storiesKey = (me: string | null) => ["stories", me];

export function useStories(me: string | null) {
  return useQuery({
    queryKey: storiesKey(me),
    enabled: !!me,
    staleTime: 60_000,
    queryFn: async (): Promise<StoryGroup[]> => {
      const { data: f } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .or(`user_id.eq.${me},friend_id.eq.${me}`)
        .eq("status", "accepted");
      const ids = [me!, ...(f ?? []).map((x) => (x.user_id === me ? x.friend_id : x.user_id))];
      const { data, error } = await supabase
        .from("stories")
        .select("id, user_id, media_url, media_type, caption, overlay, audience, created_at, profiles:user_id (full_name, avatar_url)")
        .in("user_id", ids)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: true });
      if (error) throw error;
      const rows = (data ?? []) as unknown as Row[];
      const { data: views } = rows.length
        ? await supabase
            .from("story_views")
            .select("story_id")
            .eq("viewer_id", me!)
            .in(
              "story_id",
              rows.map((r) => r.id)
            )
        : { data: [] as { story_id: string }[] };
      const seen = new Set((views ?? []).map((v) => v.story_id));
      // Muted people (nothing muted if the server doesn't have mutes yet).
      const { data: mutes } = await supabase.from("story_mutes").select("muted_id").eq("user_id", me!);
      const muted = new Set((mutes ?? []).map((m) => m.muted_id));
      const groups = new Map<string, StoryGroup>();
      for (const r of rows) {
        const g = groups.get(r.user_id) ?? {
          userId: r.user_id,
          name: r.profiles?.full_name || "Someone",
          avatar: r.profiles?.avatar_url ?? null,
          stories: [],
          unseen: false,
          muted: muted.has(r.user_id),
          latest: r.created_at,
        };
        const s: Story = {
          id: r.id,
          userId: r.user_id,
          url: r.media_url,
          type: r.media_type === "video" ? "video" : "image",
          caption: r.caption,
          overlay: readOverlay(r.overlay),
          audience: r.audience ?? "all",
          createdAt: r.created_at,
          seen: r.user_id === me || seen.has(r.id),
        };
        g.stories.push(s);
        if (!s.seen) g.unseen = true;
        if (r.created_at > g.latest) g.latest = r.created_at;
        groups.set(r.user_id, g);
      }
      // You first; then stories you haven't watched, newest first; then watched ones, newest
      // first; muted people last.
      const rank = (g: StoryGroup) => (g.userId === me ? 0 : g.muted ? 3 : g.unseen ? 1 : 2);
      return [...groups.values()].sort((a, b) => rank(a) - rank(b) || (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : 0));
    },
  });
}

/** Mute or unmute someone's stories. The row changes at once; the server keeps it for your other phones. */
export async function setStoryMuted(me: string, who: string, mute: boolean) {
  queryClient.setQueryData<StoryGroup[]>(storiesKey(me), (gs) => gs?.map((g) => (g.userId === who ? { ...g, muted: mute } : g)));
  const { error } = mute
    ? await supabase.from("story_mutes").upsert({ user_id: me, muted_id: who })
    : await supabase.from("story_mutes").delete().eq("user_id", me).eq("muted_id", who);
  await queryClient.invalidateQueries({ queryKey: storiesKey(me) });
  if (error) throw error;
}

/** A friend's new story (or one taken down) shows in the row straight away. */
export function useStoriesLive(me: string | null) {
  useEffect(() => {
    if (!me) return;
    const ch = supabase
      .channel(`native-stories-${me}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, (p) => {
        const row = (p.new && "user_id" in p.new ? p.new : p.old) as { id?: string; user_id?: string };
        const shown = queryClient.getQueryData<StoryGroup[]>(storiesKey(me)) ?? [];
        const ours = (who?: string) => !!who && (who === me || shown.some((g) => g.userId === who));
        const again = () => queryClient.invalidateQueries({ queryKey: storiesKey(me) });
        // A story taken down that's in the row, or a new one from you or a friend.
        if (shown.some((g) => g.stories.some((st) => st.id === row.id)) || ours(row.user_id)) return void again();
        if (row.user_id)
          myFriendIds(me)
            .then((ids) => {
              if (ids.has(row.user_id!)) again();
            })
            .catch(() => {});
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me]);
}

/** Marks a story watched, here and on the server, so its ring fades. */
export function useMarkSeen(me: string | null) {
  const qc = useQueryClient();
  return (story: Story) => {
    if (!me || story.seen || story.userId === me) return;
    qc.setQueryData<StoryGroup[]>(storiesKey(me), (gs) =>
      gs?.map((g) => {
        if (g.userId !== story.userId) return g;
        const stories = g.stories.map((s) => (s.id === story.id ? { ...s, seen: true } : s));
        return { ...g, stories, unseen: stories.some((s) => !s.seen) };
      })
    );
    supabase
      .from("story_views")
      .insert({ story_id: story.id, viewer_id: me })
      .then(() => {});
  };
}

/** The overlay from the database, or nothing if it isn't one we understand (the web's rules). */
export function readOverlay(value: unknown): StoryOverlay | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const out: StoryOverlay = {};
  const p = v.poll as Record<string, unknown> | undefined;
  if (p && typeof p.question === "string" && Array.isArray(p.options) && p.options.length >= 2) {
    out.poll = { question: p.question, options: p.options.slice(0, 4).map(String), x: Number(p.x) || 0.5, y: Number(p.y) || 0.5 };
  }
  if (Array.isArray(v.mentions)) {
    out.mentions = v.mentions
      .filter((m): m is Record<string, unknown> => !!m && typeof m === "object" && typeof (m as Record<string, unknown>).id === "string")
      .map((m) => ({ id: String(m.id), name: String(m.name ?? ""), x: Number(m.x) || 0.5, y: Number(m.y) || 0.5 }));
  }
  if (typeof v.post_id === "string") out.post_id = v.post_id;
  const f = v.from as Record<string, unknown> | undefined;
  if (f && typeof f === "object" && typeof f.user_id === "string") {
    out.from = { story_id: String(f.story_id ?? ""), user_id: f.user_id, name: String(f.name ?? "") || "Someone" };
  }
  return out.poll || out.mentions?.length || out.post_id || out.from ? out : null;
}

export async function addStory(
  me: string,
  url: string,
  type: "image" | "video",
  extra: { caption?: string | null; overlay?: StoryOverlay | null; closeFriends?: boolean } = {}
) {
  const { error } = await supabase.from("stories").insert({
    user_id: me,
    media_url: url,
    media_type: type,
    caption: extra.caption?.trim() || null,
    ...(extra.overlay ? { overlay: extra.overlay } : {}),
    ...(extra.closeFriends ? { audience: "close_friends" } : {}),
  });
  if (error) throw error;
}

export async function deleteStory(me: string, id: string) {
  const { error } = await supabase.from("stories").delete().eq("id", id).eq("user_id", me);
  if (error) throw error;
}

/** A reply goes to their chat with a small picture of the story, as on the web. */
export async function replyToStory(me: string, story: Story, text: string) {
  const { error } = await supabase.from("messages").insert({
    sender_id: me,
    receiver_id: story.userId,
    content: `💬 Replied to your story: "${text}"`,
    image_url: storyReplyImage(story.url, story.type),
  });
  if (error) throw error;
}

/** Picks one photo, uploads it and posts it as your story. False if you picked nothing. */
export async function pickAndPostPhotoStory(me: string): Promise<boolean> {
  const picked = await pickPhotos(1);
  if (!picked?.[0]) return false;
  const p = await preparePhoto(picked[0].uri, picked[0].width, picked[0].height, 1600);
  const url = await uploadPhoto("post-images", p);
  rememberLocal(url, p.uri);
  await addStory(me, url, "image");
  return true;
}

/** The faces you can send on someone's story, as the web names them. */
export const STORY_FACES: Record<string, string> = { like: "👍", haha: "😂", love: "❤️", wow: "😮", fire: "🔥" };

/** A face on someone's story: kept on the story, and sent to their chat with its picture, as on the web. */
export async function reactToStory(me: string, story: Story, type: string) {
  await supabase.from("story_reactions").delete().eq("story_id", story.id).eq("user_id", me);
  const [r, m] = await Promise.all([
    supabase.from("story_reactions").insert({ story_id: story.id, user_id: me, reaction_type: type }),
    supabase.from("messages").insert({
      sender_id: me,
      receiver_id: story.userId,
      content: `${STORY_FACES[type] ?? "❤️"} Reacted to your story`,
      image_url: storyReplyImage(story.url, story.type),
    }),
  ]);
  if (r.error) throw r.error;
  if (m.error) throw m.error;
}

/** Takes your heart off a story (the message already sent stays, as on WhatsApp). */
export async function unreactStory(me: string, storyId: string) {
  const { error } = await supabase.from("story_reactions").delete().eq("story_id", storyId).eq("user_id", me);
  if (error) throw error;
}

export async function myStoryReaction(me: string, storyId: string): Promise<string | null> {
  const { data } = await supabase.from("story_reactions").select("reaction_type").eq("story_id", storyId).eq("user_id", me).maybeSingle();
  return data?.reaction_type ?? null;
}

export type StoryViewer = { id: string; name: string; avatar: string | null; at: string };

/** Who watched one of your stories, newest first (only you can read this). */
export async function storyViewers(storyId: string, me: string): Promise<StoryViewer[]> {
  const { data: views } = await supabase
    .from("story_views")
    .select("viewer_id, viewed_at")
    .eq("story_id", storyId)
    .neq("viewer_id", me)
    .order("viewed_at", { ascending: false })
    .limit(200);
  if (!views?.length) return [];
  const { data: people } = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url")
    .in(
      "id",
      views.map((v) => v.viewer_id)
    );
  const byId = new Map((people ?? []).map((p) => [p.id, p]));
  return views.flatMap((v) => {
    const p = byId.get(v.viewer_id);
    return p ? [{ id: p.id, name: p.full_name || "Someone", avatar: p.avatar_url, at: v.viewed_at }] : [];
  });
}

/** Your close friends: the friends who see the stories you share to Close friends. Only you see this list. */
export function useCloseFriends(me: string | null) {
  return useQuery({
    queryKey: ["close-friends", me],
    enabled: !!me,
    queryFn: async (): Promise<Set<string>> => {
      const { data } = await supabase
        .from("close_friends" as never)
        .select("friend_id")
        .eq("user_id", me!);
      return new Set(((data ?? []) as { friend_id: string }[]).map((r) => r.friend_id));
    },
  });
}

export async function setCloseFriend(me: string, friend: string, on: boolean) {
  const { error } = on
    ? await supabase.from("close_friends" as never).insert({ user_id: me, friend_id: friend } as never)
    : await supabase
        .from("close_friends" as never)
        .delete()
        .eq("user_id", me)
        .eq("friend_id", friend);
  if (error && !(on && error.code === "23505")) throw error;
}

/** Close friends' own colour (green, as other apps use for it). */
export const CLOSE_GREEN = "hsl(145, 55%, 38%)";
