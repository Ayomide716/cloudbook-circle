import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { findMedia, type GifResult } from "@/lib/gifs";
import { STICKER_PACKS, stickerName, stickerSource } from "@/lib/stickers";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

type Tab = "stickers" | "gifs" | "giphy";
const TABS: { key: Tab; label: string }[] = [
  { key: "stickers", label: "Stickers" },
  { key: "gifs", label: "GIFs" },
  { key: "giphy", label: "Animated" },
];

/**
 * Where the keyboard was: Ember's stickers, GIFs and animated stickers (GIPHY, then Tenor), each
 * sent as soon as it's tapped, as on WhatsApp.
 */
export function MediaPanel({
  height,
  onSticker,
  onGif,
  onGiphySticker,
  kinds,
  onSearching,
}: {
  height: number;
  /** Which tabs to offer (all three in chat); one alone hides the tab row. */
  kinds?: Tab[];
  onSticker: (id: string) => void;
  onGif: (url: string) => void;
  onGiphySticker: (url: string) => void;
  /** The search box took or lost the keyboard: the chat keeps the panel open above it. */
  onSearching?: (on: boolean) => void;
}) {
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>(kinds?.[0] ?? "stickers");
  const [pack, setPack] = useState(STICKER_PACKS[0]?.id ?? "faces");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GifResult[] | null>(null);

  useEffect(() => {
    if (tab === "stickers") return;
    let live = true;
    setResults(null);
    const t = setTimeout(
      () =>
        findMedia(tab === "gifs" ? "gifs" : "stickers", query)
          .then((r) => live && setResults(r))
          .catch(() => live && setResults([])),
      query ? 350 : 0
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [tab, query]);

  const stickers = STICKER_PACKS.find((p) => p.id === pack)?.stickers ?? [];

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={[styles.panel, { height, borderColor: colors.border, backgroundColor: colors.background }]}
    >
      <View style={[styles.tabs, kinds?.length === 1 && { display: "none" }]}>
        {TABS.filter((t) => !kinds || kinds.includes(t.key)).map((t) => {
          const on = t.key === tab;
          return (
            <PressableScale
              key={t.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              scaleTo={0.95}
              onPress={() => {
                setTab(t.key);
              }}
              style={[styles.tab, { backgroundColor: on ? colors.foreground : colors.secondary }]}
            >
              <Text variant="chip" color={on ? colors.background : colors.foreground}>
                {t.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>

      {tab === "stickers" ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.packs}>
            {STICKER_PACKS.map((p) => (
              <PressableScale key={p.id} scaleTo={0.95} onPress={() => setPack(p.id)} style={styles.packBtn}>
                <Text
                  style={{ fontFamily: p.id === pack ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 13 }}
                  color={p.id === pack ? colors.foreground : colors.mutedForeground}
                >
                  {p.label}
                </Text>
              </PressableScale>
            ))}
          </ScrollView>
          <FlatList
            data={stickers}
            keyExtractor={([id]) => id}
            numColumns={4}
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 12 }}
            renderItem={({ item: [id] }) => (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Send ${stickerName(id)}`}
                scaleTo={0.85}
                onPress={() => {
                  onSticker(id);
                }}
                style={styles.stickerCell}
              >
                <Image source={stickerSource(id)} style={{ width: 64, height: 64 }} contentFit="contain" />
              </PressableScale>
            )}
          />
        </>
      ) : (
        <>
          <View style={[styles.search, { backgroundColor: colors.secondary }]}>
            <Icon name="Search" size={16} color={colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onFocus={() => onSearching?.(true)}
              onBlur={() => onSearching?.(false)}
              placeholder={tab === "gifs" ? "Search GIFs" : "Search stickers"}
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground }]}
            />
          </View>
          {results === null ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.mutedForeground} />
            </View>
          ) : results.length === 0 ? (
            <View style={styles.center}>
              <Text variant="second" tone="muted">
                Nothing found. Try another word.
              </Text>
            </View>
          ) : (
            <FlatList
              key={tab}
              data={results}
              keyExtractor={(g) => g.id}
              numColumns={3}
              contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 12 }}
              renderItem={({ item }) => (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={`Send ${item.title}`}
                  scaleTo={0.94}
                  onPress={() => {
                    if (tab === "gifs") onGif(item.url);
                    else onGiphySticker(item.url);
                  }}
                  style={styles.gifCell}
                >
                  <Image
                    source={{ uri: item.preview }}
                    style={[
                      StyleSheet.absoluteFill,
                      { borderRadius: 10, backgroundColor: tab === "gifs" ? colors.secondary : "transparent" },
                    ]}
                    contentFit={tab === "gifs" ? "cover" : "contain"}
                    autoplay
                  />
                </PressableScale>
              )}
            />
          )}
          <Text variant="second" tone="muted" style={styles.credit}>
            Powered by GIPHY
          </Text>
        </>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  tab: { height: 32, paddingHorizontal: 14, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  packs: { gap: 4, paddingHorizontal: 8 },
  packBtn: { height: 30, paddingHorizontal: 10, justifyContent: "center" },
  stickerCell: { flex: 1 / 4, aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 12,
    marginVertical: 6,
    height: 38,
    borderRadius: radius.round,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  gifCell: { flex: 1 / 3, aspectRatio: 1, margin: 3 },
  credit: { textAlign: "center", fontSize: 11, paddingBottom: 6 },
});
