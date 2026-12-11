import { useEffect } from "react";
import { StyleSheet, View, type DimensionValue, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space } from "@/theme/tokens";

/**
 * Loading is always a grey shape of the real page, never a spinner. All shapes on a screen
 * breathe together with one slow shimmer (off with reduce motion).
 */
export function Skeleton({ w, h, r = 8, style }: { w: DimensionValue; h: number; r?: number; style?: ViewStyle }) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    if (!reduce) o.value = withRepeat(withTiming(0.45, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [reduce, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: colors.skeleton }, anim, style]} />;
}

/** The shape of a post while the feed loads. */
export function PostSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <Skeleton w={40} h={40} r={20} />
        <View style={{ gap: 6 }}>
          <Skeleton w={140} h={12} />
          <Skeleton w={90} h={10} />
        </View>
      </View>
      <Skeleton w="92%" h={12} style={{ marginTop: 14 }} />
      <Skeleton w="70%" h={12} style={{ marginTop: 8 }} />
      <Skeleton w="100%" h={200} r={12} style={{ marginTop: 14 }} />
    </View>
  );
}

/** A row of story circles while they load. */
export function StoriesSkeleton() {
  return (
    <View style={styles.stories}>
      {Array.from({ length: 5 }, (_, i) => (
        <View key={i} style={{ alignItems: "center", gap: 6 }}>
          <Skeleton w={64} h={64} r={32} />
          <Skeleton w={44} h={9} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space.page, padding: space.cardPad, borderRadius: radius.card, borderWidth: 1, marginBottom: space.cardGap },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  stories: { flexDirection: "row", gap: 14, paddingHorizontal: space.page, paddingVertical: 12 },
});
