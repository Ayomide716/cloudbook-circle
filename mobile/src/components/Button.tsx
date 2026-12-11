import { ActivityIndicator, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";

type Props = {
  label: string;
  onPress?: () => void;
  /** ink: the one main action. outline: a quiet second. clay: an accent. soft: a chip-like fill. */
  variant?: "ink" | "outline" | "clay" | "soft" | "destructive";
  size?: "md" | "lg";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  full?: boolean;
};

export function Button({ label, onPress, variant = "ink", size = "md", icon, loading, disabled, full }: Props) {
  const { colors } = useTheme();
  const bg = {
    ink: colors.foreground,
    outline: "transparent",
    clay: colors.primary,
    soft: colors.secondary,
    destructive: colors.destructive,
  }[variant];
  const fg = {
    ink: colors.background,
    outline: colors.foreground,
    clay: colors.primaryForeground,
    soft: colors.foreground,
    destructive: "#fff",
  }[variant];
  const height = size === "lg" ? 52 : 44;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={() => {
        haptic.tick();
        onPress?.();
      }}
      style={[
        styles.base,
        {
          height,
          backgroundColor: bg,
          borderColor: variant === "outline" ? colors.border : "transparent",
          opacity: disabled ? 0.45 : 1,
          alignSelf: full ? "stretch" : "flex-start",
          borderRadius: size === "lg" ? radius.field + 2 : radius.round,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <View style={styles.row}>
          {icon && <Icon name={icon} size={18} color={fg} />}
          <Text variant="button" color={fg}>
            {label}
          </Text>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { paddingHorizontal: 20, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
