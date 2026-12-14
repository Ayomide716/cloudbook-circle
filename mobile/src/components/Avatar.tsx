import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { Text } from "./Text";

type Props = { uri?: string | null; name?: string | null; size?: number; online?: boolean; ring?: "none" | "hairline" | "ink" };

/** A round photo with the first letter of the name until it loads, and an optional online dot. */
export function Avatar({ uri, name, size = 40, online, ring = "none" }: Props) {
  const { colors } = useTheme();
  const letter = (name?.trim()?.[0] ?? "?").toUpperCase();
  const dot = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.circle,
          {
            width: size,
            height: size,
            backgroundColor: colors.secondary,
            borderWidth: ring === "none" ? 0 : ring === "ink" ? 1.5 : 1,
            borderColor: ring === "ink" ? colors.foreground : colors.border,
          },
        ]}
      >
        <Text style={{ fontFamily: "Figtree-SemiBold", fontSize: size * 0.42, lineHeight: size * 0.5 }} tone="muted">
          {letter}
        </Text>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={160} cachePolicy="memory-disk" />
        ) : null}
      </View>
      {online && (
        <View
          style={[
            styles.dot,
            { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.online, borderColor: colors.background },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { borderRadius: 999, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", right: 0, bottom: 0, borderWidth: 2 },
});
