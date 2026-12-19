import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { useProPeople } from "@/lib/pro";
import { useTheme } from "@/theme/ThemeProvider";
import { Text } from "./Text";

type Props = { uri?: string | null; name?: string | null; size?: number; online?: boolean; ring?: "none" | "hairline" | "ink" };

/** A round photo with the first letter of the name until it loads, and an optional online dot. */
export function Avatar({ uri, name, size = 40, online, ring = "none" }: Props) {
  const { colors } = useTheme();
  // Ember Pro: a clay ring with a thin gap, like a story ring but steady.
  const pro = useProPeople().data;
  const glow = !!uri && !!pro?.photos.has(uri) && size >= 24;
  const gap = glow ? Math.max(2, Math.round(size * 0.05)) : 0;
  const inner = size - gap * 2;
  const letter = (name?.trim()?.[0] ?? "?").toUpperCase();
  const dot = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {glow && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: Math.max(1.5, size * 0.035), borderColor: colors.primary }]}
        />
      )}
      <View
        style={[
          styles.circle,
          {
            width: inner,
            height: inner,
            backgroundColor: colors.secondary,
            borderWidth: ring === "none" ? 0 : ring === "ink" ? 1.5 : 1,
            borderColor: ring === "ink" ? colors.foreground : colors.border,
          },
        ]}
      >
        <Text style={{ fontFamily: "Figtree-SemiBold", fontSize: inner * 0.42, lineHeight: inner * 0.5 }} tone="muted">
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
