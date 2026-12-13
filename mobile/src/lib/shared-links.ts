/**
 * Ember posts, reels and Watch videos sent in a chat. The message carries the item's web link
 * (so the website and other apps show something sensible), and Ember draws it as a card.
 */
import { useQuery } from "@tanstack/react-query";
import { openReel } from "./nav";
import { router } from "expo-router";
import { WEB_URL } from "./links";
import { supabase } from "./supabase";

export type SharedKind = "post" | "reel" | "watch";
export type SharedRef = { kind: SharedKind; id: string };

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const host = WEB_URL.replace(/^https?:\/\//, "").replace(/[.]/g, "\\.");
const PATTERNS: [SharedKind, RegExp][] = [
  ["post", new RegExp(`https?://${host}/post/${ID}`, "i")],
  ["reel", new RegExp(`https?://${host}/reels/${ID}`, "i")],
  ["watch", new RegExp(`https?://${host}/watch\\?v=${ID}`, "i")],
];

export function sharedLink(ref: SharedRef) {
  return ref.kind === "post"
    ? `${WEB_URL}/post/${ref.id}`
    : ref.kind === "reel"
      ? `${WEB_URL}/reels/${ref.id}`
      : `${WEB_URL}/watch?v=${ref.id}`;
}

/** The Ember item a message shares, and the words sent with it, or null for an ordinary message. */
export function sharedOf(content: string | null | undefined): (SharedRef & { note: string }) | null {
  if (!content) return null;
  for (const [kind, re] of PATTERNS) {
    const m = content.match(re);
    if (m) return { kind, id: m[1].toLowerCase(), note: content.replace(m[0], "").trim() };
  }
  return null;
}

export function openShared(ref: SharedRef) {
  if (ref.kind === "post") router.push({ pathname: "/post/[id]", params: { id: ref.id } });
  else if (ref.kind === "reel") openReel(ref.id);
  else router.push({ pathname: "/watch/[id]", params: { id: ref.id } });
}

export type SharedPreview = { author: string; avatar: string | null; text: string; thumb: string | null; videoUrl: string | null } | null;

type Profile = { full_name: string | null; avatar_url: string | null } | null;

/** What the card shows: who made it, its words and a picture. Null when it's gone or hidden from you. */
export function useSharedPreview(ref: SharedRef | null) {
  return useQuery({
    queryKey: ["shared-preview", ref?.kind, ref?.id],
    enabled: !!ref,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<SharedPreview> => {
      if (!ref) return null;
      if (ref.kind === "post") {
        const { data } = await supabase
          .from("posts")
          .select("content, image_url, image_urls, video_url, profiles:user_id (full_name, avatar_url)")
          .eq("id", ref.id)
          .maybeSingle();
        if (!data) return null;
        const p = (data as unknown as { profiles: Profile }).profiles;
        return {
          author: p?.full_name || "Someone",
          avatar: p?.avatar_url ?? null,
          text: (data.content ?? "").replace(/@\[([^\]]+)\]\([^)]+\)/g, "@$1"),
          thumb: data.image_urls?.[0] ?? data.image_url ?? null,
          videoUrl: data.video_url ?? null,
        };
      }
      if (ref.kind === "reel") {
        const { data } = await supabase
          .from("reels")
          .select("caption, video_url, thumbnail_url, profiles:user_id (full_name, avatar_url)")
          .eq("id", ref.id)
          .maybeSingle();
        if (!data) return null;
        const p = (data as unknown as { profiles: Profile }).profiles;
        return {
          author: p?.full_name || "Someone",
          avatar: p?.avatar_url ?? null,
          text: data.caption ?? "",
          thumb: data.thumbnail_url ?? null,
          videoUrl: data.video_url ?? null,
        };
      }
      const { data } = await supabase
        .from("watch_videos")
        .select("title, video_url, thumbnail_url, profiles:user_id (full_name, avatar_url)")
        .eq("id", ref.id)
        .maybeSingle();
      if (!data) return null;
      const p = (data as unknown as { profiles: Profile }).profiles;
      return {
        author: p?.full_name || "Someone",
        avatar: p?.avatar_url ?? null,
        text: data.title ?? "",
        thumb: data.thumbnail_url ?? null,
        videoUrl: data.video_url ?? null,
      };
    },
  });
}
