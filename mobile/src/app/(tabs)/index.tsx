import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { AdCard } from "@/components/ads/AdCard";
import { useAdsForMe, type ShownAd } from "@/lib/ads";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Extrapolation,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { openProfile } from "@/lib/nav";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { welcomeDoneKey } from "../welcome";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { StoriesRow } from "@/components/stories/StoriesRow";
import { AnnouncementCard, BirthdaysCard, MemoriesCard } from "@/components/home/HomeCards";
import { FinishProfileCard } from "@/components/home/FinishProfile";
import { scheduleReminders } from "@/lib/reminders";
import { NewPostsPill } from "@/components/post/NewPostsPill";
import { VideoFocus } from "@/components/post/FeedVideo";
import { PostCard } from "@/components/post/PostCard";
import { PressableScale } from "@/components/PressableScale";
import { PostSkeleton, StoriesSkeleton } from "@/components/Skeleton";
import { useBottomSpace, useTabBar } from "@/components/TabBarContext";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { Wordmark } from "@/components/Wordmark";
import { setPendingPhotos } from "@/lib/compose-store";
import { useFeed, type Post } from "@/lib/feed";
import { haptic } from "@/lib/haptics";
import { pickPhotos } from "@/lib/pick";
import { useUnreadCount } from "@/lib/notifications";
import { queryClient } from "@/lib/query";
import { storiesKey } from "@/lib/stories";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { useScreenActive } from "@/lib/screen-active";
import { onTabReselect } from "@/lib/tab-events";
import { useSystemBars } from "@/lib/system-bars";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, space } from "@/theme/tokens";

const TOP_BAR = 52;
/** A post, or an ad placed among them. */
type FeedItem = Post | (ShownAd & { __ad: string });
const isAd = (i: FeedItem): i is ShownAd & { __ad: string } => "__ad" in i;
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<FeedItem>);

/**
 * Home: the top bar (hides as you scroll down, returns as you scroll up), your story bubble,
 * the composer bar and the feed. Pull to refresh; tap Home again to go back to the top.
 */
export default function Home() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const tabBar = useTabBar();
  const userId = useUserId();
  const unread = useUnreadCount(userId).data ?? 0;
  const me = useMyProfile().data;
  useSystemBars();
  const feed = useFeed(userId, "foryou");
  // Refreshing clears the "New posts" pill.
  const [clearedAt, setClearedAt] = useState(0);
  // A new account (under a week old) gets the welcome once, as on the web.
  useEffect(() => {
    if (!me?.id || !me.created_at) return;
    if (Date.now() - Date.parse(me.created_at) > 7 * 864e5) return;
    AsyncStorage.getItem(welcomeDoneKey(me.id))
      .then((done) => {
        if (!done) router.push("/welcome");
      })
      .catch(() => {});
  }, [me?.id, me?.created_at]);
  // Friends' birthdays and memories as morning reminders, worked out once a day.
  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => scheduleReminders(userId).catch(() => {}), 8000);
    return () => clearTimeout(t);
  }, [userId]);
  const [refreshing, setRefreshing] = useState(false);
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  const shift = useSharedValue(0);
  const y = useSharedValue(0);
  const list = useRef<FlashListRef<FeedItem>>(null);
  // Ads go in after the third post and then after every sixth, never two together.
  const ads = useAdsForMe(userId, "feed").data;
  const items = useMemo<FeedItem[]>(() => {
    const posts = feed.data ?? [];
    if (!ads?.length || posts.length < 3) return posts;
    const out: FeedItem[] = [];
    let n = 0;
    posts.forEach((p, i) => {
      out.push(p);
      if (i === 2 || (i > 2 && (i - 2) % 6 === 0)) {
        const ad = ads[n % ads.length];
        out.push({ ...ad, __ad: `ad-${ad.id}-${n}` });
        n++;
      }
    });
    return out;
  }, [feed.data, ads]);
  // The video post most in view plays by itself (muted) while Home is on screen.
  const onScreen = useScreenActive("/");
  const [inView, setInView] = useState<string | null>(null);
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: FeedItem; isViewable: boolean }[] }) => {
    const v = viewableItems.find(
      (t) => t.isViewable && t.item && (isAd(t.item) ? t.item.media.some((m) => m.type === "video") : !!t.item.video_url)
    );
    setInView(v ? v.item.id : null);
  }).current;

  useEffect(
    () =>
      onTabReselect((t) => {
        if (t !== "home") return;
        if (y.value > 4) list.current?.scrollToOffset({ offset: 0, animated: true });
        else refresh();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setClearedAt(Date.now());
    haptic.refresh();
    // The stories row comes along with the feed.
    await Promise.all([feed.refetch(), queryClient.refetchQueries({ queryKey: storiesKey(userId) }).catch(() => {})]);
    setRefreshing(false);
    playSound("pop");
  }, [feed, userId]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e, ctx: { last?: number }) => {
      const now = e.contentOffset.y;
      const d = now - (ctx.last ?? now);
      ctx.last = now;
      y.value = now;
      shift.value = now <= 0 ? 0 : Math.min(TOP_BAR + insets.top, Math.max(0, shift.value + d));
      if (tabBar) {
        if (now < 80 || d < -6) {
          if (tabBar.slim.value === 1) tabBar.slim.value = withTiming(0, { duration: 360, easing: ease.out });
        } else if (d > 6 && tabBar.slim.value === 0) tabBar.slim.value = withTiming(1, { duration: 360, easing: ease.out });
      }
    },
  });
  const bar = useAnimatedStyle(() => ({ transform: [{ translateY: -shift.value }] }));
  const fill = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, 12], [0, 1], Extrapolation.CLAMP) }));

  const openComposer = () => router.push("/compose");
  const photoFirst = async () => {
    const picked = await pickPhotos(10);
    if (picked?.length) {
      setPendingPhotos(picked);
      router.push("/compose");
    }
  };

  const header = (
    <View>
      <StoriesRow />
      <View style={[styles.composer, { borderColor: colors.border }]}>
        <PressableScale scaleTo={0.94} accessibilityLabel="Your profile" onPress={() => openProfile(me?.id)}>
          <Avatar uri={me?.avatar_url} name={me?.full_name} size={40} />
        </PressableScale>
        <PressableScale scaleTo={0.985} onPress={openComposer} style={[styles.field, { backgroundColor: colors.secondary }]}>
          <Text variant="body" tone="muted">
            What's on your mind?
          </Text>
        </PressableScale>
        <IconButton icon="Images" label="Add photos" variant="plain" onPress={photoFirst} />
        <IconButton
          icon="Video"
          label="Add a video"
          variant="plain"
          onPress={() => {
            router.push({ pathname: "/compose", params: { add: "video" } });
          }}
        />
      </View>
      {userId && <AnnouncementCard me={userId} />}
      {userId && <FinishProfileCard me={userId} />}
      {userId && <BirthdaysCard me={userId} />}
      {userId && <MemoriesCard me={userId} />}
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      {feed.isLoading ? (
        <View style={{ paddingTop: insets.top + TOP_BAR }}>
          <StoriesSkeleton />
          <PostSkeleton />
          <PostSkeleton />
        </View>
      ) : feed.isError && !feed.data ? (
        <View style={{ paddingTop: insets.top + TOP_BAR + 40 }}>
          <LoadError onRetry={() => feed.refetch()} />
        </View>
      ) : (
        <VideoFocus.Provider value={onScreen ? inView : null}>
          <AnimatedFlashList
            ref={list}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            data={items}
            keyExtractor={(p) => (isAd(p) ? p.__ad : p.id)}
            getItemType={(p) => (isAd(p) ? "ad" : "post")}
            renderItem={({ item }) =>
              isAd(item) ? <AdCard ad={item} /> : <PostCard post={item} userId={userId!} onComments={setCommentsFor} />
            }
            ListHeaderComponent={header}
            ListEmptyComponent={
              <EmptyState
                icon="Users"
                title="Your feed is quiet"
                body="Add a few friends and their posts will show up here."
                action={{ label: "Find friends", onPress: () => router.push("/friends") }}
              />
            }
            onEndReached={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
            onEndReachedThreshold={0.6}
            ListFooterComponent={
              feed.isFetchingNextPage ? (
                <PostSkeleton />
              ) : !feed.hasNextPage && items.length > 0 ? (
                <View style={styles.caughtUp}>
                  <View style={[styles.caughtIcon, { borderColor: colors.primary }]}>
                    <Icon name="Check" size={22} color={colors.primary} />
                  </View>
                  <Text variant="name">You're all caught up</Text>
                  <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
                    You've seen everything new. Pull down to check again.
                  </Text>
                </View>
              ) : null
            }
            onScroll={onScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: insets.top + TOP_BAR, paddingBottom: bottom }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                progressViewOffset={insets.top + TOP_BAR}
                tintColor={colors.mutedForeground}
                colors={[colors.primary]}
                progressBackgroundColor={colors.popover}
              />
            }
          />
        </VideoFocus.Provider>
      )}

      <View style={[styles.statusStrip, { height: insets.top, backgroundColor: colors.background }]} />
      <Animated.View style={[styles.top, { paddingTop: insets.top, height: insets.top + TOP_BAR }, bar]}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
            fill,
          ]}
        />
        <Wordmark />
        <View style={styles.actions}>
          <IconButton icon="Search" label="Search" onPress={() => router.push("/search")} />
          <IconButton icon="Bell" label="Notifications" badge={unread} onPress={() => router.push("/notifications")} />
        </View>
      </Animated.View>

      {userId && (
        <NewPostsPill
          userId={userId}
          top={insets.top + TOP_BAR + 10}
          clearedAt={clearedAt}
          onShow={() => {
            list.current?.scrollToOffset({ offset: 0, animated: true });
            feed.refetch();
          }}
        />
      )}
      {userId && <CommentsSheet post={commentsFor} userId={userId} onClose={() => setCommentsFor(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 },
  top: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.page,
    zIndex: 1,
  },
  actions: { flexDirection: "row", gap: 10 },
  caughtUp: { alignItems: "center", gap: 6, paddingVertical: 36, paddingHorizontal: 40 },
  caughtIcon: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  composer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: space.page,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  field: { flex: 1, height: 40, borderRadius: 20, justifyContent: "center", paddingHorizontal: 16 },
});
