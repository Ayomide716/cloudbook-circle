import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "@/lib/haptics";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, spring } from "@/theme/tokens";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Share of the screen the sheet takes (0 to 1). */
  height?: number;
  children: ReactNode;
};

/**
 * A sheet that rises from the bottom (ease.sheet), with a grabber. It stretches a little when
 * pulled past its top, follows the finger down and closes when flung or dragged far enough.
 */
export function Sheet({ open, onClose, height = 0.72, children }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const h = Math.round(screenH * height);
  const [mounted, setMounted] = useState(open);
  const y = useSharedValue(h);
  const scrim = useSharedValue(0);

  useEffect(() => {
    if (open) {
      setMounted(true);
      y.value = h;
      y.value = withTiming(0, { duration: 420, easing: ease.sheet });
      scrim.value = withTiming(1, { duration: 300 });
    } else if (mounted) {
      scrim.value = withTiming(0, { duration: 220 });
      y.value = withTiming(h, { duration: 260, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(setMounted, false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pan = usePanGesture({
    runOnJS: false,
    activeOffsetY: [-6, 6],
    onUpdate: (e) => {
      "worklet";
      const t = e.translationY;
      // Past the top it stretches with resistance; downwards it follows the finger.
      y.value = t < 0 ? -Math.sqrt(-t) * 3 : t;
    },
    onDeactivate: (e) => {
      "worklet";
      if (e.translationY > h * 0.28 || e.velocityY > 900) {
        scheduleOnRN(onClose);
      } else {
        y.value = withSpring(0, spring.soft);
        if (e.translationY > 24) scheduleOnRN(haptic.light);
      }
    },
  });

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const back = useAnimatedStyle(() => ({ opacity: scrim.value }));

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, back]}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.bottom} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.sheet,
            {
              height: h + 40,
              paddingBottom: 40 + insets.bottom,
              marginBottom: -40,
              backgroundColor: colors.popover,
              borderColor: colors.border,
            },
            sheet,
          ]}
        >
          <GestureDetector gesture={pan}>
            <View style={styles.grabZone} accessibilityRole="adjustable" accessibilityLabel="Drag to close">
              <View style={[styles.grabber, { backgroundColor: colors.input }]} />
            </View>
          </GestureDetector>
          {children}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  grabZone: { height: 24, alignItems: "center", justifyContent: "center" },
  grabber: { width: 38, height: 5, borderRadius: 3 },
});
