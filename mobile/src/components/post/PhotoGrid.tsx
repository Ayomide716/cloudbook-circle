import { Image } from "expo-image";
import { useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { Pressable } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";
import { smallPhoto } from "@shared/photo-sizes";
import { Text } from "../Text";

type Props = { urls: string[]; previews?: string[]; onDoubleTap?: () => void; onOpen?: (i: number) => void };

/**
 * Photos in a smart grid, as on the web: one photo at its own shape (within limits), two side
 * by side, three as one big and two small, four or more as a 2 x 2 with "+N" on the last.
 * A soft blur of each photo shows at once while it loads.
 */
export function PhotoGrid({ urls, previews = [], onDoubleTap, onOpen }: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const w = width - space.page * 2 + 8;
  const n = urls.length;
  const last = useRef(0);
  // One photo shows at its own shape, as on Instagram: from 4:5 tall to 16:9 wide, filling the
  // width with no stretching (a slight crop only beyond those limits).
  const [ratio, setRatio] = useState<number | null>(null);
  const tile = (i: number, style: object) => (
    <Pressable
      key={i}
      accessibilityRole="imagebutton"
      accessibilityLabel={`Photo ${i + 1} of ${n}`}
      onPress={() => {
        const now = Date.now();
        if (now - last.current < 280) {
          last.current = 0;
          onDoubleTap?.();
          return;
        }
        last.current = now;
        if (onOpen) setTimeout(() => last.current === now && onOpen(i), 290);
      }}
      style={[style, { backgroundColor: colors.secondary, overflow: "hidden" }]}
    >
      <Image
        source={{ uri: smallPhoto(urls[i]) }}
        placeholder={previews[i] ? { uri: previews[i] } : undefined}
        placeholderContentFit="cover"
        contentFit="cover"
        transition={200}
        cachePolicy="memory-disk"
        recyclingKey={urls[i]}
        style={StyleSheet.absoluteFill}
        onLoad={
          n === 1
            ? (e) => {
                const { width: iw, height: ih } = e.source;
                if (iw && ih) setRatio(Math.min(16 / 9, Math.max(4 / 5, iw / ih)));
              }
            : undefined
        }
      />
      {n > 4 && i === 3 && (
        <View style={[StyleSheet.absoluteFill, styles.more]}>
          <Text style={styles.moreText} color="#fff">
            +{n - 4}
          </Text>
        </View>
      )}
    </Pressable>
  );
  const gap = 3;
  let body;
  if (n === 1) body = tile(0, { width: w, height: Math.round(w / (ratio ?? 1)) });
  else if (n === 2)
    body = (
      <View style={styles.row}>{[0, 1].map((i) => tile(i, { width: (w - gap) / 2, height: w * 0.62, marginLeft: i ? gap : 0 }))}</View>
    );
  else if (n === 3)
    body = (
      <View style={styles.row}>
        {tile(0, { width: (w - gap) * 0.62, height: w * 0.8 })}
        <View style={{ marginLeft: gap }}>
          {tile(1, { width: (w - gap) * 0.38, height: (w * 0.8 - gap) / 2 })}
          {tile(2, { width: (w - gap) * 0.38, height: (w * 0.8 - gap) / 2, marginTop: gap })}
        </View>
      </View>
    );
  else
    body = (
      <View style={[styles.row, { flexWrap: "wrap", width: w }]}>
        {[0, 1, 2, 3].map((i) =>
          tile(i, { width: (w - gap) / 2, height: (w - gap) / 2, marginLeft: i % 2 ? gap : 0, marginTop: i > 1 ? gap : 0 })
        )}
      </View>
    );
  return <View style={[styles.wrap, { borderRadius: 14 }]}>{body}</View>;
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, overflow: "hidden", marginHorizontal: -4 },
  row: { flexDirection: "row" },
  more: { backgroundColor: "rgba(0,0,0,0.42)", alignItems: "center", justifyContent: "center" },
  moreText: { fontFamily: "Newsreader-Medium", fontSize: 30 },
});
