import { smallPhoto } from "@shared/photo-sizes";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { IconButton } from "@/components/IconButton";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { formatPrice, MARKET_CATEGORIES, useListings } from "@/lib/places";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, space, stagger } from "@/theme/tokens";

/** Marketplace: things for sale in a two-column grid, filtered by chips. */
export default function Marketplace() {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const q = useListings();
  const [cat, setCat] = useState("All");
  const list = (q.data ?? []).filter((l) => cat === "All" || l.category === cat);
  const w = (width - space.page * 2 - 10) / 2;
  return (
    <Screen
      title="Marketplace"
      back
      padded
      actions={
        <IconButton
          icon="Plus"
          label="Sell something"
          onPress={() => router.push({ pathname: "/create/[kind]", params: { kind: "listing" } })}
        />
      }
    >
      <View style={{ marginHorizontal: -space.page + 14, marginBottom: 10 }}>
        <Chips value={cat} onChange={setCat} options={MARKET_CATEGORIES.map((c) => ({ value: c, label: c }))} />
      </View>
      {q.isLoading ? (
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} w={w} h={w + 56} r={14} />
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="ShoppingBag"
          title="Nothing here yet"
          body={cat === "All" ? "Things people sell show up here." : `Nothing in ${cat} right now.`}
        />
      ) : (
        <View style={styles.grid}>
          {list.map((l, i) => (
            <Animated.View key={l.id} entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)} style={{ width: w }}>
              <PressableScale scaleTo={0.97} onPress={() => router.push({ pathname: "/listing/[id]", params: { id: l.id } })}>
                <View style={[styles.photo, { width: w, height: w, backgroundColor: colors.secondary }]}>
                  {l.image_urls?.[0] ? (
                    <Image
                      source={{ uri: smallPhoto(l.image_urls[0]) }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={160}
                    />
                  ) : (
                    <Icon name="ShoppingBag" size={26} color={colors.mutedForeground} />
                  )}
                </View>
                <Text variant="name" tone="primary" style={{ marginTop: 6 }}>
                  {formatPrice(Number(l.price))}
                </Text>
                <Text variant="body" numberOfLines={1}>
                  {l.title}
                </Text>
                {!!l.location && (
                  <Text variant="second" tone="muted" numberOfLines={1}>
                    {l.location}
                  </Text>
                )}
              </PressableScale>
            </Animated.View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, rowGap: 18 },
  photo: { borderRadius: radius.card, overflow: "hidden", alignItems: "center", justifyContent: "center" },
});
