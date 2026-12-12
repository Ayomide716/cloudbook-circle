import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { findMedia, type GifResult } from "@/lib/gifs";
import { STICKER_PACKS, stickerName, stickerSource } from "@/lib/stickers";
import { Icon, type IconName } from "@/icons/Icon";
import { EMOJI_GROUPS } from "@/lib/emoji";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

type Tab = "emoji" | "gifs" | "stickers" | "giphy";
/** As on WhatsApp: emoji, GIFs, then stickers (Ember's own, and animated ones). */
const TABS: { key: Tab; label: string; icon?: IconName }[] = [
  { key: "emoji", label: "Emoji", icon: "Smile" },
  { key: "gifs", label: "GIF" },
  { key: "stickers", label: "Stickers", icon: "StickyNote" },
  { key: "giphy", label: "Animated", icon: "Sparkles" },
];
let recentEmoji: string[] = [];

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
  onEmoji,
}: {
  height: number;
  /** An emoji goes into the message box (only offered where there's one). */
  onEmoji?: (e: string) => void;
  /** Which tabs to offer (all three in chat); one alone hides the tab row. */
  kinds?: Tab[];
  onSticker: (id: string) => void;
  onGif: (url: string) => void;
  onGiphySticker: (url: string) => void;
  /** The search box took or lost the keyboard: the chat keeps the panel open above it. */
  onSearching?: (on: boolean) => void;
}) {
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>(kinds?.[0] ?? (onEmoji ? "emoji" : "stickers"));
  const [group, setGroup] = useState(recentEmoji.length ? "recent" : EMOJI_GROUPS[0].key);
  const [pack, setPack] = useState(STICKER_PACKS[0]?.id ?? "faces");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GifResult[] | null>(null);

  useEffect(() => {
    if (tab === "stickers" || tab === "emoji") return;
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
        <View style={[styles.segment, { borderColor: colors.border }]}>
          {TABS.filter((t) => (!kinds || kinds.includes(t.key)) && (t.key !== "emoji" || onEmoji)).map((t, i) => {
            const on = t.key === tab;
            return (
              <PressableScale
                key={t.key}
                accessibilityRole="tab"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: on }}
                scaleTo={0.95}
                onPress={() => setTab(t.key)}
                style={[styles.tab, i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.border }, on && { backgroundColor: colors.secondary }]}
              >
                {t.icon ? (
                  <Icon name={t.icon} size={20} color={on ? colors.foreground : colors.mutedForeground} />
                ) : (
                  <Text style={styles.gifLabel} color={on ? colors.foreground : colors.mutedForeground}>
                    {t.label}
                  </Text>
                )}
              </PressableScale>
            );
          })}
        </View>
      </View>

      {tab === "emoji" && onEmoji ? (
        <>
          <FlatList
            key={`emoji-${group}`}
            data={group === "recent" ? recentEmoji : (EMOJI_GROUPS.find((x) => x.key === group)?.list ?? [])}
            keyExtractor={(e, i) => `${e}-${i}`}
            numColumns={8}
            contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 8 }}
            initialNumToRender={64}
            renderItem={({ item }) => (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={item}
                scaleTo={0.8}
                onPress={() => {
                  recentEmoji = [item, ...recentEmoji.filter((x) => x !== item)].slice(0, 32);
                  onEmoji(item);
                }}
                style={styles.emojiCell}
              >
                <Text style={styles.emoji}>{item}</Text>
              </PressableScale>
            )}
          />
          <View style={[styles.groups, { borderColor: colors.border }]}>
            {[{ key: "recent", icon: "🕘" }, ...EMOJI_GROUPS].map((x) => (
              <PressableScale
                key={x.key}
                scaleTo={0.9}
                accessibilityRole="tab"
                accessibilityState={{ selected: group === x.key }}
                accessibilityLabel={x.key}
                onPress={() => setGroup(x.key)}
                style={[styles.groupBtn, group === x.key && { backgroundColor: colors.secondary }]}
              >
                <Text style={{ fontSize: 18, opacity: group === x.key ? 1 : 0.55 }}>{x.icon}</Text>
              </PressableScale>
            ))}
          </View>
        </>
      ) : null}

      {tab === "emoji" ? null : tab === "stickers" ? (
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
  tabs: { alignItems: "center", paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  segment: { flexDirection: "row", borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.round, overflow: "hidden" },
  tab: { height: 36, width: 64, alignItems: "center", justifyContent: "center" },
  gifLabel: { fontFamily: fonts.sansBold, fontSize: 13, letterSpacing: 1 },
  emojiCell: { flex: 1 / 8, aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 28, lineHeight: 36 },
  groups: { flexDirection: "row", justifyContent: "space-around", borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  groupBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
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
