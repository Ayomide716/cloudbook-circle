import { Image } from "expo-image";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, ZoomIn, useAnimatedStyle, withSpring } from "react-native-reanimated";
import { haptic } from "@/lib/haptics";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";
import { REACTIONS } from "./reactions";

const FACE = 40;
const GAP = 6;

/**
 * Hold the heart: the six faces rise in a row above it. Slide across them (each grows under
 * the finger with a tick) and let go to pick one; let go off the row to cancel.
 */
export function useReactionPicker(onPick: (type: string) => void) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const overRef = useRef<number | null>(null);
  const originX = useRef(0);

  const at = (x: number) => {
    const i = Math.floor((x - originX.current) / (FACE + GAP));
    return i >= 0 && i < REACTIONS.length ? i : null;
  };
  const gesture = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 320,
    onActivate: (e) => {
      haptic.medium();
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
        haptic.light();
        onPick(REACTIONS[i].type);
      }
    },
  });
  return { open, over, gesture, close: () => setOpen(false), pick: onPick };
}

export function ReactionRow({ over, onPick, onClose }: { over: number | null; onPick: (t: string) => void; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={ZoomIn.springify().stiffness(400).damping(22)}
      exiting={FadeOut.duration(120)}
      style={[styles.row, { backgroundColor: colors.popover, borderColor: colors.border, shadowColor: colors.shadow }]}
    >
      {REACTIONS.map((r, i) => (
        <Face
          key={r.type}
          image={r.image}
          big={over === i}
          label={r.label}
          onPress={() => {
            haptic.light();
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
    () => ({ transform: [{ scale: withSpring(big ? 1.35 : 1, spring.bouncy) }, { translateY: withSpring(big ? -8 : 0, spring.bouncy) }] }),
    [big]
  );
  return (
    <Animated.View entering={FadeIn.delay(delay * 25)} style={st}>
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
