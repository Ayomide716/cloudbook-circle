import { Children, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, space, stagger } from "@/theme/tokens";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";

/** A titled group of rows in a bordered card, as in Settings. Groups ease in one after another. */
export function Group({ title, index = 0, children }: { title?: string; index?: number; children: ReactNode }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children);
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(stagger(index), 90)).duration(200).easing(ease.out)} style={styles.group}>
      {title ? (
        <Text variant="second" tone="muted" style={styles.title}>
          {title}
        </Text>
      ) : null}
      <View style={[styles.card, { borderColor: colors.border }]}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.hair, { backgroundColor: colors.border }]} />}
            {r}
          </View>
        ))}
      </View>
    </Animated.View>
  );
}

type RowProps = { icon: IconName; label: string; second?: string; trailing?: ReactNode; onPress?: () => void; danger?: boolean };

/** A settings row: a small ink icon tile, a label, and a switch, value or chevron on the right. */
export function Row({ icon, label, second, trailing, onPress, danger }: RowProps) {
  const { colors } = useTheme();
  const tint = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale
      disabled={!onPress}
      onPress={onPress}
      scaleTo={0.985}
      style={styles.row}
      accessibilityRole={onPress ? "button" : undefined}
    >
      <View style={[styles.tile, { backgroundColor: colors.secondary }]}>
        <Icon name={icon} size={18} color={tint} />
      </View>
      <View style={styles.text}>
        <Text variant="body" color={tint} numberOfLines={1}>
          {label}
        </Text>
        {second ? (
          <Text variant="second" tone="muted" numberOfLines={2}>
            {second}
          </Text>
        ) : null}
      </View>
      {trailing ?? (onPress ? <Icon name="ChevronRight" size={18} color={colors.mutedForeground} /> : null)}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: space.page, marginTop: space.lg },
  title: { marginBottom: 8, marginLeft: 4, fontFamily: "Figtree-SemiBold", letterSpacing: 0.2 },
  card: { borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  hair: { height: StyleSheet.hairlineWidth, marginLeft: 60 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 56, paddingVertical: 10 },
  tile: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0 },
});
