import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import * as ScreenOrientation from "expo-screen-orientation";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { BackHandler, FlatList, StyleSheet, useWindowDimensions, View } from "react-native";

type ViewToken = { index?: number | null; isViewable: boolean };
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { FullVideo } from "@/components/video/FullVideo";
import { closeMini, minimizeWatching, noteWatching } from "@/lib/mini-player";
import { fetchPost, type FeedPage, type Post } from "@/lib/feed";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";

/** Every post with a video that's in the app's lists right now, the feed first. */
function videosInCache(qc: ReturnType<typeof useQueryClient>): Post[] {
  const seen = new Set<string>();
  const out: Post[] = [];
  const add = (p: Post) => {
    if (p.video_url && !seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  };
  for (const [, data] of qc.getQueriesData<InfiniteData<FeedPage>>({ queryKey: ["feed"] }))
    data?.pages.forEach((pg) => pg.posts.forEach(add));
  for (const [, list] of qc.getQueriesData<Post[]>({ queryKey: ["post-list"] })) list?.forEach(add);
  for (const [, p] of qc.getQueriesData<Post | null>({ queryKey: ["post"] })) if (p) add(p);
  return out;
}

/**
 * A feed video full screen, as on Facebook: black, the video whole, and the next videos from
 * your feed a swipe up away. Turn the phone (or tap full width) for wide videos; swipe down on
 * the first one, the close button or Back returns to the same spot in the feed.
 */
export default function VideoPlayer() {
  const { id, t } = useLocalSearchParams<{ id: string; t?: string }>();
  const me = useUserId()!;
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  useSystemBars({ icons: "light", hideNavigationBar: true });

  // The list follows the cache, so a like here shows in the feed and the other way round.
  const subscribe = useCallback((fn: () => void) => qc.getQueryCache().subscribe(fn), [qc]);
  const version = useSyncExternalStore(
    subscribe,
    () =>
      qc.getQueryCache().getAll().length +
      ":" +
      qc
        .getQueryCache()
        .getAll()
        .reduce((n, q) => n + q.state.dataUpdatedAt, 0)
  );
  const [extra, setExtra] = useState<Post | null>(null);
  const videos = useMemo(() => {
    const all = videosInCache(qc);
    const at = all.findIndex((p) => p.id === id);
    if (at >= 0) return all.slice(at);
    return extra ? [extra] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc, id, extra, version]);
  useEffect(() => {
    if (videosInCache(qc).some((p) => p.id === id)) return;
    fetchPost(id, me)
      .then((p) => p && setExtra(p))
      .catch(() => {});
  }, [qc, id, me]);

  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [wide, setWide] = useState(false);
  const [comments, setComments] = useState<Post | null>(null);

  // Turning the phone works here; leaving puts the app back upright.
  useEffect(() => {
    ScreenOrientation.unlockAsync().catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);
  const toggleWide = () => {
    const next = !wide;
    setWide(next);
    ScreenOrientation.lockAsync(next ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT_UP)
      .then(() => {
        // Back to letting the phone decide once it's upright again.
        if (!next) ScreenOrientation.unlockAsync().catch(() => {});
      })
      .catch(() => {});
  };
  // Closing it just closes it. The mini player button keeps it playing in a corner, as on YouTube.
  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, []);
  const close = useCallback(() => {
    noteWatching(null);
    leave();
  }, [leave]);
  const toMini = useCallback(() => {
    if (wide) {
      setWide(false);
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    }
    minimizeWatching();
    leave();
  }, [leave, wide]);
  useEffect(() => {
    // Opening a video full screen takes over from the small player.
    closeMini();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (wide) toggleWide();
      else close();
      return true;
    });
    return () => sub.remove();
  });

  const onViewable = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const v = viewableItems.find((x) => x.isViewable);
    if (v?.index != null) setIndex(v.index);
  }, []);

  // Swipe down on the first video to close.
  const drop = useSharedValue(0);
  const pull = usePanGesture({
    activeOffsetY: [-1000, 18],
    failOffsetX: [-20, 20],
    enabled: index === 0 && !wide,
    onUpdate: (e) => {
      drop.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      if (e.translationY > 120 || e.velocityY > 900) {
        drop.value = withTiming(height, { duration: 200 });
        scheduleOnRN(close);
      } else drop.value = withSpring(0);
    },
  });
  const dropStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: drop.value }, { scale: 1 - Math.min(drop.value / height, 1) * 0.12 }],
    borderRadius: drop.value > 0 ? 24 : 0,
  }));

  return (
    <View style={styles.root}>
      <GestureDetector gesture={pull}>
        <Animated.View style={[styles.root, dropStyle, { overflow: "hidden" }]}>
          <FlatList
            data={videos}
            keyExtractor={(p) => p.id}
            pagingEnabled
            scrollEnabled={!wide}
            showsVerticalScrollIndicator={false}
            windowSize={3}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            renderItem={({ item, index: i }) => (
              <FullVideo
                post={item}
                userId={me}
                height={height}
                active={i === index && !comments}
                startAt={i === 0 && t ? Number(t) : 0}
                muted={muted}
                wide={wide}
                onToggleMute={() => setMuted((m) => !m)}
                onToggleWide={toggleWide}
                onClose={close}
                onMini={toMini}
                onComments={setComments}
              />
            )}
          />
        </Animated.View>
      </GestureDetector>
      <CommentsSheet post={comments} userId={me} onClose={() => setComments(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
});
