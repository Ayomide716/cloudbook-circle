/**
 * Sending photos and videos in a chat, laid out like WhatsApp's attach sheet: a row of round
 * coloured buttons (Gallery, Camera, Video, Stickers) and your recent photos and videos under
 * them. Tap recent ones to pick them (numbered in the order you tap) and Send; Gallery opens the
 * phone's own picker and sends what you choose straight away. No second screen.
 */
import { Image } from "expo-image";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library/legacy";
import { useEffect, useMemo, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppState, FlatList, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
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
  /** Send these now. */
  onSend: (items: AttachItem[]) => void;
  /** A document picked from the phone's files. */
  onDocument: (doc: PickedDoc) => void;
  onStickers: () => void;
};

export type PickedDoc = { uri: string; name: string; size: number; type: string };

/** What Ember lets you send as a document: office files, PDFs, text and zips, as on the web. */
const DOC_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.*",
  "application/vnd.ms-*",
  "application/vnd.oasis.opendocument.*",
  "application/rtf",
  "application/zip",
  "application/epub+zip",
  "text/plain",
  "text/csv",
];

export function AttachSheet({ open, onClose, onSend, onStickers, onDocument }: SheetProps) {
  const { colors } = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const lib = useLibrary(open, null);
  const cell = (width - 3 * 3) / 4;
  const [picked, setPicked] = useState<MediaLibrary.Asset[]>([]);
  const order = useMemo(() => new Map(picked.map((a, i) => [a.id, i + 1])), [picked]);
  useEffect(() => {
    if (!open) setPicked([]);
  }, [open]);

  const send = (items: AttachItem[]) => {
    onClose();
    onSend(items);
  };
  const camera = async (video: boolean) => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return toast.show("Ember needs the camera for this. You can allow it in your phone's settings.");
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: video ? ["videos"] : ["images"], quality: 1, videoMaxDuration: 180 });
    if (res.canceled || !res.assets[0]) return;
    send([fromPicker(res.assets[0], 0)]);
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
    send(items);
  };

  const tiles: { label: string; icon: IconName; tint: string; onPress: () => void }[] = [
    {
      label: "Gallery",
      icon: "Images",
      tint: "#3B82F6",
      onPress: () =>
        phonePicker().then((items) => {
          if (items?.length) send(items);
        }),
    },
    { label: "Camera", icon: "Camera", tint: "#EC4899", onPress: () => camera(false) },
    {
      label: "Document",
      icon: "FileText",
      tint: "#7C6CF2",
      onPress: async () => {
        const res = await DocumentPicker.getDocumentAsync({ type: DOC_TYPES, copyToCacheDirectory: true });
        const a = res.canceled ? null : res.assets?.[0];
        if (!a) return;
        onClose();
        onDocument({ uri: a.uri, name: a.name, size: a.size ?? 0, type: a.mimeType ?? "application/octet-stream" });
      },
    },
    {
      label: "Video",
      icon: "Video",
      tint: "#8B5CF6",
      // Your videos, from the phone's own picker (Camera takes a photo).
      onPress: () =>
        phonePicker(["videos"]).then((items) => {
          if (items?.length) send(items);
        }),
    },
    {
      label: "Stickers",
      icon: "Smile",
      tint: "#F59E0B",
      onPress: () => {
        onClose();
        onStickers();
      },
    },
  ];

  return (
    <Sheet open={open} onClose={onClose} height={0.56}>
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
          contentContainerStyle={{ gap: 3, paddingBottom: (picked.length ? 96 : 24) + insets.bottom }}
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
                  <Text style={styles.duration} color="#fff">
                    {fmt(item.duration)}
                  </Text>
                )}
              </PressableScale>
            );
          }}
        />
      )}
      {picked.length > 0 && (
        <Animated.View entering={SlideInDown.duration(180)} exiting={SlideOutDown.duration(160)} style={[styles.sendBar, { backgroundColor: colors.card, paddingBottom: 14 + insets.bottom }]}>
          <Animated.Text entering={FadeIn} exiting={FadeOut} style={[styles.sendCount, { color: colors.foreground }]}>
            {picked.length} selected
          </Animated.Text>
          <PressableScale
            scaleTo={0.92}
            accessibilityRole="button"
            accessibilityLabel={`Send ${picked.length}`}
            onPress={sendPicked}
            style={[styles.sendBtn, { backgroundColor: colors.primary }]}
          >
            <Icon name="Send" size={22} color="#fff" solid />
          </PressableScale>
        </Animated.View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingBottom: 16 },
  tileWrap: { alignItems: "center", gap: 7, width: 68 },
  tile: { width: 62, height: 48, borderRadius: 24, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  ask: { padding: 28, gap: 16, alignItems: "center" },
  more: { paddingHorizontal: 14, paddingVertical: 10 },
  duration: {
    position: "absolute",
    left: 5,
    bottom: 4,
    fontFamily: fonts.sansSemiBold,
    fontSize: 11,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 3,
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
    paddingHorizontal: 18,
    paddingTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sendCount: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
  sendBtn: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});
