/**
 * A row that slides left to show buttons behind it (Archive, Delete), as on WhatsApp. Only a clear
 * sideways drag opens it; any up-or-down movement lets the list scroll instead, and taps on the
 * row go straight through, with no wait.
 */
import { forwardRef, useImperativeHandle, type ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { spring } from "@/theme/tokens";

export type SwipeRowHandle = { close: () => void };

export const SwipeRow = forwardRef<
  SwipeRowHandle,
  { children: ReactNode; actions: ReactNode; actionsWidth: number; background: string; style?: ViewStyle }
>(function SwipeRow({ children, actions, actionsWidth, background, style }, ref) {
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  useImperativeHandle(ref, () => ({ close: () => (x.value = withSpring(0, spring.snappy)) }), [x]);
  const pan = usePanGesture({
    activeOffsetX: [-18, 18],
    failOffsetY: [-10, 10],
    onActivate: () => {
      "worklet";
      start.value = x.value;
    },
    onUpdate: (e) => {
      "worklet";
      const next = start.value + e.translationX;
      // Past the buttons it drags with resistance; it never opens to the right.
      x.value = next > 0 ? 0 : next < -actionsWidth ? -actionsWidth + (next + actionsWidth) * 0.25 : next;
    },
    onDeactivate: (e) => {
      "worklet";
      const open = x.value < -actionsWidth / 2 || e.velocityX < -600;
      x.value = withSpring(open && e.velocityX < 600 ? -actionsWidth : 0, spring.snappy);
    },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  // The buttons stay hidden until the row actually moves, so they never flash.
  const behind = useAnimatedStyle(() => ({ opacity: x.value < -1 ? 1 : 0 }));
  return (
    <View style={style}>
      <Animated.View style={[styles.behind, { width: actionsWidth }, behind]}>{actions}</Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[{ backgroundColor: background }, slide]}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  behind: { position: "absolute", top: 0, bottom: 0, right: 0, flexDirection: "row" },
});
