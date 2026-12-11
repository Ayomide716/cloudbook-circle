import { useState } from "react";
import { ScrollView, StyleSheet, View, type LayoutRectangle } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { haptic } from "@/lib/haptics";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space, spring } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";

type Props<T extends string> = {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** Scroll sideways when there are more than fit (filters); otherwise sit in a row. */
  scroll?: boolean;
  /** Leave out the page's side margin, for a parent that already has it. */
  flush?: boolean;
};

/** A row of chips where the selection is an ink pill that slides between them (spring.snappy). */
export function Chips<T extends string>({ options, value, onChange, scroll = true, flush = false }: Props<T>) {
  const { colors } = useTheme();
  const [layouts, setLayouts] = useState<Record<string, LayoutRectangle>>({});
  const at = layouts[value];
  const pill = useAnimatedStyle(() =>
    at
      ? {
          opacity: 1,
          width: withSpring(at.width, spring.snappy),
          transform: [{ translateX: withSpring(at.x, spring.snappy) }],
        }
      : { opacity: 0 }
  );
  const row = (
    <View style={styles.row}>
      <Animated.View pointerEvents="none" style={[styles.pill, { backgroundColor: colors.foreground }, pill]} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onLayout={(e) => {
              const l = e.nativeEvent.layout;
              setLayouts((prev) => ({ ...prev, [o.value]: l }));
            }}
            onPress={() => {
              if (on) return;
              haptic.tick();
              onChange(o.value);
            }}
            style={[
              styles.chip,
              {
                borderColor: on ? "transparent" : colors.border,
                backgroundColor: at ? "transparent" : on ? colors.foreground : "transparent",
              },
            ]}
          >
            <Text variant="chip" color={on ? colors.background : colors.foreground}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
  return scroll ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.page }}>
      {row}
    </ScrollView>
  ) : (
    <View style={{ paddingHorizontal: flush ? 0 : space.page }}>{row}</View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  pill: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: radius.round },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.round, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
