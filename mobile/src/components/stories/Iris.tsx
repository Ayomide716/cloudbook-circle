import type { ReactNode } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

/** Where a story was opened from: the centre and radius of its avatar ring, in screen points. */
export type StoryOrigin = { userId: string; x: number; y: number; r: number };

let origin: StoryOrigin | null = null;
/** The stories row calls this just before opening the viewer, so it can grow out of the ring. */
export const setStoryOrigin = (o: StoryOrigin | null) => {
  origin = o;
};
export const takeStoryOrigin = () => origin;

/**
 * A circle that grows from the avatar ring to cover the screen (as on the web), showing the story
 * through it. At 1 it's the whole screen with square corners, so nothing is clipped afterwards.
 */
export function Iris({ at, progress, children }: { at: StoryOrigin; progress: SharedValue<number>; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const far = Math.hypot(Math.max(at.x, width - at.x), Math.max(at.y, height - at.y)) + 4;
  const outer = useAnimatedStyle(() => {
    const p = progress.value;
    if (p >= 1) return { left: 0, top: 0, width, height, borderRadius: 0 };
    const r = at.r + (far - at.r) * Math.max(0, p);
    return { left: at.x - r, top: at.y - r, width: r * 2, height: r * 2, borderRadius: r };
  });
  const inner = useAnimatedStyle(() => {
    const p = progress.value;
    if (p >= 1) return { left: 0, top: 0 };
    const r = at.r + (far - at.r) * Math.max(0, p);
    return { left: r - at.x, top: r - at.y };
  });
  return (
    <Animated.View style={[styles.outer, outer]}>
      <Animated.View style={[{ position: "absolute", width, height }, inner]}>{children}</Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ outer: { position: "absolute", overflow: "hidden" } });
