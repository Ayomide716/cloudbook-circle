import { Text as RNText, type TextProps } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { type, type TypeVariant } from "@/theme/tokens";

type Props = TextProps & {
  variant?: TypeVariant;
  /** A theme colour name, or any colour. Defaults to ink; "muted" for second lines. */
  tone?: "default" | "muted" | "primary" | "destructive" | "inverse";
  color?: string;
};

/** All text in Ember goes through here, so the type scale is the same everywhere. */
export function Text({ variant = "body", tone = "default", color, style, ...rest }: Props) {
  const { colors } = useTheme();
  const c =
    color ??
    (tone === "muted"
      ? colors.mutedForeground
      : tone === "primary"
        ? colors.primary
        : tone === "destructive"
          ? colors.destructive
          : tone === "inverse"
            ? colors.background
            : colors.foreground);
  return <RNText allowFontScaling maxFontSizeMultiplier={1.4} {...rest} style={[type[variant], { color: c }, style]} />;
}
