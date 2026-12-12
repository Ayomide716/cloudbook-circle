import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import * as MediaLibrary from "expo-media-library/legacy";
import { useEffect, useState } from "react";
import { AppState, FlatList, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";

export type PickedMedia = { type: "image" | "video"; uri: string; mime: string; width: number; height: number; duration: number };

const GAP = 2;
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/**
 * The first screen of "Create story", as on Facebook: tiles at the top (Text, and the phone's
 * own picker), then your recent photos and videos. Tap one to start on it.
 */
export function StoryGallery({ onText, onPick, onClose }: { onText: () => void; onPick: (m: PickedMedia) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [perm, requestPerm] = MediaLibrary.usePermissions({ granularPermissions: ["photo", "video"] });
  const [assets, setAssets] = useState<MediaLibrary.Asset[]>([]);
  const [after, setAfter] = useState<string | undefined>();
  const [more, setMore] = useState(true);
  const [opening, setOpening] = useState<string | null>(null);
  const [onlyVideos, setOnlyVideos] = useState(false);
  const cell = (width - GAP * 2) / 3;

  const load = async (cursor?: string) => {
    const page = await MediaLibrary.getAssetsAsync({
      first: 60,
      after: cursor,
      mediaType: onlyVideos ? [MediaLibrary.MediaType.video] : [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
      sortBy: [[MediaLibrary.SortBy.creationTime, false]],
    });
    setAssets((cur) => (cursor ? [...cur, ...page.assets] : page.assets));
    setAfter(page.endCursor);
    setMore(page.hasNextPage);
  };

  useEffect(() => {
    if (perm?.granted) load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perm?.granted, onlyVideos]);

  // "Select photos" on Android only shows the ones picked; after choosing more, show them too.
  const limited = perm?.accessPrivileges === "limited";
  const chooseMore = async () => {
    try {
      await MediaLibrary.presentPermissionsPickerAsync(["photo", "video"]);
    } catch {
      // Older Android: the phone's own picker still works.
    }
  };
  useEffect(() => {
    if (!limited) return;
    const sub = AppState.addEventListener("change", (st) => st === "active" && load().catch(() => {}));
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limited]);

  const choose = async (a: MediaLibrary.Asset) => {
    if (opening) return;
    setOpening(a.id);
    try {
      // On Android the asset's own address is a file Ember can read. Asking for more (its "info")
      // needs a location permission Ember doesn't have, and failed, so a tap did nothing.
      let uri = a.uri;
      if (Platform.OS !== "android") {
        const info = await MediaLibrary.getAssetInfoAsync(a).catch(() => null);
        uri = info?.localUri ?? a.uri;
      }
      const video = a.mediaType === MediaLibrary.MediaType.video;
      onPick({
        type: video ? "video" : "image",
        uri,
        mime: video ? "video/mp4" : "image/jpeg",
        width: a.width,
        height: a.height,
        duration: a.duration ?? 0,
      });
    } finally {
      setOpening(null);
    }
  };

  // The phone's own picker, for albums and anything not in the recent list.
  const browse = async (kinds: ImagePicker.MediaType[] = ["images", "videos"]) => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: kinds, quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    const video = a.type === "video";
    onPick({
      type: video ? "video" : "image",
      uri: a.uri,
      mime: a.mimeType ?? (video ? "video/mp4" : "image/jpeg"),
      width: a.width,
      height: a.height,
      duration: (a.duration ?? 0) / 1000,
    });
  };

  const header = (
    <View>
      <View style={styles.tiles}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Text story" scaleTo={0.96} onPress={onText} style={styles.tile}>
          <LinearGradient colors={["#B5593A", "#7A3524"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <View style={styles.tileIcon}>
            <Text style={{ fontFamily: fonts.serif, fontSize: 20 }} color="#fff">
              Aa
            </Text>
          </View>
          <Text style={styles.tileLabel} color="#fff">
            Text
          </Text>
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Photos and videos from your phone"
          scaleTo={0.96}
          onPress={() => browse()}
          style={[styles.tile, styles.tileDark]}
        >
          <View style={styles.tileIcon}>
            <Icon name="Images" size={20} color="#fff" />
          </View>
          <Text style={styles.tileLabel} color="#fff">
            Photos & videos
          </Text>
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="A video from your phone"
          scaleTo={0.96}
          onPress={() => browse(["videos"])}
          style={[styles.tile, styles.tileDark]}
        >
          <View style={styles.tileIcon}>
            <Icon name="Video" size={20} color="#fff" />
          </View>
          <Text style={styles.tileLabel} color="#fff">
            Video
          </Text>
        </PressableScale>
      </View>
      <View style={styles.sectionRow}>
        <Text style={styles.section} color="rgba(255,255,255,0.7)">
          {limited ? "Shared with Ember" : "Recent"}
        </Text>
        <View style={{ flexDirection: "row" }}>
          {limited && (
            <Text style={styles.section} color="#fff" onPress={chooseMore} accessibilityRole="button">
              Choose more
            </Text>
          )}
          <Text
            style={styles.section}
            color={onlyVideos ? "#fff" : "rgba(255,255,255,0.55)"}
            onPress={() => setOnlyVideos((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ selected: onlyVideos }}
          >
            {onlyVideos ? "Videos only ✓" : "Videos only"}
          </Text>
        </View>
      </View>
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close} scaleTo={0.9}>
          <Icon name="X" size={24} color="#fff" />
        </PressableScale>
        <Text variant="name" color="#fff">
          Create story
        </Text>
        <View style={{ width: 44 }} />
      </View>

      {perm && !perm.granted ? (
        <View style={{ flex: 1 }}>
          {header}
          <Animated.View entering={FadeIn.duration(250)} style={styles.ask}>
            <Text variant="body" color="rgba(255,255,255,0.7)" style={{ textAlign: "center" }}>
              Let Ember show your recent photos and videos here, so you can pick one in a tap.
            </Text>
            {perm.canAskAgain ? (
              <Button label="Show my photos" onPress={() => requestPerm()} />
            ) : (
              <Button label="Choose from your phone" onPress={() => browse()} />
            )}
          </Animated.View>
        </View>
      ) : (
        <FlatList
          data={assets}
          keyExtractor={(a) => a.id}
          numColumns={3}
          ListHeaderComponent={header}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ gap: GAP, paddingBottom: insets.bottom + 20 }}
          onEndReached={() => more && after && load(after).catch(() => {})}
          onEndReachedThreshold={0.6}
          renderItem={({ item }) => (
            <PressableScale scaleTo={0.97} onPress={() => choose(item)} style={{ width: cell, height: cell * 1.4 }}>
              <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
              {item.mediaType === MediaLibrary.MediaType.video && (
                <Text style={styles.duration} color="#fff">
                  {fmt(item.duration)}
                </Text>
              )}
              {opening === item.id && <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />}
            </PressableScale>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0E0D0C" },
  top: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  tiles: { flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingTop: 6 },
  tile: { flex: 1, maxWidth: 120, height: 150, borderRadius: 16, overflow: "hidden", padding: 12, justifyContent: "space-between" },
  tileDark: { backgroundColor: "rgba(255,255,255,0.08)" },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  tileLabel: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
  section: { fontFamily: fonts.sansSemiBold, fontSize: 14, paddingHorizontal: 12, paddingTop: 20, paddingBottom: 10 },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  ask: { padding: 32, gap: 18, alignItems: "center" },
  duration: {
    position: "absolute",
    right: 6,
    bottom: 6,
    fontFamily: fonts.sansSemiBold,
    fontSize: 12,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowRadius: 4,
  },
});
