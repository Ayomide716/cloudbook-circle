/**
 * Stories from you and your friends that haven't expired, grouped by person: you first, then
 * people with stories you haven't watched, then the rest. The same tables as the web app.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { storyReplyImage } from "@shared/story-reply";
import { preparePhoto, uploadMedia } from "./media";
import { pickPhotos } from "./pick";
import { supabase } from "./supabase";

export type Story = {
  id: string;
  userId: string;
  url: string;
  type: "image" | "video";
  caption: string | null;
  createdAt: string;
  seen: boolean;
};
export type StoryGroup = { userId: string; name: string; avatar: string | null; stories: Story[]; unseen: boolean };

type Row = {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  caption: string | null;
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
        .select("id, user_id, media_url, media_type, caption, created_at, profiles:user_id (full_name, avatar_url)")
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
      const groups = new Map<string, StoryGroup>();
      for (const r of rows) {
        const g = groups.get(r.user_id) ?? {
          userId: r.user_id,
          name: r.profiles?.full_name || "Someone",
          avatar: r.profiles?.avatar_url ?? null,
          stories: [],
          unseen: false,
        };
        const s: Story = {
          id: r.id,
          userId: r.user_id,
          url: r.media_url,
          type: r.media_type === "video" ? "video" : "image",
          caption: r.caption,
          createdAt: r.created_at,
          seen: r.user_id === me || seen.has(r.id),
        };
        g.stories.push(s);
        if (!s.seen) g.unseen = true;
        groups.set(r.user_id, g);
      }
      return [...groups.values()].sort((a, b) =>
        a.userId === me ? -1 : b.userId === me ? 1 : a.unseen === b.unseen ? 0 : a.unseen ? -1 : 1
      );
    },
  });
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

export async function addStory(me: string, url: string, type: "image" | "video") {
  const { error } = await supabase.from("stories").insert({ user_id: me, media_url: url, media_type: type, caption: null });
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
  const url = await uploadMedia("post-images", p.uri, "image/webp");
  await addStory(me, url, "image");
  return true;
}
