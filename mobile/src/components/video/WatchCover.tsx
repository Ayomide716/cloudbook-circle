import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";

/** Warm pairs, picked by the title so each video keeps its own colour. */
const PAIRS: [string, string][] = [
  ["#B5593A", "#6E2E1F"],
  ["#3E5A4C", "#1F2F27"],
  ["#5A4A7A", "#2C2440"],
  ["#8A6A2E", "#4A3714"],
  ["#2F5470", "#172B3A"],
  ["#7A3A52", "#3D1C29"],
];

/**
 * A cover for a video saved without one: its title on a warm colour, drawn on the phone, so it
 * costs no data. Videos with a saved thumbnail show that instead.
 */
export function WatchCover({ title, duration }: { title: string; duration?: string | null }) {
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = PAIRS[h % PAIRS.length];
  return (
    <View style={StyleSheet.absoluteFill}>
      <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.body}>
        <Text style={styles.title} color="#F4EFE6" numberOfLines={3}>
          {title}
        </Text>
      </View>
      <View style={styles.play}>
        <Icon name="Play" size={18} color="#F4EFE6" solid />
      </View>
      {!!duration && (
        <View style={styles.time}>
          <Text variant="second" color="#F4EFE6" style={{ fontSize: 12 }}>
            {duration}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, justifyContent: "center", paddingHorizontal: 24 },
  title: { fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  play: {
    position: "absolute",
    left: 16,
    bottom: 14,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.28)",
  },
  time: {
    position: "absolute",
    right: 14,
    bottom: 14,
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
});
