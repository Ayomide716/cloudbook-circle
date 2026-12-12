import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  SlideInRight,
  SlideOutRight,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { cancelUpload, retryUpload, useUploads, type Upload } from "@/lib/uploads";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts } from "@/theme/tokens";

const ARC = Math.PI * 2 * 14;
const Ring = Animated.createAnimatedComponent(Circle);

/**
 * Posts going up in the background: a small cover in the top corner with a ring that fills,
 * then a tick and "Posted" before it slides away. Tap it when it's done to see the post; if it
 * fails, tap Retry.
 */
export function UploadCorner() {
  const uploads = useUploads();
  const insets = useSafeAreaInsets();
  if (!uploads.length) return null;
  return (
    <View pointerEvents="box-none" style={[styles.stack, { top: insets.top + 60 }]}>
      {uploads.map((u) => (
        <Item key={u.id} u={u} />
      ))}
    </View>
  );
}

function Item({ u }: { u: Upload }) {
  const { colors } = useTheme();
  const p = useSharedValue(u.progress);
  useEffect(() => {
    p.value = withTiming(u.progress, { duration: 400, easing: ease.out });
  }, [u.progress, p]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: ARC * (1 - Math.max(0.02, p.value)) }));
  const done = u.state === "done";
  const failed = u.state === "failed";
  const pct = Math.round(u.progress * 100);
  // A toast too, wherever you are, as on Instagram: the corner is easy to miss.
  const toast = useToast();
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!u.posting || told.current === u.state) return;
    if (u.state === "done") {
      told.current = "done";
      const open = u.open;
      toast.show("Posted", "success", open ? { action: { label: "View", onPress: () => router.push(open as never) } } : undefined);
    } else if (u.state === "failed") {
      told.current = "failed";
      toast.show(u.error ? `Couldn't post: ${u.error}` : "Couldn't post", "error", { action: { label: "Retry", onPress: () => retryUpload(u.id) } });
    } else told.current = null;
  }, [u.state, u.posting, u.open, u.id, toast]);

  const press = () => {
    if (failed) {
      retryUpload(u.id);
    } else if (done && u.open) {
      router.push(u.open as never);
    }
  };

  return (
    <Animated.View entering={SlideInRight.springify().damping(18)} exiting={SlideOutRight.duration(260)} style={styles.row}>
      {(done || failed) && (
        <Animated.View
          entering={FadeIn.duration(200)}
          exiting={FadeOut.duration(150)}
          style={[styles.pill, { backgroundColor: colors.popover, borderColor: colors.border }]}
        >
          <Pressable onPress={press} hitSlop={6} accessibilityRole="button" style={styles.pillTap}>
            <Text style={styles.pillText} color={failed ? colors.destructive : colors.foreground}>
              {failed ? "Didn't post · Retry" : "Posted"}
            </Text>
          </Pressable>
          {failed && (
            <Pressable onPress={() => cancelUpload(u.id)} hitSlop={8} accessibilityLabel="Dismiss" style={styles.dismiss}>
              <Icon name="X" size={14} color={colors.mutedForeground} />
            </Pressable>
          )}
        </Animated.View>
      )}
      <Pressable
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel={failed ? "Retry posting" : done ? "Posted. Open it" : `Posting, ${pct} percent`}
        style={[styles.thumb, { backgroundColor: colors.secondary, borderColor: colors.border }]}
      >
        {u.cover ? (
          <Image source={{ uri: u.cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={styles.center}>
            <Icon name="Film" size={20} color={colors.mutedForeground} />
          </View>
        )}
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: done ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.42)" }]}>
          {done ? (
            <Animated.View entering={FadeIn.duration(180)} style={[styles.tick, { backgroundColor: colors.primary }]}>
              <Icon name="Check" size={16} color={colors.primaryForeground} />
            </Animated.View>
          ) : failed ? (
            <Icon name="RotateCw" size={20} color="#fff" />
          ) : (
            <View style={styles.center}>
              <Svg width={34} height={34} viewBox="0 0 34 34" style={{ transform: [{ rotate: "-90deg" }] }}>
                <Circle cx={17} cy={17} r={14} stroke="rgba(255,255,255,0.28)" strokeWidth={3} fill="none" />
                <Ring
                  cx={17}
                  cy={17}
                  r={14}
                  stroke="#fff"
                  strokeWidth={3}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={ARC}
                  animatedProps={arc}
                />
              </Svg>
              <Text style={styles.pct} color="#fff">
                {pct}
              </Text>
            </View>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stack: { position: "absolute", right: 12, gap: 8, alignItems: "flex-end", zIndex: 50 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  thumb: {
    width: 50,
    height: 66,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  pct: { position: "absolute", fontFamily: fonts.sansSemiBold, fontSize: 10.5, fontVariant: ["tabular-nums"] },
  tick: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 8,
    height: 32,
    gap: 6,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  pillTap: { height: 32, justifyContent: "center", paddingRight: 4 },
  pillText: { fontFamily: fonts.sansSemiBold, fontSize: 13 },
  dismiss: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
});
