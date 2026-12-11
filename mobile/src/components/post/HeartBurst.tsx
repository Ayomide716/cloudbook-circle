import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, withDelay } from "react-native-reanimated";
import { Icon } from "@/icons/Icon";
import { spring } from "@/theme/tokens";

/** The heart that pops over a photo when you double-tap it. */
export function HeartBurst() {
  const s = useSharedValue(0.3);
  const o = useSharedValue(0);
  useEffect(() => {
    s.value = withSpring(1, spring.bouncy);
    o.value = withSequence(withTiming(1, { duration: 90 }), withDelay(420, withTiming(0, { duration: 260 })));
  }, [s, o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: s.value }] }));
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
      <Animated.View style={[styles.shadow, st]}>
        <Icon name="Heart" size={96} color="#fff" solid />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  shadow: { shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
});
