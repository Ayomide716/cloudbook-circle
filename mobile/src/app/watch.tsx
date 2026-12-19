import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { compactCount, shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { VideoCover } from "@/components/video/VideoCover";
import { openProfile } from "@/lib/nav";
import { minutes, prefetchWatch, useWatch, type WatchVideo } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { fillWatchCovers } from "@/lib/watch-covers";
import { useProgress, type Progress } from "@/lib/watch-progress";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, space, stagger } from "@/theme/tokens";

type Filter = "all" | "new" | "popular" | "continue" | `cat:${string}`;

const label = (c: string) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]/g, " ");

/**
 * Watch: longer videos, laid out as YouTube does. Chips along the top (All, Continue watching,
 * Newest, Most viewed and each category), then each video as a wide picture with its length and
 * how far you got, the poster's photo, the title, and who posted it, views and when.
 */
export default function Watch() {
  const q = useWatch();
  const me = useUserId();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const progress = useProgress();
  const [filter, setFilter] = useState<Filter>("all");
  useEffect(() => {
    if (me && q.data) fillWatchCovers(me, q.data).catch(() => {});
  }, [me, q.data]);

  const all = q.data ?? [];
  const unfinished = all.filter((v) => progress[v.id]).sort((a, b) => progress[b.id].updated - progress[a.id].updated);
  const categories = [...new Set(all.map((v) => v.category).filter((c): c is string => !!c))];
  const chips: { key: Filter; text: string }[] = [
    { key: "all", text: "All" },
    ...(unfinished.length ? [{ key: "continue" as const, text: "Continue watching" }] : []),
    { key: "new", text: "Newest" },
    { key: "popular", text: "Most viewed" },
    ...categories.map((c) => ({ key: `cat:${c}` as const, text: label(c) })),
  ];
  const shown =
    filter === "continue"
      ? unfinished
      : filter === "new"
        ? [...all].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        : filter === "popular"
          ? [...all].sort((a, b) => (b.views_count ?? 0) - (a.views_count ?? 0))
          : filter.startsWith("cat:")
            ? all.filter((v) => v.category === filter.slice(4))
            : all;
  const cardWidth = width - space.page * 2;

  return (
    <Screen title="Watch" back padded actions={<IconButton icon="Plus" label="Post a video" onPress={() => router.push("/watch-new")} />}>
      {all.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -space.page, marginBottom: 14 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: space.page }}
        >
          {chips.map((c) => {
            const on = filter === c.key;
            return (
              <PressableScale
                key={c.key}
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => setFilter(c.key)}
                style={[styles.chip, { backgroundColor: on ? colors.foreground : colors.secondary }]}
              >
                <Text style={styles.chipText} color={on ? colors.background : colors.foreground}>
                  {c.text}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      )}
      {q.isLoading ? (
        <View style={{ gap: 22 }}>
          {[0, 1].map((i) => (
            <View key={i} style={{ gap: 10 }}>
              <Skeleton w="100%" h={(cardWidth * 9) / 16} r={14} />
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Skeleton w={36} h={36} r={18} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Skeleton w="85%" h={12} />
                  <Skeleton w="50%" h={11} />
                </View>
              </View>
            </View>
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : all.length === 0 ? (
        <EmptyState icon="MonitorPlay" title="No videos yet" body="Longer videos people share show up here." />
      ) : shown.length === 0 ? (
        <EmptyState icon="MonitorPlay" title="Nothing here" body="No videos match this yet." />
      ) : (
        <View style={{ gap: 24 }}>
          {shown.map((v, i) => (
            <Animated.View key={v.id} entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)}>
              <VideoCard v={v} width={cardWidth} progress={progress[v.id]} />
            </Animated.View>
          ))}
        </View>
      )}
    </Screen>
  );
}

function VideoCard({ v, width, progress }: { v: WatchVideo; width: number; progress?: Progress }) {
  const { colors } = useTheme();
  const open = () => router.push({ pathname: "/watch/[id]", params: { id: v.id } });
  return (
    <View style={{ gap: 10 }}>
      <PressableScale scaleTo={0.985} onPressIn={() => prefetchWatch(v.id)} onPress={open} accessibilityLabel={v.title}>
        <View style={[styles.thumb, { width, height: (width * 9) / 16, backgroundColor: colors.secondary }]}>
          {v.thumbnail_url ? (
            <Image source={{ uri: v.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={v.id} />
          ) : (
            <VideoCover id={v.id} url={v.video_url} thumb={null} title={v.title} />
          )}
          {!!v.duration && (
            <View style={styles.duration}>
              <Text style={styles.durationText} color="#fff">
                {minutes(v.duration)}
              </Text>
            </View>
          )}
          {/* How far you got. */}
          {progress && (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.min(100, (progress.at / progress.duration) * 100)}%` }]} />
            </View>
          )}
        </View>
      </PressableScale>
      <View style={styles.meta}>
        <PressableScale scaleTo={0.92} onPress={() => openProfile(v.user_id)} accessibilityLabel={`${v.profiles?.full_name ?? "Someone"}'s profile`}>
          <Avatar uri={v.profiles?.avatar_url} name={v.profiles?.full_name} size={36} />
        </PressableScale>
        <PressableScale scaleTo={0.99} onPress={open} style={{ flex: 1, gap: 3 }}>
          <Text variant="name" numberOfLines={2} style={{ fontSize: 15.5, lineHeight: 21 }}>
            {v.title}
          </Text>
          <Text variant="second" tone="muted" numberOfLines={1} style={{ fontSize: 13 }}>
            {[v.profiles?.full_name, `${compactCount(v.views_count ?? 0)} views`, shortTime(v.created_at)].filter(Boolean).join(" · ")}
          </Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { height: 34, paddingHorizontal: 14, borderRadius: 10, justifyContent: "center" },
  chipText: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
  thumb: { borderRadius: 14, overflow: "hidden" },
  duration: {
    position: "absolute",
    right: 8,
    bottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "rgba(0,0,0,0.75)",
  },
  durationText: { fontFamily: fonts.sansSemiBold, fontSize: 12 },
  track: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: "rgba(255,255,255,0.35)" },
  fill: { height: 3, backgroundColor: "#D9774F" },
  meta: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
});
