import { Image } from "expo-image";
import { useCallback, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

type Bounds = { x: number; y: number; w: number; h: number };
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
 * faces rise in a row above it: slide across them and the one nearest your finger lifts, with a
 * light buzz each time it changes, as on Facebook. Letting go picks whichever is lifted, even
 * between two faces or a little above or below the row; only letting go well away from it
 * (or back on the Like button) leaves the row open to tap instead.
 * Both run in the gesture system, so a tap is never lost to the hold.
 */
export function useReactionPicker(onPick: (type: string) => void, onTap: () => void) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const overRef = useRef<number | null>(null);
  // Where the row is on screen (measured once it appears), and where the hold began.
  const row = useRef<Bounds | null>(null);
  const start = useRef({ x: 0, y: 0 });
  // Always call the newest callbacks (the post changes between taps).
  const pickRef = useRef(onPick);
  const tapRef = useRef(onTap);
  pickRef.current = onPick;
  tapRef.current = onTap;
  const pressed = useSharedValue(1);
  const openRef = useRef(false);
  openRef.current = open;

  const at = (x: number, y: number) => {
    // Until the row has been measured, assume it starts at the Like button and sits above it.
    const b = row.current ?? { x: start.current.x - 20, y: start.current.y - 96, w: REACTIONS.length * (FACE + GAP) + 6, h: FACE + 12 };
    const pad = 6;
    // Vertically: anywhere from well above the row down to just under the Like button counts.
    if (y < b.y - 90 || y > start.current.y + 44) return null;
    // Horizontally: a little past either end still counts as the end face.
    if (x < b.x - 36 || x > b.x + b.w + 36) return null;
    const i = Math.round((x - b.x - pad - FACE / 2) / (FACE + GAP));
    return Math.max(0, Math.min(REACTIONS.length - 1, i));
  };
  const setFrom = (x: number, y: number) => {
    const i = at(x, y);
    if (i !== overRef.current) {
      overRef.current = i;
      setOver(i);
      if (i !== null) haptic.tick();
    }
  };
  const hold = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 320,
    onActivate: (e) => {
      haptic.hold();
      row.current = null;
      start.current = { x: e.absoluteX, y: e.absoluteY };
      overRef.current = null;
      setOpen(true);
    },
    onUpdate: (e) => {
      // Still on the Like button where the hold began: nothing is picked yet.
      if (Math.abs(e.absoluteX - start.current.x) < 12 && Math.abs(e.absoluteY - start.current.y) < 12 && overRef.current === null) return;
      setFrom(e.absoluteX, e.absoluteY);
    },
    onDeactivate: () => {
      const i = overRef.current;
      overRef.current = null;
      setOver(null);
      if (i !== null) {
        setOpen(false);
        haptic.like();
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
  const onBounds = useCallback((b: Bounds) => {
    row.current = b;
  }, []);
  return { open, over, gesture, pressStyle, close: () => setOpen(false), onBounds };
}

export function ReactionRow({
  over,
  onPick,
  onClose,
  onBounds,
  style,
}: {
  over: number | null;
  onBounds?: (b: Bounds) => void;
  onPick: (t: string) => void;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const ref = useRef<ComponentRef<typeof View>>(null);
  return (
    <Animated.View
      ref={ref}
      onLayout={() => ref.current?.measureInWindow((x, y, w, h) => onBounds?.({ x, y, w, h }))}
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
