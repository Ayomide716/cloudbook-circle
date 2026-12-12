/**
 * A birthday picker in three wheels (day, month, year) that snap like the phone's own, plus the
 * choice of who sees it. No native date picker needed.
 */
import * as Haptics from "expo-haptics";
import { memo, useEffect, useMemo, useRef } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, type ScrollViewInstance, StyleSheet, View } from "react-native";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

const ROW = 42;
const VISIBLE = 5;
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type BirthdayVisibility = "everyone" | "friends" | "only_me";
export const VISIBILITY: { value: BirthdayVisibility; label: string; hint: string }[] = [
  { value: "friends", label: "Friends", hint: "Friends see it and get a reminder" },
  { value: "everyone", label: "Everyone", hint: "Shown on your profile" },
  { value: "only_me", label: "Only me", hint: "Kept private" },
];

const daysIn = (month: number, year: number) => new Date(year, month + 1, 0).getDate();

/** "2004-03-09" ⇄ { y, m (0-11), d } */
export function parseBirthday(v: string | null | undefined) {
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null;
}
export const formatBirthday = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const Wheel = memo(function Wheel({
  items,
  index,
  onIndex,
  width,
}: {
  items: string[];
  index: number;
  onIndex: (i: number) => void;
  width: number;
}) {
  const { colors } = useTheme();
  const ref = useRef<ScrollViewInstance>(null);
  const last = useRef(index);
  useEffect(() => {
    ref.current?.scrollTo({ y: index * ROW, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (index !== last.current) {
      last.current = index;
      ref.current?.scrollTo({ y: index * ROW, animated: true });
    }
  }, [index]);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / ROW)));
    if (i !== last.current) {
      last.current = i;
      Haptics.selectionAsync().catch(() => {});
      onIndex(i);
    }
  };
  return (
    <View style={{ width, height: ROW * VISIBLE }}>
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        nestedScrollEnabled
        onMomentumScrollEnd={settle}
        onScrollEndDrag={(e) => {
          if (!e.nativeEvent.velocity || Math.abs(e.nativeEvent.velocity.y) < 0.05) settle(e);
        }}
        contentContainerStyle={{ paddingVertical: ROW * ((VISIBLE - 1) / 2) }}
      >
        {items.map((label, i) => (
          <PressableScale key={label + i} scaleTo={1} onPress={() => onIndex(i)} style={styles.row}>
            <Text
              style={{ fontFamily: i === index ? fonts.sansSemiBold : fonts.sans, fontSize: i === index ? 19 : 16 }}
              color={i === index ? colors.foreground : colors.mutedForeground}
            >
              {label}
            </Text>
          </PressableScale>
        ))}
      </ScrollView>
    </View>
  );
});

export function BirthdayWheels({
  value,
  onChange,
}: {
  value: { y: number; m: number; d: number };
  onChange: (v: { y: number; m: number; d: number }) => void;
}) {
  const { colors } = useTheme();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => Array.from({ length: 100 }, (_, i) => String(thisYear - 13 - i)), [thisYear]);
  const days = useMemo(() => Array.from({ length: daysIn(value.m, value.y) }, (_, i) => String(i + 1)), [value.m, value.y]);
  const set = (next: Partial<typeof value>) => {
    const v = { ...value, ...next };
    v.d = Math.min(v.d, daysIn(v.m, v.y));
    onChange(v);
  };
  return (
    <View style={styles.wheels}>
      <View pointerEvents="none" style={[styles.band, { backgroundColor: colors.secondary, top: ROW * ((VISIBLE - 1) / 2) }]} />
      <Wheel items={days} index={value.d - 1} onIndex={(i) => set({ d: i + 1 })} width={64} />
      <Wheel items={MONTHS} index={value.m} onIndex={(i) => set({ m: i })} width={140} />
      <Wheel items={years} index={Math.max(0, years.indexOf(String(value.y)))} onIndex={(i) => set({ y: +years[i] })} width={84} />
    </View>
  );
}

export function VisibilityChoice({
  value,
  onChange,
  options = VISIBILITY,
}: {
  value: BirthdayVisibility;
  onChange: (v: BirthdayVisibility) => void;
  /** The three choices with their own words (birthday wording by default). */
  options?: { value: BirthdayVisibility; label: string; hint: string }[];
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            scaleTo={0.98}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.option, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.accent : colors.card }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }}>{o.label}</Text>
              <Text variant="second" tone="muted">
                {o.hint}
              </Text>
            </View>
            <View style={[styles.radio, { borderColor: on ? colors.primary : colors.border }]}>
              {on && <View style={[styles.radioDot, { backgroundColor: colors.primary }]} />}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wheels: { flexDirection: "row", justifyContent: "center", gap: 4, position: "relative" },
  band: { position: "absolute", left: 8, right: 8, height: ROW, borderRadius: 12 },
  row: { height: ROW, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, borderWidth: 1.5 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
