import { useCallback, useEffect, useRef, type ReactNode, type ComponentRef } from "react";
import { scheduleOnRN } from "react-native-worklets";
import { StyleSheet, View } from "react-native";
import { ScrollView as GHScrollView } from "react-native-gesture-handler";
import Animated, {
  FadeInUp,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Extrapolation,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { onTabReselect } from "@/lib/tab-events";
import { useSystemBars } from "@/lib/system-bars";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, space } from "@/theme/tokens";
import { BackButton } from "./BackButton";
import { useBottomSpace, useTabBar } from "./TabBarContext";
import { Text } from "./Text";

// The gesture-aware scroll view, so a swipeable row inside never stops a vertical scroll.
const ScrollList = Animated.createAnimatedComponent(GHScrollView);

export const HEADER_HEIGHT = 52;

type Props = {
  title: string;
  /** A back button on the left (every pushed screen). */
  back?: boolean;
  /** Up to two round actions on the right. */
  actions?: ReactNode;
  /** The tab this page belongs to: tapping that tab again scrolls back to the top. */
  tab?: string;
  /** Keep the content off the screen's edges (the page margin). Leave off for edge-to-edge content. */
  padded?: boolean;
  /** Called when you scroll near the bottom (to load more). */
  onNearEnd?: () => void;
  children: ReactNode;
};

/**
 * A page: a 28 px serif title that fades up as the page opens and, once the page has scrolled
 * 40 px, folds into a small centred title in the bar, One UI style. The page runs edge to edge,
 * under the status bar, with its bar turning solid as content passes beneath it.
 */
export function Screen({ title, back, actions, tab, padded = false, onNearEnd, children }: Props) {
  const { colors } = useTheme();
  const endRef = useRef(onNearEnd);
  endRef.current = onNearEnd;
  const callEnd = useCallback(() => endRef.current?.(), []);
  const nearEnd = onNearEnd ? callEnd : null;
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const tabBar = useTabBar();
  useSystemBars();
  const y = useSharedValue(0);
  // A tab's own page has no back button: its actions sit beside the big title, not up in the bar.
  const inline = !back && !!actions;
  const ref = useRef<ComponentRef<typeof ScrollList>>(null);

  useEffect(() => {
    if (!tab) return;
    return onTabReselect((t) => {
      if (t === tab) ref.current?.scrollTo({ y: 0, animated: true });
    });
  }, [tab]);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e, ctx: { last?: number; run?: number; asked?: number }) => {
      const now = e.contentOffset.y;
      y.value = now;
      // Near the bottom: ask for more, once for each new length of the page.
      if (nearEnd && now + e.layoutMeasurement.height > e.contentSize.height - 900 && ctx.asked !== e.contentSize.height) {
        ctx.asked = e.contentSize.height;
        scheduleOnRN(nearEnd);
      }
      if (!tabBar) return;
      // Scrolling down slims the tab bar; scrolling up, or reaching the top, brings it back.
      const d = now - (ctx.last ?? now);
      ctx.last = now;
      if (now < 80) {
        ctx.run = 0;
        if (tabBar.slim.value !== 0) tabBar.slim.value = withTiming(0, { duration: 360, easing: ease.out });
        return;
      }
      const run = ctx.run ?? 0;
      ctx.run = Math.sign(run) === Math.sign(d) ? run + d : d;
      if (ctx.run > 28 && tabBar.slim.value === 0) tabBar.slim.value = withTiming(1, { duration: 360, easing: ease.out });
      else if (ctx.run < -18 && tabBar.slim.value === 1) tabBar.slim.value = withTiming(0, { duration: 360, easing: ease.out });
    },
  });

  const smallTitle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [28, 48], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(y.value, [28, 48], [6, 0], Extrapolation.CLAMP) }],
  }));
  const barFill = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, 16], [0, 1], Extrapolation.CLAMP) }));
  const bigTitle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, 36], [1, 0], Extrapolation.CLAMP) }));

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <ScrollList
        ref={ref}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingTop: insets.top + HEADER_HEIGHT, paddingBottom: bottom }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          entering={FadeInUp.duration(240)
            .easing(ease.out)
            .withInitialValues({ transform: [{ translateY: 6 }] })}
          style={[styles.bigTitle, inline && styles.titleRow, bigTitle]}
        >
          <Text variant="pageTitle" accessibilityRole="header" style={inline ? { flex: 1 } : undefined}>
            {title}
          </Text>
          {inline && <View style={styles.inlineActions}>{actions}</View>}
        </Animated.View>
        {padded ? <View style={{ paddingHorizontal: space.page }}>{children}</View> : children}
      </ScrollList>

      <View pointerEvents="box-none" style={[styles.bar, { paddingTop: insets.top, height: insets.top + HEADER_HEIGHT }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
            barFill,
          ]}
        />
        <View style={styles.side}>{back ? <BackButton /> : null}</View>
        <Animated.View pointerEvents="none" style={[styles.center, smallTitle]}>
          <Text variant="name" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
        <View style={[styles.side, styles.right]}>{inline ? null : actions}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: space.page },
  side: { minWidth: 88, flexDirection: "row", alignItems: "center", gap: 8 },
  right: { justifyContent: "flex-end" },
  center: { flex: 1, alignItems: "center" },
  bigTitle: { paddingHorizontal: space.page, paddingTop: 4, paddingBottom: 12 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  inlineActions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
