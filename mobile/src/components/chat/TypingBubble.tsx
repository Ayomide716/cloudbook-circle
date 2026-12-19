import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";

/**
 * Where their next message will land, while they type: a bubble with three dots rising in a
 * wave, as on WhatsApp and iMessage. While they record a voice note, a small mic with the dots.
 * It goes when they stop or the message arrives.
 */
export function TypingBubble({ recording = false }: { recording?: boolean }) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(120)}
      style={[styles.bubble, { backgroundColor: colors.secondary }]}
      accessibilityLabel={recording ? "Recording a voice note" : "Typing"}
    >
      {recording && <Icon name="Mic" size={14} color={colors.mutedForeground} />}
      {[0, 1, 2].map((i) => (
        <Dot key={i} delay={i * 150} color={colors.mutedForeground} />
      ))}
    </Animated.View>
  );
}

function Dot({ delay, color }: { delay: number; color: string }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(-4, { duration: 260 }), withTiming(0, { duration: 260 }), withTiming(0, { duration: 300 })), -1)
    );
  }, [delay, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: 0.55 + (-y.value / 4) * 0.45 }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  bubble: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginLeft: 12,
    marginTop: 6,
    marginBottom: 2,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    borderBottomLeftRadius: 6,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
