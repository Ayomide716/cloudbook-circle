import { Text as RNText } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

/** The name in the display font, lowercase, with a clay full stop: "ember." */
export function Wordmark({ size = 26 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <RNText
      accessibilityRole="header"
      accessibilityLabel="Ember"
      style={{ fontFamily: fonts.serif, fontSize: size, lineHeight: size * 1.1, letterSpacing: -0.02 * size, color: colors.foreground }}
    >
      ember<RNText style={{ color: colors.primary }}>.</RNText>
    </RNText>
  );
}
