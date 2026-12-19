import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { openReel } from "@/lib/nav";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { smallPhoto } from "@shared/photo-sizes";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { VideoCover } from "@/components/video/VideoCover";
import { useSuggestions } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

type Tile =
  | { kind: "post"; id: string; photo: string }
  | { kind: "reel"; id: string; thumb: string | null }
  | { kind: "watch"; id: string; thumb: string | null; url: string; title: string };

/** Popular public photos from the last two weeks (not yours), most liked and talked about first. */
async function popularPhotos(me: string): Promise<Tile[]> {
  const since = new Date(Date.now() - 14 * 24 * 3600_000).toISOString();
  const { data, error } = await supabase
    .from("posts")
    .select("id, user_id, image_url, image_urls, created_at, audience, comments (count)")
    .eq("audience", "public")
    .neq("user_id", me)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(80);
  if (error) throw error;
  const rows = (data ?? []).filter((p) => p.image_urls?.length || p.image_url);
  if (!rows.length) return [];
  const { data: reacts } = await supabase
    .from("reactions")
    .select("post_id")
    .in(
      "post_id",
      rows.map((p) => p.id)
    );
  const likes = new Map<string, number>();
  for (const r of reacts ?? []) likes.set(r.post_id, (likes.get(r.post_id) ?? 0) + 1);
  const now = Date.now();
  return rows
    .map((p) => {
      const comments = (p.comments as unknown as { count: number }[])?.[0]?.count ?? 0;
      const ageDays = (now - new Date(p.created_at ?? now).getTime()) / 86_400_000;
      return { p, score: 2 * (likes.get(p.id) ?? 0) + 3 * comments + 6 * Math.exp(-ageDays / 3) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map(({ p }) => ({ kind: "post" as const, id: p.id, photo: (p.image_urls?.[0] ?? p.image_url)! }));
}

/** Reels and Watch videos, ranked by For You (falls back to newest if For You isn't set up). */
async function popularVideos(): Promise<{ reels: Tile[]; watch: Tile[] }> {
  const [r, w] = await Promise.all([
    supabase.rpc("for_you_reels", { _limit: 12, _exclude: [] }),
    supabase.rpc("for_you_watch", { _limit: 6, _exclude: [] }),
  ]);
  const reelIds = (r.data ?? []).map((x) => x.id);
  const watchIds = (w.data ?? []).map((x) => x.id);
  const [reels, watch] = await Promise.all([
    reelIds.length
      ? supabase.from("reels").select("id, thumbnail_url").in("id", reelIds)
      : supabase.from("reels").select("id, thumbnail_url").order("created_at", { ascending: false }).limit(12),
    watchIds.length
      ? supabase.from("watch_videos").select("id, thumbnail_url, video_url, title").in("id", watchIds)
      : supabase.from("watch_videos").select("id, thumbnail_url, video_url, title").order("created_at", { ascending: false }).limit(6),
  ]);
  const order = (ids: string[], id: string) => (ids.length ? ids.indexOf(id) : 0);
  return {
    reels: (reels.data ?? [])
      .sort((a, b) => order(reelIds, a.id) - order(reelIds, b.id))
      .map((x) => ({ kind: "reel" as const, id: x.id, thumb: x.thumbnail_url })),
    watch: (watch.data ?? [])
      .sort((a, b) => order(watchIds, a.id) - order(watchIds, b.id))
      .map((x) => ({ kind: "watch" as const, id: x.id, thumb: x.thumbnail_url, url: x.video_url, title: x.title })),
  };
}

/**
 * More to see below Popular now, page after page: public photo posts older than the last one
 * shown, with reels and Watch videos from the same time mixed in. A page with nothing new ends it.
 */
const MORE = 24;
async function morePage(me: string, before: string): Promise<{ tiles: Tile[]; next: string | null }> {
  const { data: posts } = await supabase
    .from("posts")
    .select("id, user_id, image_url, image_urls, created_at, audience")
    .eq("audience", "public")
    .neq("user_id", me)
    .lt("created_at", before)
    .order("created_at", { ascending: false })
    .limit(MORE * 2);
  const withPhoto = (posts ?? []).filter((p) => p.image_urls?.length || p.image_url).slice(0, MORE);
  const oldest = (posts ?? []).length ? (posts ?? [])[(posts ?? []).length - 1].created_at : null;
  const since = oldest ?? new Date(0).toISOString();
  const [reels, watch] = await Promise.all([
    supabase.from("reels").select("id, thumbnail_url").lt("created_at", before).gte("created_at", since).order("created_at", { ascending: false }).limit(10),
    supabase
      .from("watch_videos")
      .select("id, thumbnail_url, video_url, title")
      .lt("created_at", before)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(4),
  ]);
  const tiles = mix(
    withPhoto.map((p) => ({ kind: "post" as const, id: p.id, photo: (p.image_urls?.[0] ?? p.image_url)! })),
    (reels.data ?? []).map((x) => ({ kind: "reel" as const, id: x.id, thumb: x.thumbnail_url })),
    (watch.data ?? []).map((x) => ({ kind: "watch" as const, id: x.id, thumb: x.thumbnail_url, url: x.video_url, title: x.title }))
  );
  // Fewer posts than asked for: that's the end of them.
  return { tiles, next: (posts ?? []).length < MORE * 2 || !oldest ? null : oldest };
}

/** Photos, with a reel after every two and a Watch video after every five, like Instagram's grid. */
function mix(photos: Tile[], reels: Tile[], watch: Tile[]): Tile[] {
  const out: Tile[] = [];
  let r = 0;
  let w = 0;
  photos.forEach((p, i) => {
    out.push(p);
    if (i % 2 === 1 && r < reels.length) out.push(reels[r++]);
    if (i % 5 === 4 && w < watch.length) out.push(watch[w++]);
  });
  return [...out, ...reels.slice(r), ...watch.slice(w)];
}

/**
 * Explore: what's going on beyond your friends. Search sits on Home, so this is for finding
 * things: trending hashtags, people you may know, then a grid of popular photos, reels and Watch
 * videos.
 */
export default function Explore() {
  const { colors } = useTheme();
  const me = useUserId()!;
  const { width } = useWindowDimensions();
  const tile = (width - space.page * 2 - 4) / 3;
  const tags = useQuery({
    queryKey: ["explore-tags"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.rpc("trending_hashtags", { _days: 7, _limit: 12 });
      return (data ?? []).map((t) => ({ tag: t.tag.replace(/^#/, ""), posts: Number(t.posts) }));
    },
  });
  const people = useSuggestions(me);
  const grid = useQuery({
    queryKey: ["explore-grid", me],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [photos, videos] = await Promise.all([popularPhotos(me), popularVideos()]);
      return mix(photos, videos.reels, videos.watch);
    },
  });

  // Past Popular now: older photos, reels and videos, page by page as you scroll.
  const more = useInfiniteQuery({
    queryKey: ["explore-more", me],
    enabled: !!grid.data,
    staleTime: 5 * 60_000,
    initialPageParam: new Date().toISOString(),
    queryFn: ({ pageParam }) => morePage(me, pageParam),
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const shown = new Set((grid.data ?? []).map((t) => `${t.kind}-${t.id}`));
  const extra: Tile[] = [];
  for (const page of more.data?.pages ?? [])
    for (const t of page.tiles) {
      const k = `${t.kind}-${t.id}`;
      if (shown.has(k)) continue;
      shown.add(k);
      extra.push(t);
    }
  const tiles = [...(grid.data ?? []), ...extra];
  const loadMore = () => {
    if (more.hasNextPage && !more.isFetchingNextPage) more.fetchNextPage();
  };

  const open = (t: Tile) => {
    if (t.kind === "post") router.push({ pathname: "/post/[id]", params: { id: t.id } });
    else if (t.kind === "reel") openReel(t.id);
    else router.push({ pathname: "/watch/[id]", params: { id: t.id } });
  };

  return (
    <Screen title="Explore" back padded onNearEnd={loadMore}>
      {(tags.data?.length ?? 0) > 0 && (
        <View style={styles.section}>
          <Text variant="sectionTitle">Trending</Text>
          <View style={styles.tags}>
            {tags.data!.map((t) => (
              <PressableScale
                key={t.tag}
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityLabel={`#${t.tag}, ${t.posts} posts`}
                onPress={() => router.push({ pathname: "/hashtag/[tag]", params: { tag: t.tag } })}
                style={[styles.tag, { backgroundColor: colors.secondary }]}
              >
                <Text style={styles.tagText}>#{t.tag}</Text>
                <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                  {t.posts}
                </Text>
              </PressableScale>
            ))}
          </View>
        </View>
      )}

      {(people.data?.length ?? 0) > 0 && (
        <View style={styles.section}>
          <Text variant="sectionTitle">People you may know</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -space.page }}
            contentContainerStyle={styles.people}
          >
            {people.data!.slice(0, 12).map((p) => (
              <PressableScale
                key={p.id}
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityLabel={`Open ${p.full_name}'s profile`}
                onPress={() => router.push({ pathname: "/profile/[id]", params: { id: p.id } })}
                style={[styles.person, { backgroundColor: colors.secondary }]}
              >
                <Avatar uri={p.avatar_url} name={p.full_name} size={58} />
                <Text variant="second" numberOfLines={1} style={{ fontFamily: fonts.sansMedium, textAlign: "center" }}>
                  {p.full_name}
                </Text>
              </PressableScale>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={styles.section}>
        <Text variant="sectionTitle">Popular now</Text>
        {grid.isLoading ? (
          <View style={styles.grid}>
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} w={tile} h={tile} r={6} />
            ))}
          </View>
        ) : grid.isError ? (
          <LoadError onRetry={() => grid.refetch()} />
        ) : !grid.data?.length ? (
          <EmptyState icon="Compass" title="Nothing here yet" body="Popular photos, reels and videos show up here." />
        ) : (
          <View style={styles.grid}>
            {tiles.map((t) => (
              <Pressable
                key={`${t.kind}-${t.id}`}
                accessibilityRole="button"
                accessibilityLabel={t.kind === "post" ? "Photo post" : t.kind === "reel" ? "Reel" : "Watch video"}
                onPress={() => open(t)}
                style={[styles.cell, { width: tile, height: tile }]}
              >
                {t.kind === "post" ? (
                  <Image
                    source={{ uri: smallPhoto(t.photo) }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={t.id}
                  />
                ) : t.kind === "watch" && !t.thumb ? (
                  <VideoCover id={t.id} url={t.url} thumb={null} title={t.title} />
                ) : t.thumb ? (
                  <Image
                    source={{ uri: t.thumb }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={t.id}
                  />
                ) : null}
                {t.kind !== "post" && <Badge icon={t.kind === "reel" ? "Film" : "MonitorPlay"} />}
              </Pressable>
            ))}
          </View>
        )}
        {more.isFetchingNextPage && (
          <View style={styles.grid}>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} w={tile} h={tile} r={6} />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

function Badge({ icon }: { icon: IconName }) {
  return (
    <View style={styles.badge} pointerEvents="none">
      <Icon name={icon} size={16} color="#fff" solid />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, marginBottom: 22 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17 },
  tagText: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
  people: { gap: 10, paddingHorizontal: space.page },
  person: { width: 104, alignItems: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 8, borderRadius: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 2 },
  cell: { borderRadius: 6, overflow: "hidden", backgroundColor: "#111" },
  badge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
});
