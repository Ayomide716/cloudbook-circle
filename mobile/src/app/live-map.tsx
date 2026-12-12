/** A bigger map for a shared or live location, following it as it moves. */
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { MapView } from "@/components/MapView";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { stopLive, useLiveRow, useLiveShare } from "@/lib/live-location";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

export default function LiveMap() {
  const p = useLocalSearchParams<{ lat: string; lng: string; id?: string; name?: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [zoom, setZoom] = useState(16);
  const { row, live } = useLiveRow(p.id ?? "");
  const sharing = useLiveShare();
  const lat = row?.lat ?? Number(p.lat);
  const lng = row?.lng ?? Number(p.lng);
  const ago = row ? Math.max(0, Math.round((Date.now() - Date.parse(row.updated_at)) / 60_000)) : 0;
  const until = row ? new Date(row.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const mapH = height - insets.top - insets.bottom - 200;
  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.top}>
        <IconButton icon="ChevronLeft" label="Back" variant="plain" onPress={() => router.back()} />
        <Text style={styles.title} numberOfLines={1}>
          {p.id ? (live ? "Live location" : "Live location ended") : "Location"}
        </Text>
        <View style={{ width: 40 }} />
      </View>
      <View>
        <MapView lat={lat} lng={lng} width={width} height={mapH} zoom={zoom} live={live} radius={0} />
        <View style={styles.zoom}>
          <PressableScale accessibilityLabel="Zoom in" onPress={() => setZoom((z) => Math.min(18, z + 1))} style={[styles.zoomBtn, { backgroundColor: colors.card }]}>
            <Text style={styles.zoomText}>+</Text>
          </PressableScale>
          <PressableScale accessibilityLabel="Zoom out" onPress={() => setZoom((z) => Math.max(3, z - 1))} style={[styles.zoomBtn, { backgroundColor: colors.card }]}>
            <Text style={styles.zoomText}>−</Text>
          </PressableScale>
        </View>
      </View>
      <View style={{ padding: space.page, gap: 10 }}>
        {p.id ? (
          <Text variant="second" tone="muted">
            {live ? `${p.name ? `${p.name} · ` : ""}until ${until} · ${ago < 1 ? "updated just now" : `updated ${ago} min ago`}` : "This is the last place shared."}
          </Text>
        ) : null}
        <Button
          label="Open in Google Maps"
          icon="MapPin"
          variant="soft"
          full
          onPress={() => Linking.openURL(`geo:${lat},${lng}?q=${lat},${lng}`).catch(() => Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`))}
        />
        {!!p.id && sharing?.id === p.id && live && <Button label="Stop sharing" variant="outline" full onPress={() => stopLive()} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, height: 52 },
  title: { fontFamily: fonts.sansSemiBold, fontSize: 17, flex: 1, textAlign: "center" },
  zoom: { position: "absolute", right: 12, bottom: 12, gap: 8 },
  zoomBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", elevation: 3 },
  zoomText: { fontFamily: fonts.sansSemiBold, fontSize: 24, lineHeight: 28 },
});
