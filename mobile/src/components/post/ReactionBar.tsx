import { Image } from "expo-image";
import { useRef, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { haptic } from "@/lib/haptics";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";
import { REACTIONS } from "./reactions";

const FACE = 40;
const GAP = 6;

/**
 * The Like button's two gestures. A tap likes (or takes your reaction back). Hold it and the six
 * faces rise in a row above it with a soft tick: slide across them (each lifts under the finger)
 * and let go on one to pick it, or let go elsewhere and the row stays open to tap.
 * Both run in the gesture system, so a tap is never lost to the hold.
 */
export function useReactionPicker(onPick: (type: string) => void, onTap: () => void) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const overRef = useRef<number | null>(null);
  const originX = useRef(0);
  // Always call the newest callbacks (the post changes between taps).
  const pickRef = useRef(onPick);
  const tapRef = useRef(onTap);
  pickRef.current = onPick;
  tapRef.current = onTap;
  const pressed = useSharedValue(1);
  const openRef = useRef(false);
  openRef.current = open;

  const at = (x: number) => {
    const i = Math.floor((x - originX.current) / (FACE + GAP));
    return i >= 0 && i < REACTIONS.length ? i : null;
  };
  const hold = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 320,
    onActivate: (e) => {
      haptic.soft();
      originX.current = e.absoluteX - e.x + 10;
      setOpen(true);
    },
    onUpdate: (e) => {
      const i = at(e.absoluteX);
      if (i !== overRef.current) {
        overRef.current = i;
        setOver(i);
        if (i !== null) haptic.tick();
      }
    },
    onDeactivate: () => {
      const i = overRef.current;
      overRef.current = null;
      setOver(null);
      // Let go on a face to pick it; let go anywhere else and the row stays open to tap.
      if (i !== null) {
        setOpen(false);
        pickRef.current(REACTIONS[i].type);
      }
    },
  });
  const tap = useTapGesture({
    runOnJS: true,
    onBegin: () => {
      pressed.value = withTiming(0.9, { duration: 90 });
    },
    onFinalize: () => {
      pressed.value = withSpring(1, spring.snappy);
    },
    onActivate: () => {
      if (openRef.current) return setOpen(false);
      tapRef.current();
    },
  });
  const gesture = useExclusiveGestures(hold, tap);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: pressed.value }] }));
  return { open, over, gesture, pressStyle, close: () => setOpen(false) };
}

export function ReactionRow({
  over,
  onPick,
  onClose,
  style,
}: {
  over: number | null;
  onPick: (t: string) => void;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={FadeInDown.duration(200)
        .easing(Easing.out(Easing.cubic))
        .withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] })}
      exiting={FadeOut.duration(120)}
      style={[styles.row, { backgroundColor: colors.popover, borderColor: colors.border, shadowColor: colors.shadow }, style]}
    >
      {REACTIONS.map((r, i) => (
        <Face
          key={r.type}
          image={r.image}
          big={over === i}
          label={r.label}
          onPress={() => {
            onPick(r.type);
            onClose();
          }}
          delay={i}
        />
      ))}
    </Animated.View>
  );
}

function Face({ image, big, label, onPress, delay }: { image: number; big: boolean; label: string; onPress: () => void; delay: number }) {
  const st = useAnimatedStyle(
    () => ({ transform: [{ scale: withSpring(big ? 1.28 : 1, spring.snappy) }, { translateY: withSpring(big ? -6 : 0, spring.snappy) }] }),
    [big]
  );
  return (
    <Animated.View entering={FadeIn.delay(delay * 20).duration(160)} style={st}>
      <View accessible accessibilityRole="button" accessibilityLabel={label} onTouchEnd={onPress}>
        <Image source={image} style={{ width: FACE, height: FACE }} />
      </View>
    </Animated.View>
  );
}

export { GestureDetector };

const styles = StyleSheet.create({
  row: {
    position: "absolute",
    bottom: 48,
    left: 4,
    flexDirection: "row",
    gap: GAP,
    padding: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
    zIndex: 10,
  },
});
