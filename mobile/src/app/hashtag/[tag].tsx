import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { shortTime } from "@shared/time";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { Screen } from "@/components/Screen";
import { PostSkeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { WatchCover } from "@/components/video/WatchCover";
import { fetchPostsTagged, type Post } from "@/lib/feed";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { space } from "@/theme/tokens";

type Tab = "posts" | "reels" | "videos";

/** Whole-tag match, so #art doesn't bring up #artist. */
const whole = (tag: string) => new RegExp(`#${tag}(?![A-Za-z0-9_À-ɏͰ-ϿЀ-ӿ֐-ۿऀ-ॿ぀-ヿ一-鿿가-힯])`, "i");

/** Everything that uses a hashtag: posts, reels and Watch videos, newest first. */
export default function Hashtag() {
  const { tag: raw } = useLocalSearchParams<{ tag: string }>();
  const tag = (raw ?? "").replace(/^#/, "");
  const me = useUserId()!;
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>("posts");
  const [comments, setComments] = useState<Post | null>(null);
  const posts = useQuery({ queryKey: ["post-list", "tag", tag], queryFn: () => fetchPostsTagged(tag, me) });
  const reels = useQuery({
    queryKey: ["tag-reels", tag],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reels")
        .select("id, caption, thumbnail_url, created_at")
        .ilike("caption", `%#${tag}%`)
        .order("created_at", { ascending: false })
        .limit(60);
      if (error) throw error;
      return (data ?? []).filter((r) => whole(tag).test(r.caption ?? ""));
    },
  });
  const videos = useQuery({
    queryKey: ["tag-videos", tag],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("watch_videos")
        .select("id, title, description, thumbnail_url, created_at, views_count")
        .or(`title.ilike.%#${tag}%,description.ilike.%#${tag}%`)
        .order("created_at", { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []).filter((v) => whole(tag).test(`${v.title} ${v.description ?? ""}`));
    },
  });
  const counts = { posts: posts.data?.length ?? 0, reels: reels.data?.length ?? 0, videos: videos.data?.length ?? 0 };
  const tile = (width - space.page * 2 - 4) / 3;
  const current = tab === "posts" ? posts : tab === "reels" ? reels : videos;

  return (
    <Screen title={`#${tag}`} back padded>
      <Text variant="second" tone="muted" style={{ marginBottom: 10 }}>
        {[`${counts.posts} posts`, `${counts.reels} reels`, `${counts.videos} videos`].join(" · ")}
      </Text>
      <Chips
        value={tab}
        onChange={setTab}
        options={[
          { value: "posts", label: "Posts" },
          { value: "reels", label: "Reels" },
          { value: "videos", label: "Videos" },
        ]}
      />
      <View style={{ height: 12 }} />
      {current.isLoading ? (
        <PostSkeleton />
      ) : current.isError ? (
        <LoadError onRetry={() => current.refetch()} />
      ) : tab === "posts" ? (
        counts.posts === 0 ? (
          <EmptyState icon="Hash" title="No posts yet" body={`Posts with #${tag} show up here.`} />
        ) : (
          <View style={{ marginHorizontal: -space.page }}>
            {posts.data!.map((p) => (
              <PostCard key={p.id} post={p} userId={me} onComments={setComments} />
            ))}
          </View>
        )
      ) : tab === "reels" ? (
        counts.reels === 0 ? (
          <EmptyState icon="Film" title="No reels yet" body={`Reels with #${tag} show up here.`} />
        ) : (
          <View style={styles.grid}>
            {reels.data!.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                accessibilityLabel={r.caption ?? "Reel"}
                onPress={() => router.push({ pathname: "/(tabs)/reels", params: { reel: r.id } })}
                style={[styles.reel, { width: tile, height: tile * 1.6 }]}
              >
                {r.thumbnail_url ? (
                  <Image source={{ uri: r.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <View style={[StyleSheet.absoluteFill, styles.reelEmpty]}>
                    <Icon name="Play" size={22} color="#fff" solid />
                  </View>
                )}
              </Pressable>
            ))}
          </View>
        )
      ) : counts.videos === 0 ? (
        <EmptyState icon="MonitorPlay" title="No videos yet" body={`Watch videos with #${tag} show up here.`} />
      ) : (
        <View style={{ gap: 14 }}>
          {videos.data!.map((v) => (
            <Pressable
              key={v.id}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/watch/[id]", params: { id: v.id } })}
              style={{ gap: 8 }}
            >
              <View style={styles.cover}>
                {v.thumbnail_url ? (
                  <Image source={{ uri: v.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <WatchCover title={v.title} />
                )}
              </View>
              <Text variant="name" numberOfLines={2}>
                {v.title}
              </Text>
              <Text variant="second" tone="muted">
                {`${v.views_count ?? 0} views · ${shortTime(v.created_at)}`}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <CommentsSheet post={comments} userId={me} onClose={() => setComments(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 2 },
  reel: { borderRadius: 6, overflow: "hidden", backgroundColor: "#111" },
  reelEmpty: { alignItems: "center", justifyContent: "center" },
  cover: { aspectRatio: 16 / 9, borderRadius: 14, overflow: "hidden", backgroundColor: "#111" },
});
