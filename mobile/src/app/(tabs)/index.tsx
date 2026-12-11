import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { NewPostsPill } from "@/components/post/NewPostsPill";
import { PostCard } from "@/components/post/PostCard";
import { PressableScale } from "@/components/PressableScale";
import { PostSkeleton, StoriesSkeleton } from "@/components/Skeleton";
import { useBottomSpace, useTabBar } from "@/components/TabBarContext";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Wordmark } from "@/components/Wordmark";
import { setPendingPhotos } from "@/lib/compose-store";
import { useFeed, type Post } from "@/lib/feed";
import { haptic } from "@/lib/haptics";
import { pickPhotos } from "@/lib/pick";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { onTabReselect } from "@/lib/tab-events";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, space } from "@/theme/tokens";

const TOP_BAR = 52;
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<Post>);

/**
 * Home: the top bar (hides as you scroll down, returns as you scroll up), your story bubble,
 * the composer bar and the feed. Pull to refresh; tap Home again to go back to the top.
 */
export default function Home() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const tabBar = useTabBar();
  const toast = useToast();
  const userId = useUserId();
  const me = useMyProfile().data;
  useSystemBars();
  const feed = useFeed(userId, "foryou");
  const [refreshing, setRefreshing] = useState(false);
  const [commentsFor, setCommentsFor] = useState<Post | null>(null);
  const shift = useSharedValue(0);
  const y = useSharedValue(0);
  const list = useRef<FlashListRef<Post>>(null);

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
    haptic.light();
    await feed.refetch();
    setRefreshing(false);
    playSound("pop");
  }, [feed]);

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
      <View style={styles.stories}>
        <PressableScale scaleTo={0.95} style={styles.storyBubble} onPress={() => toast.show("Stories come in stage 4")}>
          <View>
            <Avatar uri={me?.avatar_url} name={me?.full_name} size={64} ring="hairline" />
            <View style={[styles.plus, { backgroundColor: colors.foreground, borderColor: colors.background }]}>
              <Icon name="Plus" size={12} color={colors.background} />
            </View>
          </View>
          <Text variant="second" numberOfLines={1} style={{ fontSize: 12 }}>
            Your story
          </Text>
        </PressableScale>
      </View>
      <View style={[styles.composer, { borderColor: colors.border }]}>
        <Avatar uri={me?.avatar_url} name={me?.full_name} size={40} />
        <PressableScale scaleTo={0.985} onPress={openComposer} style={[styles.field, { backgroundColor: colors.secondary }]}>
          <Text variant="body" tone="muted">
            What's on your mind?
          </Text>
        </PressableScale>
        <IconButton icon="Images" label="Add photos" variant="plain" onPress={photoFirst} />
      </View>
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
        <AnimatedFlashList
          ref={list}
          data={feed.data ?? []}
          keyExtractor={(p) => p.id}
          renderItem={({ item }) => <PostCard post={item} userId={userId!} onComments={setCommentsFor} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              icon="Users"
              title="Your feed is quiet"
              body="Add a few friends and their posts will show up here."
              action={{ label: "Find friends", onPress: () => toast.show("Friends come in stage 5") }}
            />
          }
          onEndReached={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
          onEndReachedThreshold={0.6}
          ListFooterComponent={feed.isFetchingNextPage ? <PostSkeleton /> : null}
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
          <IconButton icon="Search" label="Search" onPress={() => toast.show("Search comes in stage 5")} />
          <IconButton icon="Bell" label="Notifications" onPress={() => toast.show("Notifications come in stage 5")} />
        </View>
      </Animated.View>

      {userId && (
        <NewPostsPill
          userId={userId}
          top={insets.top + TOP_BAR + 10}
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
  stories: { flexDirection: "row", paddingHorizontal: space.page, paddingVertical: 12, gap: 14 },
  storyBubble: { alignItems: "center", gap: 6, width: 70 },
  plus: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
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
