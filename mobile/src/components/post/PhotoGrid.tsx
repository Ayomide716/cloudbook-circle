import { Image } from "expo-image";
import { useRef, useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Pressable } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";
import { smallPhoto } from "@shared/photo-sizes";
import { Text } from "../Text";

type Props = { urls: string[]; previews?: string[]; onDoubleTap?: () => void; onOpen?: (i: number) => void };

/**
 * One photo at its own shape (within limits). Two or more swipe sideways, one at a time, as on
 * Instagram, with "2/5" in the corner and dots underneath. A soft blur of each photo shows at
 * once while it loads.
 */
export function PhotoGrid({ urls, previews = [], onDoubleTap, onOpen }: Props) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const w = width - space.page * 2 + 8;
  const n = urls.length;
  const last = useRef(0);
  const [page, setPage] = useState(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const p = Math.round(e.nativeEvent.contentOffset.x / w);
    if (p !== page) setPage(p);
  };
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
          i === 0
            ? (e) => {
                const { width: iw, height: ih } = e.source;
                if (iw && ih) setRatio(Math.min(16 / 9, Math.max(4 / 5, iw / ih)));
              }
            : undefined
        }
      />
    </Pressable>
  );
  let body;
  if (n === 1) body = tile(0, { width: w, height: Math.round(w / (ratio ?? 1)) });
  else {
    // The first photo sets the height for all of them (4:5 tall to 16:9 wide), so nothing jumps.
    const h = Math.round(w / (ratio ?? 4 / 5));
    body = (
      <View>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={32}
          style={{ width: w }}
          nestedScrollEnabled
        >
          {urls.map((_, i) => tile(i, { width: w, height: h }))}
        </ScrollView>
        <View style={styles.count} pointerEvents="none">
          <Text style={styles.countText} color="#fff">
            {page + 1}/{n}
          </Text>
        </View>
      </View>
    );
  }
  const carousel = n > 1;
  return (
    <View>
      <View style={[styles.wrap, { borderRadius: 14 }]}>{body}</View>
      {carousel && (
        <View style={styles.dots} accessibilityElementsHidden>
          {urls.slice(0, 10).map((_, i) => (
            <View
              key={i}
              style={[styles.dot, { backgroundColor: i === Math.min(page, 9) ? colors.primary : colors.border }]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, overflow: "hidden", marginHorizontal: -4 },
  row: { flexDirection: "row" },
  count: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  countText: { fontSize: 12, fontFamily: "Figtree-SemiBold" },
  dots: { flexDirection: "row", justifyContent: "center", gap: 5, marginTop: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
