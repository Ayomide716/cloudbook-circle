import { router } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { shortTime } from "@shared/time";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { VideoCover } from "@/components/video/VideoCover";
import { useUserId } from "@/lib/session";
import { fillWatchCovers } from "@/lib/watch-covers";
import { minutes, prefetchWatch, useWatch } from "@/lib/places";
import { ease, stagger } from "@/theme/tokens";

/** Watch: longer videos, newest first. Tap one to play it. */
export default function Watch() {
  const q = useWatch();
  const me = useUserId();
  useEffect(() => {
    if (me && q.data) fillWatchCovers(me, q.data).catch(() => {});
  }, [me, q.data]);
  return (
    <Screen title="Watch" back padded actions={<IconButton icon="Plus" label="Post a video" onPress={() => router.push("/watch-new")} />}>
      {q.isLoading ? (
        <View style={{ gap: 12 }}>
          {[0, 1].map((i) => (
            <Skeleton key={i} w="100%" h={250} r={16} />
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : (q.data ?? []).length === 0 ? (
        <EmptyState icon="MonitorPlay" title="No videos yet" body="Longer videos people share show up here." />
      ) : (
        <View style={{ gap: 12 }}>
          {q.data!.map((v, i) => (
            <Animated.View key={v.id} entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)}>
              <Card
                image={v.thumbnail_url}
                imageHeight={200}
                placeholder={<VideoCover id={v.id} url={v.video_url} thumb={v.thumbnail_url} title={v.title} duration={minutes(v.duration)} />}
                onPressIn={() => prefetchWatch(v.id)}
                onPress={() => router.push({ pathname: "/watch/[id]", params: { id: v.id } })}
              >
                <Text variant="name" numberOfLines={2} style={{ fontSize: 16 }}>
                  {v.title}
                </Text>
                <Text variant="second" tone="muted">
                  {[v.profiles?.full_name, `${v.views_count ?? 0} views`, shortTime(v.created_at), minutes(v.duration)]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </Card>
            </Animated.View>
          ))}
        </View>
      )}
    </Screen>
  );
}
