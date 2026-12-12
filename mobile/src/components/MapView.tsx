/**
 * A small map drawn from OpenStreetMap's tiles (no map SDK or key needed), centred on a place
 * with a pin. Moves smoothly when the place changes, for live location.
 */
import { Image } from "expo-image";
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";

const TILE = 256;
const HEADERS = { "User-Agent": "Ember/1.0 (app.ember.social.next)" };

function project(lat: number, lng: number, z: number) {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x: x * TILE, y: y * TILE };
}

export const MapView = memo(function MapView({
  lat,
  lng,
  width,
  height,
  zoom = 15,
  live = false,
  radius = 14,
}: {
  lat: number;
  lng: number;
  width: number;
  height: number;
  zoom?: number;
  live?: boolean;
  radius?: number;
}) {
  const tiles = useMemo(() => {
    const c = project(lat, lng, zoom);
    const left = c.x - width / 2;
    const top = c.y - height / 2;
    const n = 2 ** zoom;
    const out: { key: string; uri: string; x: number; y: number }[] = [];
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wx = ((tx % n) + n) % n;
        out.push({ key: `${zoom}-${tx}-${ty}`, uri: `https://tile.openstreetmap.org/${zoom}/${wx}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
      }
    }
    return out;
  }, [lat, lng, zoom, width, height]);
  return (
    <View style={{ width, height, borderRadius: radius, overflow: "hidden", backgroundColor: "#E8E2D8" }}>
      {tiles.map((t) => (
        <Image
          key={t.key}
          source={{ uri: t.uri, headers: HEADERS }}
          cachePolicy="disk"
          transition={120}
          style={{ position: "absolute", left: t.x, top: t.y, width: TILE, height: TILE }}
        />
      ))}
      <View pointerEvents="none" style={[styles.pinWrap, { left: width / 2 - 14, top: height / 2 - 14 }]}>
        {live && <View style={styles.pulse} />}
        <View style={[styles.pin, { backgroundColor: live ? "#34A853" : "#C2410C" }]} />
      </View>
      <Text style={styles.credit}>© OpenStreetMap</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  pinWrap: { position: "absolute", width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  pulse: { position: "absolute", width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(52,168,83,0.25)" },
  pin: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: "#fff" },
  credit: { position: "absolute", right: 4, bottom: 2, fontSize: 9, color: "rgba(0,0,0,0.55)" },
});
