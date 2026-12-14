import { useEffect, useRef, type ComponentRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming, Extrapolation } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconButton } from "@/components/IconButton";
import { PostSkeleton, StoriesSkeleton } from "@/components/Skeleton";
import { useBottomSpace, useTabBar } from "@/components/TabBarContext";
import { Wordmark } from "@/components/Wordmark";
import { useToast } from "@/components/Toast";
import { onTabReselect } from "@/lib/tab-events";
import { useSystemBars } from "@/lib/system-bars";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, space } from "@/theme/tokens";

const TOP_BAR = 52;

/**
 * Home. The feed itself arrives with sign-in in the next stage; for now it shows its loading
 * state (grey shapes of the real page) under the real top bar, which hides as you scroll down
 * and comes back as you scroll up.
 */
export default function Home() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const tabBar = useTabBar();
  const toast = useToast();
  useSystemBars();
  const shift = useSharedValue(0);
  const y = useSharedValue(0);
  const ref = useRef<ComponentRef<typeof Animated.ScrollView>>(null);

  useEffect(() => onTabReselect((t) => t === "home" && ref.current?.scrollTo({ y: 0, animated: true })), []);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e, ctx: { last?: number }) => {
      const now = e.contentOffset.y;
      const d = now - (ctx.last ?? now);
      ctx.last = now;
      y.value = now;
      // The top bar slides away as you scroll down and returns as soon as you scroll up.
      shift.value = Math.min(TOP_BAR + insets.top, Math.max(0, shift.value + d));
      if (now <= 0) shift.value = 0;
      if (tabBar) {
        if (now < 80 || d < -6) {
          if (tabBar.slim.value === 1) tabBar.slim.value = withTiming(0, { duration: 360, easing: ease.out });
        } else if (d > 6 && tabBar.slim.value === 0) tabBar.slim.value = withTiming(1, { duration: 360, easing: ease.out });
      }
    },
  });

  const bar = useAnimatedStyle(() => ({ transform: [{ translateY: -shift.value }] }));
  const fill = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, 12], [0, 1], Extrapolation.CLAMP) }));

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <Animated.ScrollView
        ref={ref}
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + TOP_BAR, paddingBottom: bottom }}
      >
        <StoriesSkeleton />
        <View style={[styles.composer, { borderColor: colors.border }]}>
          <View style={[styles.me, { backgroundColor: colors.skeleton }]} />
          <View style={[styles.field, { backgroundColor: colors.secondary }]} />
        </View>
        <PostSkeleton />
        <PostSkeleton />
        <PostSkeleton />
      </Animated.ScrollView>

      {/* A strip the colour of the page always sits under the status bar. */}
      <View style={[styles.statusStrip, { height: insets.top, backgroundColor: colors.background }]} />
      <Animated.View style={[styles.top, { paddingTop: insets.top, height: insets.top + TOP_BAR }, bar]}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }, fill]} />
        <Wordmark />
        <View style={styles.actions}>
          <IconButton icon="Search" label="Search" onPress={() => toast.show("Search comes with the feed")} />
          <IconButton icon="Bell" label="Notifications" onPress={() => toast.show("Notifications come with the feed")} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 2 },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.page, zIndex: 1 },
  actions: { flexDirection: "row", gap: 10 },
  composer: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.page, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: space.cardGap },
  me: { width: 40, height: 40, borderRadius: 20 },
  field: { flex: 1, height: 40, borderRadius: 20 },
});
