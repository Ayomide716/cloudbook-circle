/**
 * Sending photos and videos in a chat, laid out like WhatsApp's attach sheet: a row of round
 * coloured buttons (Gallery, Camera, Video, Stickers) and your recent photos and videos under
 * them. Tap recent ones to pick them (numbered in the order you tap) and Send; Gallery opens the
 * phone's own picker and sends what you choose straight away. No second screen.
 */
import { Image } from "expo-image";
import * as FS from "expo-file-system/legacy";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library/legacy";
import { useEffect, useMemo, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppState, FlatList, Platform, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { usePrefs } from "@/lib/prefs";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

export type AttachItem = {
  key: string;
  uri: string;
  width: number;
  height: number;
  video: boolean;
  /** Seconds. */
  duration: number;
  mime: string | null;
  /** Clockwise turn, in degrees, to apply before sending. */
  rotate?: number;
};
export type AttachResult = { items: AttachItem[]; caption: string; hd: boolean; once: boolean };

const MAX = 30;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

async function toItem(a: MediaLibrary.Asset): Promise<AttachItem> {
  // On Android the asset's own address is a file Ember can read (asking for its "info" needs a
  // location permission Ember doesn't have). Elsewhere, the local copy.
  let uri = a.uri;
  if (Platform.OS !== "android") {
    const info = await MediaLibrary.getAssetInfoAsync(a).catch(() => null);
    uri = info?.localUri ?? a.uri;
  }
  const video = a.mediaType === MediaLibrary.MediaType.video;
  return { key: a.id, uri, width: a.width, height: a.height, video, duration: a.duration ?? 0, mime: video ? "video/mp4" : null };
}

function fromPicker(a: ImagePicker.ImagePickerAsset, i: number): AttachItem {
  const video = a.type === "video";
  return {
    key: `${a.assetId ?? a.uri}-${i}`,
    uri: a.uri,
    width: a.width,
    height: a.height,
    video,
    duration: (a.duration ?? 0) / 1000,
    mime: a.mimeType ?? null,
  };
}

/** The phone's recent photos and videos (or one album), loaded a page at a time. */
function useLibrary(enabled: boolean, album: string | null) {
  const [perm, requestPerm] = MediaLibrary.usePermissions({ granularPermissions: ["photo", "video"] });
  const [assets, setAssets] = useState<MediaLibrary.Asset[]>([]);
  const [after, setAfter] = useState<string | undefined>();
  const [more, setMore] = useState(true);
  const load = async (cursor?: string) => {
    const page = await MediaLibrary.getAssetsAsync({
      first: 80,
      after: cursor,
      album: album ?? undefined,
      mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
      sortBy: [[MediaLibrary.SortBy.creationTime, false]],
    });
    setAssets((cur) => (cursor ? [...cur, ...page.assets] : page.assets));
    setAfter(page.endCursor);
    setMore(page.hasNextPage);
  };
  // Android can give photos and videos separately; if only photos were allowed (say, from the
  // story picker), ask once for videos too, so the grid shows both.
  useEffect(() => {
    if (!enabled || !perm?.granted || Platform.OS !== "android") return;
    MediaLibrary.getPermissionsAsync(false, ["video"])
      .then((v) => (!v.granted && v.canAskAgain ? MediaLibrary.requestPermissionsAsync(false, ["photo", "video"]) : null))
      .then((r) => {
        if (r?.granted) load().catch(() => {});
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, perm?.granted]);
  useEffect(() => {
    if (enabled && perm?.granted) load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, perm?.granted, album]);
  // With "Allow limited access", show the newly shared ones when coming back.
  const limited = perm?.accessPrivileges === "limited";
  useEffect(() => {
    if (!enabled || !limited) return;
    const sub = AppState.addEventListener("change", (st) => st === "active" && load().catch(() => {}));
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, limited]);
  return { perm, requestPerm, assets, limited, loadMore: () => more && after && load(after).catch(() => {}) };
}

const chooseMore = async () => {
  try {
    await MediaLibrary.presentPermissionsPickerAsync(["photo", "video"]);
  } catch {
    // Older Android: the phone's own picker still works.
  }
};

/** The phone's own picker, for anything Ember can't list (or when Ember may not list photos). */
async function phonePicker(types: ImagePicker.MediaType[] = ["images", "videos"]): Promise<AttachItem[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: types,
    allowsMultipleSelection: true,
    selectionLimit: MAX,
    quality: 1,
    orderedSelection: true,
  });
  return res.canceled ? null : res.assets.map(fromPicker);
}

/* ---------------------------------------------------------------- the sheet */

type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Send these now, with a caption and in HD or not. */
  onSend: (items: AttachItem[], caption: string, hd: boolean) => void;
  /** One photo or video from the phone's gallery: the preview (HD, caption, trim) before it sends. */
  onPreview?: (items: AttachItem[]) => void;
  /** A document picked from the phone's files. */
  onDocument: (doc: PickedDoc) => void;
  onCamera: () => void;
  onLocation: () => void;
  onContact: () => void;
  onPoll: () => void;
  /** Who it's going to, shown by Send. */
  to: string;
};

export type PickedDoc = { uri: string; name: string; size: number; type: string };

/** What Ember lets you send as a document: office files, PDFs, text and zips, as on the web. */

export function AttachSheet({ open, onClose, onSend, onPreview, onDocument, onCamera, onLocation, onContact, onPoll, to }: SheetProps) {
  const { colors } = useTheme();
  const toast = useToast();
  const prefs = usePrefs();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lib = useLibrary(open, null);
  const cell = (width - 3 * 3) / 4;
  const [picked, setPicked] = useState<MediaLibrary.Asset[]>([]);
  const [caption, setCaption] = useState("");
  const [hd, setHd] = useState(prefs.chatHd);
  const order = useMemo(() => new Map(picked.map((a, i) => [a.id, i + 1])), [picked]);
  useEffect(() => {
    if (!open) {
      setPicked([]);
      setCaption("");
      setHd(prefs.chatHd);
    }
  }, [open, prefs.chatHd]);

  const close = (then: () => void) => {
    onClose();
    setTimeout(then, 220);
  };
  const toggle = (a: MediaLibrary.Asset) => {
    haptic.tick();
    setPicked((cur) => {
      if (cur.some((x) => x.id === a.id)) return cur.filter((x) => x.id !== a.id);
      if (cur.length >= MAX) {
        toast.show(`You can send up to ${MAX} at once.`);
        return cur;
      }
      return [...cur, a];
    });
  };
  const sendPicked = async () => {
    const items = await Promise.all(picked.map(toItem));
    const words = caption.trim();
    // No caption typed here: the full preview first, to look them over, trim or take one out.
    if (!words && onPreview) return close(() => onPreview(items));
    onClose();
    onSend(items, words, hd);
  };

  const tiles: { label: string; icon: IconName; tint: string; onPress: () => void }[] = [
    {
      label: "Gallery",
      icon: "Images",
      tint: "#3B82F6",
      onPress: () =>
        phonePicker().then((items) => {
          if (!items?.length) return;
          // The preview first, with HD, a caption and a row to switch between them, as on WhatsApp.
          if (onPreview) return close(() => onPreview(items));
          onClose();
          onSend(items, "", hd);
        }),
    },
    { label: "Camera", icon: "Camera", tint: "#EC4899", onPress: () => close(onCamera) },
    { label: "Location", icon: "MapPin", tint: "#22A06B", onPress: () => close(onLocation) },
    { label: "Contact", icon: "User", tint: "#0EA5E9", onPress: () => close(onContact) },
    {
      label: "Document",
      icon: "FileText",
      tint: "#7C6CF2",
      onPress: async () => {
        // Every file shows (Android greys out kinds it can't match to a filter, and phones
        // label documents differently); what can be sent is checked once it's picked.
        const res = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
        const a = res.canceled ? null : res.assets?.[0];
        if (!a) return;
        let size = a.size ?? 0;
        if (!size) {
          const info = await FS.getInfoAsync(a.uri).catch(() => null);
          if (info?.exists) size = info.size ?? 0;
        }
        onClose();
        onDocument({ uri: a.uri, name: a.name || "File", size, type: a.mimeType ?? "" });
      },
    },
    { label: "Poll", icon: "BarChart3", tint: "#F59E0B", onPress: () => close(onPoll) },
  ];

  return (
    <Sheet open={open} onClose={onClose} height={0.62} expandTo={0.92} riseOnKeyboard={false}>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <PressableScale key={t.label} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={t.label} onPress={t.onPress} style={styles.tileWrap}>
            <View style={[styles.tile, { borderColor: colors.border }]}>
              <Icon name={t.icon} size={26} color={t.tint} solid />
            </View>
            <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
              {t.label}
            </Text>
          </PressableScale>
        ))}
      </View>
      {lib.perm && !lib.perm.granted ? (
        <View style={styles.ask}>
          <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
            Let Ember show your recent photos and videos here, so you can send them in a tap.
          </Text>
          {lib.perm.canAskAgain ? <Button label="Show my photos" onPress={() => lib.requestPerm()} /> : null}
        </View>
      ) : (
        <FlatList
          data={lib.assets}
          keyExtractor={(a) => a.id}
          numColumns={4}
          style={{ flex: 1 }}
          columnWrapperStyle={{ gap: 3 }}
          contentContainerStyle={{ gap: 3, paddingBottom: (picked.length ? 130 : 24) + insets.bottom }}
          onEndReached={lib.loadMore}
          onEndReachedThreshold={0.6}
          ListHeaderComponent={
            lib.limited ? (
              <Text variant="second" tone="primary" onPress={chooseMore} style={styles.more} accessibilityRole="button">
                Choose more photos to share with Ember
              </Text>
            ) : undefined
          }
          renderItem={({ item }) => {
            const n = order.get(item.id);
            const video = item.mediaType === MediaLibrary.MediaType.video;
            return (
              <PressableScale
                scaleTo={0.96}
                accessibilityLabel={video ? "Video" : "Photo"}
                accessibilityState={{ selected: !!n }}
                onPress={() => toggle(item)}
                style={{ width: cell, height: cell }}
              >
                <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
                {!!n && <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]} />}
                <View style={[styles.mark, n ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>
                  {!!n && (
                    <Text style={styles.markText} color="#fff">
                      {n}
                    </Text>
                  )}
                </View>
                {video && (
                  <View style={styles.videoTag}>
                    <Icon name="Play" size={11} color="#fff" solid />
                    <Text style={styles.duration} color="#fff">
                      {fmt(item.duration)}
                    </Text>
                  </View>
                )}
              </PressableScale>
            );
          }}
        />
      )}
      {picked.length > 0 && (
        <Animated.View
          entering={SlideInDown.duration(180)}
          exiting={SlideOutDown.duration(160)}
          style={[styles.sendBar, { backgroundColor: colors.card, paddingBottom: 12 + insets.bottom, borderColor: colors.border }]}
        >
          <View style={[styles.captionRow, { backgroundColor: colors.secondary }]}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Add a caption…"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primary}
              style={[styles.caption, { color: colors.foreground }]}
              multiline
            />
            <PressableScale
              scaleTo={0.9}
              accessibilityRole="switch"
              accessibilityState={{ checked: hd }}
              accessibilityLabel="Send in HD"
              onPress={() => setHd((v) => !v)}
              style={[styles.hd, { borderColor: colors.foreground }, hd && { backgroundColor: colors.foreground }]}
            >
              <Text style={styles.hdText} color={hd ? colors.background : colors.foreground}>
                HD
              </Text>
            </PressableScale>
          </View>
          <View style={styles.sendRow}>
            <Animated.Text entering={FadeIn} exiting={FadeOut} style={[styles.sendCount, { color: colors.mutedForeground }]} numberOfLines={1}>
              {picked.length} selected · to {to}
            </Animated.Text>
            <PressableScale
              scaleTo={0.92}
              accessibilityRole="button"
              accessibilityLabel={`Send ${picked.length} to ${to}`}
              onPress={sendPicked}
              style={[styles.sendBtn, { backgroundColor: colors.primary }]}
            >
              <Icon name="Send" size={22} color="#fff" solid />
              <View style={[styles.sendBadge, { backgroundColor: colors.foreground }]}>
                <Text style={styles.markText} color={colors.background}>
                  {picked.length}
                </Text>
              </View>
            </PressableScale>
          </View>
        </Animated.View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 14, rowGap: 14, paddingBottom: 16 },
  tileWrap: { alignItems: "center", gap: 7, width: "25%" },
  tile: { width: 64, height: 50, borderRadius: 25, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  ask: { padding: 28, gap: 16, alignItems: "center" },
  more: { paddingHorizontal: 14, paddingVertical: 10 },
  duration: { fontFamily: fonts.sansSemiBold, fontSize: 11 },
  videoTag: {
    position: "absolute",
    left: 5,
    bottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  mark: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.9)",
    backgroundColor: "rgba(0,0,0,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  markText: { fontFamily: fonts.sansBold, fontSize: 12 },
  sendBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  captionRow: { flexDirection: "row", alignItems: "center", borderRadius: 24, paddingLeft: 16, paddingRight: 8, minHeight: 46, gap: 8 },
  caption: { flex: 1, fontFamily: fonts.sans, fontSize: 16, maxHeight: 100, paddingVertical: 8 },
  hd: { borderWidth: 1.5, borderRadius: 7, paddingHorizontal: 6, height: 24, justifyContent: "center" },
  hdText: { fontFamily: fonts.sansBold, fontSize: 11 },
  sendRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  sendCount: { fontFamily: fonts.sansMedium, fontSize: 14, flexShrink: 1 },
  sendBtn: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  sendBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
});
