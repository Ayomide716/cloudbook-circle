import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { STATUS, type AdStatus, type MyAd } from "@/lib/ads";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

/** The ad's state as a small coloured pill. */
export function StatusPill({ status }: { status: AdStatus }) {
  const { colors } = useTheme();
  const s = STATUS[status];
  const fg = s.tone === "success" ? colors.online : s.tone === "danger" ? colors.destructive : s.tone === "primary" ? colors.primary : colors.mutedForeground;
  return (
    <View style={[styles.pill, { borderColor: fg }]}>
      <View style={[styles.pillDot, { backgroundColor: fg }]} />
      <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 12 }} color={fg}>
        {s.label}
      </Text>
    </View>
  );
}

/** A small square of the ad's first picture (or a placeholder). */
export function AdThumb({ ad, size = 56 }: { ad: Pick<MyAd, "media">; size?: number }) {
  const { colors } = useTheme();
  const first = ad.media[0];
  const uri = first ? (first.type === "video" ? first.cover : first.url) : null;
  return (
    <View style={{ width: size, height: size, borderRadius: radius.field, overflow: "hidden", backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="Megaphone" size={22} color={colors.mutedForeground} />}
      {first?.type === "video" && (
        <View style={styles.play}>
          <Icon name="Play" size={12} color="#fff" solid />
        </View>
      )}
    </View>
  );
}

/** Views, clicks and the share who tapped. */
export function AdStats({ ad }: { ad: Pick<MyAd, "views" | "clicks"> }) {
  const { colors } = useTheme();
  const rate = ad.views ? Math.round((ad.clicks / ad.views) * 1000) / 10 : 0;
  const cell = (n: string, label: string) => (
    <View style={[styles.cell, { backgroundColor: colors.secondary }]}>
      <Text style={{ fontFamily: fonts.sansBold, fontSize: 20 }}>{n}</Text>
      <Text variant="second" tone="muted">
        {label}
      </Text>
    </View>
  );
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {cell(ad.views.toLocaleString(), "Views")}
      {cell(ad.clicks.toLocaleString(), "Taps")}
      {cell(`${rate}%`, "Tap rate")}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, height: 24, borderRadius: 12, borderWidth: 1, alignSelf: "flex-start" },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  play: { position: "absolute", width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
  cell: { flex: 1, borderRadius: radius.field, paddingVertical: 12, alignItems: "center", gap: 2 },
});
