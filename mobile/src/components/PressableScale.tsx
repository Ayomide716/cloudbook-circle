import { forwardRef, type ComponentRef } from "react";
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { duration, pressScale, spring } from "@/theme/tokens";

const APressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  /** How far it shrinks under the finger (0.96 to 0.98 in the blueprint). */
  scaleTo?: number;
};

/** Every tappable surface shrinks a touch under the finger and springs back. */
export const PressableScale = forwardRef<ComponentRef<typeof Pressable>, Props>(function PressableScale(
  { style, scaleTo = pressScale, onPressIn, onPressOut, ...rest },
  ref
) {
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <APressable
      ref={ref}
      {...rest}
      onPressIn={(e) => {
        if (!reduce) s.value = withTiming(scaleTo, { duration: duration.press });
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        s.value = withSpring(1, spring.snappy);
        onPressOut?.(e);
      }}
      style={[style, anim]}
    />
  );
});
