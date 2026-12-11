import { StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { hit } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";

type Props = {
  icon: IconName;
  label: string;
  onPress?: () => void;
  /** soft: a filled circle (the default). outline: a hairline circle (the back button). plain: just the icon. glass: over photos. */
  variant?: "soft" | "outline" | "plain" | "glass";
  size?: number;
  badge?: number;
  color?: string;
};

/** A round icon button; its touch area is always at least 44 x 44. */
export function IconButton({ icon, label, onPress, variant = "soft", size = 38, badge = 0, color }: Props) {
  const { colors } = useTheme();
  const bg = variant === "soft" ? colors.secondary : variant === "glass" ? "rgba(20,18,15,0.35)" : "transparent";
  const fg = color ?? (variant === "glass" ? "#fff" : colors.foreground);
  const pad = Math.max(0, (hit - size) / 2);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} new` : label}
      hitSlop={pad}
      scaleTo={0.92}
      onPress={() => {
        haptic.tick();
        onPress?.();
      }}
      style={[
        styles.base,
        {
          width: size,
          height: size,
          backgroundColor: bg,
          borderColor: variant === "outline" ? colors.border : "transparent",
        },
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.55)} color={fg} />
      {badge > 0 && (
        <View style={[styles.badge, { backgroundColor: colors.badge, borderColor: colors.background }]}>
          <Text variant="label" color="#fff" style={styles.badgeText}>
            {badge > 9 ? "9+" : badge}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: 999, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  badge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
  },
  badgeText: { fontFamily: "Figtree-SemiBold", fontSize: 10, lineHeight: 12 },
});
