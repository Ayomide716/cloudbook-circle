import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { pickAndPostPhotoStory, storiesKey } from "@/lib/stories";
import { Icon, type SolarName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";
import { useToast } from "./Toast";

const ITEMS: { label: string; icon: SolarName }[] = [
  { label: "Post", icon: "Pencil" },
  { label: "Story", icon: "Camera" },
  { label: "Reel", icon: "Film" },
];

// A quick, settled rise: no bounce, and done in about a quarter of a second.
const RISE = { stiffness: 520, damping: 44, mass: 0.9 };

/**
 * The small menu above Create: Post, Story and Reel. It rises out of the button.
 *
 * It stays mounted and is moved by one value on the UI thread, so opening it costs no render:
 * the first tap is as quick as the tenth.
 */
export function CreateMenu({ open, onClose, bottom }: { open: boolean; onClose: () => void; bottom: number }) {
  const { colors } = useTheme();
  const toast = useToast();
  const reduce = useReducedMotion();
  const me = useUserId();
  const qc = useQueryClient();
  const addStory = async () => {
    if (!me) return;
    try {
      if (!(await pickAndPostPhotoStory(me))) return;
      haptic.success();
      playSound("posted");
      toast.show("Your story is up for 24 hours");
      qc.invalidateQueries({ queryKey: storiesKey(me) });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  const p = useSharedValue(0);
  // Hidden from touch and from screen readers once it has finished closing.
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setShown(true);
      p.value = reduce ? withTiming(1, { duration: 120 }) : withSpring(1, RISE);
    } else {
      p.value = withTiming(0, { duration: reduce ? 100 : 150, easing: ease.out }, (done) => {
        if (done) scheduleOnRN(setShown, false);
      });
    }
  }, [open, reduce, p]);

  const scrim = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value) }));
  const menu = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.5], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: (1 - p.value) * 14 }, { scale: 0.92 + 0.08 * p.value }],
  }));

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
    >
      <Animated.View style={[StyleSheet.absoluteFill, scrim]}>
        <Pressable accessibilityLabel="Close menu" style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} onPress={onClose} />
      </Animated.View>
      <Animated.View
        style={[
          styles.menu,
          {
            bottom,
            backgroundColor: colors.popover,
            borderColor: colors.border,
            shadowColor: colors.shadow,
          },
          menu,
        ]}
      >
        {ITEMS.map((it) => (
          <PressableScale
            key={it.label}
            accessibilityRole="menuitem"
            scaleTo={0.98}
            style={styles.item}
            onPress={() => {
              haptic.tick();
              onClose();
              if (it.label === "Post") router.push("/compose");
              else if (it.label === "Reel") router.push("/reel-new");
              else addStory();
            }}
          >
            <Icon name={it.icon} size={20} color={colors.foreground} />
            <Text variant="body">{it.label}</Text>
          </PressableScale>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    alignSelf: "center",
    width: 192,
    padding: 6,
    borderRadius: radius.sheet - 6,
    borderWidth: 1,
    transformOrigin: "bottom",
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    height: 46,
    borderRadius: 14,
  },
});
