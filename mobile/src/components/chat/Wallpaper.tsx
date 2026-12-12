/**
 * The wallpaper behind a chat (drawn here), and the sheet to pick one: plain, a pattern, a soft
 * colour or your own photo with a dim, for this chat or all chats.
 */
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Path, Pattern, Rect } from "react-native-svg";
import { Chips } from "@/components/Chips";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { getPrefs } from "@/lib/prefs";
import { hasOwnWallpaper, keepWallpaperPhoto, parseWallpaper, PATTERNS, setWallpaper, SOLIDS, type Wallpaper } from "@/lib/chat-look";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

/** Draws a pattern as a tiled SVG, in the words' colour at a whisper, so bubbles stay clear. */
function PatternFill({ id, ink, size = 1 }: { id: string; ink: string; size?: number }) {
  const t = 28 * size;
  const mark =
    id === "dots" ? (
      <Circle cx={t / 2} cy={t / 2} r={1.6 * size} fill={ink} />
    ) : id === "grid" ? (
      <Path d={`M ${t} 0 L 0 0 0 ${t}`} stroke={ink} strokeWidth={0.8} fill="none" />
    ) : id === "waves" ? (
      <Path d={`M 0 ${t / 2} Q ${t / 4} ${t / 2 - 5 * size} ${t / 2} ${t / 2} T ${t} ${t / 2}`} stroke={ink} strokeWidth={1.1} fill="none" />
    ) : (
      // Embers: a small flame shape, scattered.
      <Path
        d={`M ${t * 0.3} ${t * 0.62} c 0 -${4 * size} ${4 * size} -${5 * size} ${3 * size} -${9 * size} c ${4 * size} ${2 * size} ${6 * size} ${6 * size} ${3 * size} ${9 * size} c -${1.5 * size} ${1.5 * size} -${6 * size} ${1.5 * size} -${6 * size} 0 z`}
        fill={ink}
      />
    );
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <Pattern id={`p-${id}`} width={t} height={t} patternUnits="userSpaceOnUse">
          {mark}
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#p-${id})`} />
    </Svg>
  );
}

/** Fills its parent with the wallpaper. */
export function WallpaperView({ w }: { w: Wallpaper }) {
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  if (w.kind === "plain") return null;
  const ink = dark ? "rgba(255,255,255,0.07)" : "rgba(40,30,20,0.08)";
  if (w.kind === "pattern")
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <PatternFill id={w.id} ink={ink} />
      </View>
    );
  if (w.kind === "solid") {
    const s = SOLIDS.find((x) => x.id === w.id);
    return <View style={[StyleSheet.absoluteFill, { backgroundColor: s ? (dark ? s.dark : s.light) : colors.background }]} pointerEvents="none" />;
  }
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={{ uri: w.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      {/* The dim keeps bubbles and day labels readable over a busy photo. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "#000" : "#fff", opacity: (w.dim ?? 0) / 100 }]} />
    </View>
  );
}

const DIMS = [0, 20, 40, 60];

/** Pick a wallpaper for this chat, or for all chats. */
export function WallpaperSheet({ open, onClose, other }: { open: boolean; onClose: () => void; other: string }) {
  const { colors, scheme } = useTheme();
  const dark = scheme === "dark";
  const toast = useToast();
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (open) setAll(!hasOwnWallpaper(other));
  }, [open, other]);
  const prefs = getPrefs();
  const current = parseWallpaper(all ? prefs.chatWallpaper : (prefs.chatWallpapers[other] ?? prefs.chatWallpaper));
  const [, bump] = useState(0);

  const choose = (value: string) => {
    haptic.tick();
    setWallpaper(value, { other, all });
    bump((n) => n + 1);
  };
  const photo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    try {
      const kept = await keepWallpaperPhoto(res.assets[0].uri);
      choose(`photo:20:${kept}`);
    } catch {
      toast.show("Couldn't use that photo. Please try another.", "error");
    }
  };

  const swatch = (key: string, label: string, value: string, body: React.ReactNode, on: boolean) => (
    <PressableScale
      key={key}
      scaleTo={0.95}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={() => choose(value)}
      style={styles.cellWrap}
    >
      <View style={[styles.cell, { borderColor: on ? colors.primary : colors.border, backgroundColor: colors.background }]}>
        {body}
        {on && (
          <View style={[styles.tick, { backgroundColor: colors.primary }]}>
            <Icon name="Check" size={12} color={colors.primaryForeground} />
          </View>
        )}
      </View>
      <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
        {label}
      </Text>
    </PressableScale>
  );

  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 16, paddingBottom: 10, gap: 12 }}>
        <Text variant="sectionTitle">Wallpaper</Text>
        <Chips
          scroll={false}
          value={all ? "all" : "this"}
          onChange={(v: string) => setAll(v === "all")}
          options={[
            { value: "this", label: "This chat" },
            { value: "all", label: "All chats" },
          ]}
        />
        <View style={styles.grid}>
          {swatch("plain", "Plain", "plain", null, current.kind === "plain")}
          {PATTERNS.map((p) =>
            swatch(p.id, p.label, `pattern:${p.id}`, <PatternFill id={p.id} ink={dark ? "rgba(255,255,255,0.22)" : "rgba(40,30,20,0.22)"} size={0.7} />, current.kind === "pattern" && current.id === p.id)
          )}
          {SOLIDS.map((s) =>
            swatch(s.id, s.label, `solid:${s.id}`, <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? s.dark : s.light }]} />, current.kind === "solid" && current.id === s.id)
          )}
          <PressableScale scaleTo={0.95} accessibilityRole="button" accessibilityLabel="Your own photo" onPress={photo} style={styles.cellWrap}>
            <View style={[styles.cell, { borderColor: current.kind === "photo" ? colors.primary : colors.border, alignItems: "center", justifyContent: "center" }]}>
              {current.kind === "photo" ? (
                <Image source={{ uri: current.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <Icon name="ImagePlus" size={22} color={colors.mutedForeground} />
              )}
            </View>
            <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
              Your photo
            </Text>
          </PressableScale>
        </View>
        {current.kind === "photo" && (
          <View style={{ gap: 6 }}>
            <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
              Dim the photo, so messages stand out
            </Text>
            <Chips
              scroll={false}
              value={String(current.dim ?? 0)}
              onChange={(v: string) => choose(`photo:${v}:${current.uri}`)}
              options={DIMS.map((d) => ({ value: String(d), label: d ? `${d}%` : "None" }))}
            />
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  cellWrap: { width: "22%", alignItems: "center", gap: 4 },
  cell: { width: "100%", aspectRatio: 0.62, borderRadius: 12, borderWidth: 2, overflow: "hidden" },
  tick: { position: "absolute", right: 5, top: 5, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
