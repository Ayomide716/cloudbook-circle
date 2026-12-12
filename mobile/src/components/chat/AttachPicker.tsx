/**
 * Sending photos and videos in a chat, in Ember's own take on WhatsApp's flow:
 *
 * 1. AttachSheet: the paperclip opens a sheet with tiles (Gallery, Camera, Video, Stickers) and
 *    your recent photos and videos under them.
 * 2. PhotoPicker: Gallery, or a tap on a recent one, slides up a full picker: an album menu,
 *    pick several (numbered in the order you tap), HD, a caption and Send with the count.
 * 3. The thumbnail with the pencil opens a review: swipe through what you picked, turn a photo,
 *    take one out, make a single one view once.
 */
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library/legacy";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
/** What the full picker opens on: the grid with some already picked, or straight to the review. */
export type PickerStart = { stage: "grid" | "review"; picked: AttachItem[] };

const MAX = 30;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const INK = "#0E0D0C";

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
async function phonePicker(): Promise<AttachItem[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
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
  /** Open the full picker. */
  onPicker: (start: PickerStart) => void;
  onStickers: () => void;
};

export function AttachSheet({ open, onClose, onPicker, onStickers }: SheetProps) {
  const { colors } = useTheme();
  const toast = useToast();
  const { width } = useWindowDimensions();
  const lib = useLibrary(open, null);
  const cell = (width - 3 * 2) / 4;

  const camera = async (video: boolean) => {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return toast.show("Ember needs the camera for this. You can allow it in your phone's settings.");
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: video ? ["videos"] : ["images"], quality: 1, videoMaxDuration: 180 });
    if (res.canceled || !res.assets[0]) return;
    onClose();
    onPicker({ stage: "review", picked: [fromPicker(res.assets[0], 0)] });
  };

  const tiles: { label: string; icon: IconName; onPress: () => void }[] = [
    {
      label: "Gallery",
      icon: "Images",
      onPress: () => {
        onClose();
        if (lib.perm?.granted) onPicker({ stage: "grid", picked: [] });
        else
          phonePicker().then((items) => {
            if (items?.length) onPicker({ stage: "review", picked: items });
          });
      },
    },
    { label: "Camera", icon: "Camera", onPress: () => camera(false) },
    { label: "Video", icon: "Video", onPress: () => camera(true) },
    {
      label: "Stickers",
      icon: "Smile",
      onPress: () => {
        onClose();
        onStickers();
      },
    },
  ];

  return (
    <Sheet open={open} onClose={onClose} height={0.6} expandTo={0.92}>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <PressableScale key={t.label} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={t.label} onPress={t.onPress} style={styles.tileWrap}>
            <View style={[styles.tile, { backgroundColor: colors.secondary }]}>
              <Icon name={t.icon} size={24} color={colors.primary} />
            </View>
            <Text variant="second" style={{ fontFamily: fonts.sansMedium }}>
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
          columnWrapperStyle={{ gap: 3 }}
          contentContainerStyle={{ gap: 3, paddingBottom: 24 }}
          onEndReached={lib.loadMore}
          onEndReachedThreshold={0.6}
          ListHeaderComponent={
            lib.limited ? (
              <Text variant="second" tone="primary" onPress={chooseMore} style={styles.more} accessibilityRole="button">
                Choose more photos to share with Ember
              </Text>
            ) : undefined
          }
          renderItem={({ item }) => (
            <PressableScale
              scaleTo={0.96}
              accessibilityLabel={item.mediaType === MediaLibrary.MediaType.video ? "Video" : "Photo"}
              onPress={async () => {
                const picked = await toItem(item);
                onClose();
                onPicker({ stage: "grid", picked: [picked] });
              }}
              style={{ width: cell, height: cell }}
            >
              <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
              {item.mediaType === MediaLibrary.MediaType.video && (
                <Text style={styles.duration} color="#fff">
                  {fmt(item.duration)}
                </Text>
              )}
            </PressableScale>
          )}
        />
      )}
    </Sheet>
  );
}

/* ----------------------------------------------------------- the full picker */

type PickerProps = {
  start: PickerStart | null;
  onClose: () => void;
  onSend: (r: AttachResult) => void;
};

export function PhotoPicker({ start, onClose, onSend }: PickerProps) {
  return (
    <Modal visible={!!start} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {start && <Picker start={start} onClose={onClose} onSend={onSend} />}
    </Modal>
  );
}

function Picker({ start, onClose, onSend }: { start: PickerStart; onClose: () => void; onSend: (r: AttachResult) => void }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const prefs = usePrefs();
  const { width } = useWindowDimensions();
  const [stage, setStage] = useState(start.stage);
  const [picked, setPicked] = useState<AttachItem[]>(start.picked);
  const [caption, setCaption] = useState("");
  const [hd, setHd] = useState(prefs.chatHd);
  const [once, setOnce] = useState(false);
  const [album, setAlbum] = useState<MediaLibrary.Album | null>(null);
  const [albums, setAlbums] = useState<MediaLibrary.Album[] | null>(null);
  const [albumMenu, setAlbumMenu] = useState(false);
  const lib = useLibrary(true, album?.id ?? null);
  const cell = (width - 3 * 3) / 4;
  const order = useMemo(() => new Map(picked.map((p, i) => [p.key, i + 1])), [picked]);

  useEffect(() => {
    if (picked.length !== 1) setOnce(false);
  }, [picked.length]);
  // Back goes from the review to the grid, then closes.
  const back = () => (stage === "review" && start.stage === "grid" ? setStage("grid") : onClose());

  const toggle = async (a: MediaLibrary.Asset) => {
    haptic.tick();
    if (order.has(a.id)) return setPicked((cur) => cur.filter((p) => p.key !== a.id));
    if (picked.length >= MAX) return toast.show(`You can send up to ${MAX} at a time`);
    const item = await toItem(a);
    setPicked((cur) => (cur.some((p) => p.key === item.key) ? cur : [...cur, item]));
  };

  const openAlbums = async () => {
    setAlbumMenu((v) => !v);
    if (albums) return;
    try {
      const all = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true });
      setAlbums(all.filter((a) => a.assetCount > 0).sort((x, y) => y.assetCount - x.assetCount));
    } catch {
      setAlbums([]);
    }
  };

  const send = () => {
    if (!picked.length) return;
    haptic.like();
    onSend({ items: picked, caption: caption.trim(), hd, once: once && picked.length === 1 });
    onClose();
  };

  const bar = (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {stage === "grid" && picked.length > 0 && (
        <PressableScale scaleTo={0.94} accessibilityLabel="Review and edit" onPress={() => setStage("review")} style={styles.thumb}>
          <Image source={{ uri: picked[picked.length - 1].uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <View style={[StyleSheet.absoluteFill, styles.thumbShade]}>
            <Icon name="Pencil" size={18} color="#fff" />
          </View>
        </PressableScale>
      )}
      <View style={styles.caption}>
        <TextInput
          value={caption}
          onChangeText={setCaption}
          placeholder="Add a caption…"
          placeholderTextColor="rgba(255,255,255,0.45)"
          multiline
          maxLength={2000}
          style={styles.captionInput}
        />
        {picked.length === 1 && (
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="switch"
            accessibilityLabel="View once"
            accessibilityState={{ checked: once }}
            onPress={() => {
              haptic.tick();
              setOnce((v) => !v);
              if (!once) toast.show("View once: they can open it one time");
            }}
            style={[styles.once, once ? styles.onceOn : null]}
          >
            <Text style={styles.onceNum} color={once ? INK : "#fff"}>
              1
            </Text>
          </PressableScale>
        )}
      </View>
      <PressableScale
        scaleTo={0.92}
        accessibilityRole="button"
        accessibilityLabel={picked.length ? `Send ${picked.length}` : "Pick something to send"}
        onPress={send}
        style={[styles.send, { opacity: picked.length ? 1 : 0.45 }]}
      >
        <Icon name="Send" size={22} color={INK} />
        {picked.length > 0 && (
          <Animated.View key={picked.length} entering={ZoomIn.duration(160)} style={styles.count}>
            <Text style={styles.countText} color="#fff">
              {picked.length}
            </Text>
          </Animated.View>
        )}
      </PressableScale>
    </View>
  );

  return (
    <Animated.View entering={SlideInDown.duration(280)} exiting={SlideOutDown.duration(220)} style={[styles.root, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <View style={styles.top}>
          <PressableScale accessibilityRole="button" accessibilityLabel={stage === "review" ? "Back" : "Close"} onPress={back} style={styles.topBtn} scaleTo={0.9}>
            <Icon name={stage === "review" && start.stage === "grid" ? "ChevronLeft" : "X"} size={24} color="#fff" />
          </PressableScale>
          {stage === "grid" ? (
            <PressableScale scaleTo={0.97} accessibilityRole="button" accessibilityLabel="Choose an album" onPress={openAlbums} style={styles.albumBtn}>
              <Text variant="name" color="#fff" numberOfLines={1}>
                {album?.title ?? "Recents"}
              </Text>
              <Icon name="ChevronDown" size={18} color="#fff" />
            </PressableScale>
          ) : (
            <Text variant="name" color="#fff">
              {picked.length === 1 ? "1 selected" : `${picked.length} selected`}
            </Text>
          )}
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="switch"
            accessibilityLabel="Send in HD"
            accessibilityState={{ checked: hd }}
            onPress={() => {
              haptic.tick();
              setHd((v: boolean) => !v);
              toast.show(hd ? "Standard quality: smaller and quicker to send" : "HD: full quality, uses more data");
            }}
            style={[styles.hd, hd ? styles.hdOn : null]}
          >
            <Text style={styles.hdText} color={hd ? INK : "#fff"}>
              HD
            </Text>
          </PressableScale>
        </View>

        {stage === "grid" ? (
          lib.perm && !lib.perm.granted ? (
            <View style={styles.ask}>
              <Text variant="body" color="rgba(255,255,255,0.7)" style={{ textAlign: "center" }}>
                Let Ember show your photos and videos here, so you can pick several in a few taps.
              </Text>
              {lib.perm.canAskAgain ? (
                <Button label="Show my photos" onPress={() => lib.requestPerm()} />
              ) : (
                <Button
                  label="Choose from your phone"
                  onPress={async () => {
                    const items = await phonePicker();
                    if (items?.length) {
                      setPicked(items);
                      setStage("review");
                    }
                  }}
                />
              )}
            </View>
          ) : (
            <FlatList
              data={lib.assets}
              keyExtractor={(a) => a.id}
              numColumns={4}
              style={{ flex: 1 }}
              columnWrapperStyle={{ gap: 3 }}
              contentContainerStyle={{ gap: 3, paddingBottom: 12 }}
              onEndReached={lib.loadMore}
              onEndReachedThreshold={0.6}
              keyboardShouldPersistTaps="handled"
              extraData={order}
              ListHeaderComponent={
                lib.limited ? (
                  <Text style={styles.limited} color="#fff" onPress={chooseMore} accessibilityRole="button">
                    Choose more photos to share with Ember
                  </Text>
                ) : undefined
              }
              renderItem={({ item }) => {
                const n = order.get(item.id);
                return (
                  <PressableScale
                    scaleTo={0.96}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: !!n }}
                    accessibilityLabel={item.mediaType === MediaLibrary.MediaType.video ? "Video" : "Photo"}
                    onPress={() => toggle(item)}
                    style={{ width: cell, height: cell }}
                  >
                    <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
                    {!!n && <View style={[StyleSheet.absoluteFill, styles.dim]} />}
                    {item.mediaType === MediaLibrary.MediaType.video && (
                      <Text style={styles.duration} color="#fff">
                        {fmt(item.duration)}
                      </Text>
                    )}
                    <View style={[styles.badge, n ? styles.badgeOn : null]}>
                      {!!n && (
                        <Text style={styles.badgeText} color={INK}>
                          {n}
                        </Text>
                      )}
                    </View>
                  </PressableScale>
                );
              }}
            />
          )
        ) : (
          <Review picked={picked} setPicked={setPicked} onEmpty={() => (start.stage === "grid" ? setStage("grid") : onClose())} />
        )}

        {albumMenu && stage === "grid" && (
          <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={[styles.albums, { top: 56 }]}>
            <FlatList
              data={[null, ...(albums ?? [])]}
              keyExtractor={(a) => a?.id ?? "recents"}
              renderItem={({ item }) => (
                <PressableScale
                  scaleTo={0.98}
                  onPress={() => {
                    setAlbum(item);
                    setAlbumMenu(false);
                  }}
                  style={styles.albumRow}
                >
                  <Text variant="body" color="#fff" style={{ flex: 1 }} numberOfLines={1}>
                    {item?.title ?? "Recents"}
                  </Text>
                  {item && (
                    <Text variant="second" color="rgba(255,255,255,0.5)">
                      {item.assetCount}
                    </Text>
                  )}
                  {(album?.id ?? null) === (item?.id ?? null) && <Icon name="Check" size={18} color="#fff" />}
                </PressableScale>
              )}
              ListEmptyComponent={
                <Text variant="second" color="rgba(255,255,255,0.6)" style={{ padding: 16 }}>
                  Loading albums…
                </Text>
              }
            />
          </Animated.View>
        )}

        {bar}
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

/** Swipe through what you picked: turn a photo, take one out. */
function Review({
  picked,
  setPicked,
  onEmpty,
}: {
  picked: AttachItem[];
  setPicked: (f: (cur: AttachItem[]) => AttachItem[]) => void;
  onEmpty: () => void;
}) {
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const pager = useRef<FlatList<AttachItem>>(null);
  const current = picked[Math.min(index, picked.length - 1)];
  const go = (i: number) => {
    setIndex(i);
    pager.current?.scrollToIndex({ index: i, animated: true });
  };
  const turn = () => {
    haptic.tick();
    setPicked((cur) => cur.map((p) => (p.key === current.key ? { ...p, rotate: ((p.rotate ?? 0) + 90) % 360 } : p)));
  };
  const remove = () => {
    haptic.tick();
    if (picked.length === 1) {
      setPicked(() => []);
      return onEmpty();
    }
    setPicked((cur) => cur.filter((p) => p.key !== current.key));
    setIndex((i) => Math.max(0, Math.min(i, picked.length - 2)));
  };
  if (!current) return <View style={{ flex: 1 }} />;
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.tools}>
        {!current.video && (
          <PressableScale scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Turn photo" onPress={turn} style={styles.tool}>
            <Icon name="RotateCw" size={20} color="#fff" />
          </PressableScale>
        )}
        <PressableScale scaleTo={0.9} accessibilityRole="button" accessibilityLabel="Take this one out" onPress={remove} style={styles.tool}>
          <Icon name="Trash2" size={20} color="#fff" />
        </PressableScale>
      </View>
      <FlatList
        ref={pager}
        data={picked}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.key}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={{ flex: 1 }}
        renderItem={({ item }) => (
          <View style={{ width, flex: 1, alignItems: "center", justifyContent: "center", padding: 8 }}>
            <Image
              source={{ uri: item.uri }}
              style={{ width: "100%", height: "100%", transform: [{ rotate: `${item.rotate ?? 0}deg` }] }}
              contentFit="contain"
            />
            {item.video && (
              <View style={styles.reviewPlay}>
                <Icon name="Play" size={26} color="#fff" />
              </View>
            )}
          </View>
        )}
      />
      {picked.length > 1 && (
        <FlatList
          data={picked}
          horizontal
          keyExtractor={(p) => `t-${p.key}`}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
          style={{ flexGrow: 0 }}
          renderItem={({ item, index: i }) => (
            <PressableScale scaleTo={0.94} onPress={() => go(i)} style={[styles.strip, i === index ? styles.stripOn : null]}>
              <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            </PressableScale>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 14 },
  tileWrap: { alignItems: "center", gap: 6, width: 72 },
  tile: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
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
  root: { flex: 1, backgroundColor: INK },
  top: { height: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6 },
  topBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  albumBtn: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "60%", paddingHorizontal: 10, paddingVertical: 8 },
  hd: {
    marginRight: 8,
    paddingHorizontal: 7,
    height: 26,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.8)",
    alignItems: "center",
    justifyContent: "center",
  },
  hdOn: { backgroundColor: "#fff", borderColor: "#fff" },
  hdText: { fontFamily: fonts.sansBold, fontSize: 12, letterSpacing: 0.5 },
  limited: { fontFamily: fonts.sansSemiBold, fontSize: 14, paddingHorizontal: 14, paddingVertical: 10 },
  dim: { backgroundColor: "rgba(0,0,0,0.3)" },
  badge: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#fff",
    backgroundColor: "rgba(0,0,0,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeOn: { backgroundColor: "#fff" },
  badgeText: { fontFamily: fonts.sansBold, fontSize: 13, lineHeight: 16 },
  albums: {
    position: "absolute",
    left: 12,
    right: 12,
    maxHeight: 360,
    borderRadius: 16,
    backgroundColor: "#22201D",
    overflow: "hidden",
    elevation: 8,
  },
  albumRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 13 },
  bar: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 10, paddingTop: 8 },
  thumb: { width: 48, height: 48, borderRadius: 12, overflow: "hidden" },
  thumbShade: { backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  caption: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.1)",
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 6,
  },
  captionInput: { flex: 1, color: "#fff", fontFamily: fonts.sans, fontSize: 16, maxHeight: 110, paddingVertical: 10 },
  once: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.8,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  onceOn: { backgroundColor: "#fff" },
  onceNum: { fontFamily: fonts.sansBold, fontSize: 13, lineHeight: 16 },
  send: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  count: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 5,
    backgroundColor: "#B5593A",
    borderWidth: 2,
    borderColor: INK,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontFamily: fonts.sansBold, fontSize: 11, lineHeight: 14 },
  tools: { flexDirection: "row", justifyContent: "flex-end", gap: 6, paddingHorizontal: 10 },
  tool: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  reviewPlay: {
    position: "absolute",
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  strip: { width: 52, height: 52, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: "transparent" },
  stripOn: { borderColor: "#fff" },
});
