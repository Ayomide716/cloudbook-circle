import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { useProPeople } from "@/lib/pro";
import { useTheme } from "@/theme/ThemeProvider";
import { Text } from "./Text";

type Props = { uri?: string | null; name?: string | null; size?: number; online?: boolean; ring?: "none" | "hairline" | "ink" };

/** A round photo with the first letter of the name until it loads, and an optional online dot. */
export function Avatar({ uri, name, size = 40, online, ring = "none" }: Props) {
  const { colors } = useTheme();
  // Ember Pro: a soft clay glow behind the photo, no hard edge, so a status ring can still sit
  // around it and mean only that.
  const pro = useProPeople().data;
  const glow = !!uri && !!pro?.photos.has(uri) && size >= 24;
  const inner = size;
  const halo = Math.round(size * 1.36);
  const letter = (name?.trim()?.[0] ?? "?").toUpperCase();
  const dot = Math.max(10, Math.round(size * 0.28));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {glow && (
        <Svg
          pointerEvents="none"
          width={halo}
          height={halo}
          style={{ position: "absolute", left: (size - halo) / 2, top: (size - halo) / 2 }}
        >
          <Defs>
            <RadialGradient id="proGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0.62" stopColor={colors.primary} stopOpacity={0.38} />
              <Stop offset="1" stopColor={colors.primary} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={halo / 2} cy={halo / 2} r={halo / 2} fill="url(#proGlow)" />
        </Svg>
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
