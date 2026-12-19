import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { POST_BACKGROUNDS } from "@shared/post-backgrounds";
import { fonts } from "@/theme/tokens";
import { useTheme } from "@/theme/ThemeProvider";
import { Text } from "../Text";
import { TaggedText } from "../TaggedText";

/** "@[Name](id)" mentions read as the name. */
const plain = (s: string) => s.replace(/@\[([^\]\n]{1,80})\]\([0-9a-fA-F-]{36}\)/g, "$1");

/** A words-only post reads like a pull quote when short, then steps down as it gets longer. */
function standaloneSize(text: string) {
  const n = text.trim().length;
  const lines = text.split("\n").length;
  if (n <= 90 && lines <= 3) return { fontSize: 23, lineHeight: 30 };
  if (n <= 220 && lines <= 5) return { fontSize: 19, lineHeight: 27 };
  return { fontSize: 17, lineHeight: 25 };
}

/** The colours of a coloured post, from the web app's gradient (135 degrees, three stops). */
function gradient(key: string | null) {
  const css = POST_BACKGROUNDS.find((b) => b.key === key)?.css;
  if (!css) return null;
  const stops = [...css.matchAll(/(#[0-9a-fA-F]{6})\s+(\d+)%/g)];
  return {
    colors: stops.map((s) => s[1]) as [string, string, ...string[]],
    locations: stops.map((s) => Number(s[2]) / 100) as [number, number, ...number[]],
  };
}

type Props = { content: string; standalone: boolean; background: string | null };

/** A post's words: serif, folded at six lines with "See more", or a centred quote card on a colour. */
export function PostText({ content, standalone, background }: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const text = plain(content);
  const g = standalone ? gradient(background) : null;
  if (!text.trim()) return null;
  if (g) {
    return (
      <LinearGradient colors={g.colors} locations={g.locations} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <TaggedText
          style={[styles.quote, { fontSize: text.length > 90 ? 22 : 26, lineHeight: text.length > 90 ? 29 : 33 }]}
          color="#fff"
          tagColor="#fff"
        >
          {text}
        </TaggedText>
      </LinearGradient>
    );
  }
  const size = standalone ? standaloneSize(text) : { fontSize: 17, lineHeight: 25 };
  return (
    <View style={{ marginTop: standalone ? 10 : 8 }}>
      <TaggedText
        style={[{ fontFamily: fonts.serif }, size]}
        numberOfLines={open ? undefined : 6}
        onTextLayout={(e) => {
          if (!open && e.nativeEvent.lines.length >= 6) setLong(true);
        }}
        selectable
      >
        {text}
      </TaggedText>
      {long && (
        <Text variant="name" tone="muted" onPress={() => setOpen((o) => !o)} style={{ marginTop: 2 }} accessibilityRole="button">
          {open ? "See less" : "See more"}
        </Text>
      )}
      <View style={{ height: 0, backgroundColor: colors.border }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 10,
    minHeight: 230,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  quote: {
    fontFamily: fonts.serif,
    textAlign: "center",
    textShadowColor: "rgba(0,0,0,0.18)",
    textShadowRadius: 4,
    textShadowOffset: { width: 0, height: 1 },
  },
});
