/**
 * A chat photo or video, full screen, as on WhatsApp: pinch or double-tap to zoom, drag to move
 * around a zoomed photo, swipe down to close. A video plays with its own controls. The ⋯ menu
 * saves it to the phone or hands it to another app; a view-once item has neither. A post's photos
 * show its author, caption, buttons and page dots at the bottom.
 */
import { Image } from "expo-image";
import { useClosesMini } from "@/lib/mini-player";
import { useVideoPlayer } from "@/lib/video-player";
import { EmberPlayer } from "@/components/video/EmberPlayer";
import { localVideoFor } from "@/lib/local-videos";
import { useEffect, useState } from "react";
import { BackHandler, Modal, Share, StyleSheet, View, useWindowDimensions } from "react-native";
import { useNoScreenshots } from "@/lib/no-screenshots";
import {
  GestureDetector,
  GestureHandlerRootView,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { compactCount } from "@shared/time";
import { LinearGradient } from "expo-linear-gradient";
import { ExpandableCaption } from "@/components/ExpandableCaption";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { saveToPhone } from "@/lib/save-media";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { Text } from "@/components/Text";
import { nowPlaying, stoppedPlaying } from "@/lib/now-playing";
import { spring } from "@/theme/tokens";

/** A post's photos open with its author, caption and buttons at the bottom, as in the web viewer. */
export type ViewingPost = {
  name: string;
  caption: string;
  likes: number;
  comments: number;
  liked: boolean;
  onLike: () => void;
  onComments: () => void;
  onShare: () => void;
};

/** One photo or video; or, with `gallery`, a post's photos to swipe through, starting at `index`. */
export type Viewing = { uri: string; video: boolean; once?: boolean; gallery?: string[]; index?: number; post?: ViewingPost } | null;

/**
 * A view-once item opens on the chat screen itself, not in a separate window, so blocking
 * screenshots there covers it (Android can't block them in a pop-up window).
 */
export function OnceLayer({ onClose, children, style }: { onClose: () => void; children: React.ReactNode; style?: object }) {
  useNoScreenshots(true);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  return <View style={[styles.layer, style]}>{children}</View>;
}

export function MediaViewer({ item, onClose }: { item: Viewing; onClose: () => void }) {
  if (item?.once)
    return (
      <OnceLayer onClose={onClose} style={{ backgroundColor: "#000" }}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <Viewer item={item} onClose={onClose} />
        </GestureHandlerRootView>
      </OnceLayer>
    );
  return (
    <Modal visible={!!item} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>{item && <Viewer item={item} onClose={onClose} />}</GestureHandlerRootView>
    </Modal>
  );
}

function Viewer({ item, onClose }: { item: NonNullable<Viewing>; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Several photos: swipe left and right between them, with "3 / 9" at the top.
  const uris = item.gallery?.length ? item.gallery : [item.uri];
  const [idx, setIdx] = useState(Math.min(Math.max(0, item.index ?? 0), uris.length - 1));
  const uri = uris[idx];
  const slide = useSharedValue(0);
  const axis = useSharedValue(0); // 0 undecided, 1 sideways, 2 down
  const many = uris.length > 1;
  const last = uris.length - 1;
  // The gestures run on the UI thread, so they read the current photo from here.
  const at = useSharedValue(idx);
  useEffect(() => {
    at.value = idx;
  }, [idx, at]);
  // Zoom and position of a photo; the swipe-down that closes.
  const scale = useSharedValue(1);
  const base = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const drop = useSharedValue(0);
  const [menu, setMenu] = useState(false);
  const toast = useToast();

  const pinch = usePinchGesture({
    onUpdate: (e) => {
      "worklet";
      scale.value = Math.min(5, Math.max(1, base.value * e.scale));
    },
    onDeactivate: () => {
      "worklet";
      base.value = scale.value;
      if (scale.value <= 1.02) {
        scale.value = withSpring(1, spring.snappy);
        base.value = 1;
        tx.value = withSpring(0, spring.snappy);
        ty.value = withSpring(0, spring.snappy);
      }
    },
  });
  const go = (dir: number) => {
    setIdx((i) => Math.min(uris.length - 1, Math.max(0, i + dir)));
    slide.value = 0;
    scale.value = 1;
    base.value = 1;
    tx.value = 0;
    ty.value = 0;
  };
  const pan = usePanGesture({
    onActivate: () => {
      "worklet";
      startX.value = tx.value;
      startY.value = ty.value;
      axis.value = 0;
    },
    onUpdate: (e) => {
      "worklet";
      if (scale.value > 1.02) {
        const maxX = ((scale.value - 1) * width) / 2;
        const maxY = ((scale.value - 1) * height) / 2;
        tx.value = Math.min(maxX, Math.max(-maxX, startX.value + e.translationX));
        ty.value = Math.min(maxY, Math.max(-maxY, startY.value + e.translationY));
      } else {
        if (axis.value === 0 && (Math.abs(e.translationX) > 10 || Math.abs(e.translationY) > 10))
          axis.value = many && Math.abs(e.translationX) > Math.abs(e.translationY) ? 1 : 2;
        if (axis.value === 1) {
          // A little resistance past the first and last photo.
          const atEnd = (e.translationX > 0 && at.value === 0) || (e.translationX < 0 && at.value === last);
          slide.value = atEnd ? e.translationX * 0.3 : e.translationX;
        } else if (axis.value === 2) drop.value = Math.max(0, e.translationY);
      }
    },
    onDeactivate: (e) => {
      "worklet";
      if (scale.value > 1.02) return;
      if (axis.value === 1) {
        const dir = slide.value < -width * 0.22 || e.velocityX < -700 ? 1 : slide.value > width * 0.22 || e.velocityX > 700 ? -1 : 0;
        const can = (dir === 1 && at.value < last) || (dir === -1 && at.value > 0);
        if (dir && can) {
          slide.value = withTiming(-dir * width, { duration: 170 }, (done) => {
            if (done) scheduleOnRN(go, dir);
          });
        } else slide.value = withSpring(0, spring.snappy);
        return;
      }
      if (drop.value > 120 || e.velocityY > 900) {
        drop.value = withTiming(height, { duration: 180 });
        scheduleOnRN(onClose);
      } else drop.value = withSpring(0, spring.snappy);
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: () => {
      "worklet";
      const to = scale.value > 1.02 ? 1 : 2.5;
      scale.value = withSpring(to, spring.snappy);
      base.value = to;
      if (to === 1) {
        tx.value = withSpring(0, spring.snappy);
        ty.value = withSpring(0, spring.snappy);
      }
    },
  });
  const gesture = useExclusiveGestures(doubleTap, useSimultaneousGestures(pinch, pan));
  const swipeOnly = usePanGesture({
    activeOffsetY: [-1000, 18],
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      "worklet";
      drop.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      "worklet";
      if (drop.value > 120 || e.velocityY > 900) scheduleOnRN(onClose);
      else drop.value = withSpring(0, spring.snappy);
    },
  });

  const photo = useAnimatedStyle(() => ({
    transform: [{ translateY: drop.value }, { translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));
  const back = useAnimatedStyle(() => ({ opacity: interpolate(drop.value, [0, 300], [1, 0.2], "clamp") }));
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: slide.value }] }));

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="light" />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }, back]} />
      {item.video ? (
        <GestureDetector gesture={swipeOnly}>
          <Animated.View style={[StyleSheet.absoluteFill, photo]}>
            <ViewerVideo uri={item.uri} />
          </Animated.View>
        </GestureDetector>
      ) : (
        <GestureDetector gesture={gesture}>
          <Animated.View style={[StyleSheet.absoluteFill, strip]}>
            {idx > 0 && (
              <Image
                source={{ uri: uris[idx - 1] }}
                style={[StyleSheet.absoluteFill, { left: -width, right: width }]}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            )}
            <Animated.View style={[StyleSheet.absoluteFill, photo]}>
              <Image key={uri} source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" />
            </Animated.View>
            {idx < uris.length - 1 && (
              <Image
                source={{ uri: uris[idx + 1] }}
                style={[StyleSheet.absoluteFill, { left: width, right: -width }]}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            )}
          </Animated.View>
        </GestureDetector>
      )}
      <View style={[styles.top, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <IconButton icon="X" label="Close" variant="glass" size={40} onPress={onClose} />
        {many && (
          <View style={styles.count}>
            <Text variant="second" color="#fff" style={{ fontFamily: "Figtree-SemiBold" }}>
              {idx + 1} of {uris.length}
            </Text>
          </View>
        )}
        {item.once ? (
          <View style={styles.once}>
            <View style={styles.onceMark}>
              <Text style={styles.onceText} color="#fff">
                1
              </Text>
            </View>
            <Text variant="second" color="rgba(255,255,255,0.85)">
              View once
            </Text>
          </View>
        ) : (
          <IconButton icon="MoreHorizontal" label="More" variant="glass" size={40} onPress={() => setMenu(true)} />
        )}
      </View>

      {item.post && (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]} pointerEvents="box-none">
          <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.6)"]} style={StyleSheet.absoluteFill} />
          {item.post.caption ? (
            <ExpandableCaption name={item.post.name} text={item.post.caption} />
          ) : (
            <Text style={styles.name} color="#fff">
              {item.post.name}
            </Text>
          )}
          <View style={styles.pills}>
            <PressableScale
              scaleTo={0.9}
              accessibilityRole="button"
              accessibilityLabel={item.post.liked ? "Remove your like" : "Like"}
              onPress={item.post.onLike}
              style={styles.pill}
            >
              <Icon name="Heart" size={21} color={item.post.liked ? LIKED : "#fff"} solid={item.post.liked} />
              {item.post.likes > 0 && (
                <Text style={styles.pillText} color={item.post.liked ? LIKED : "#fff"}>
                  {compactCount(item.post.likes)}
                </Text>
              )}
            </PressableScale>
            <PressableScale
              scaleTo={0.9}
              accessibilityRole="button"
              accessibilityLabel="Comments"
              onPress={() => {
                onClose();
                item.post!.onComments();
              }}
              style={styles.pill}
            >
              <Icon name="MessageCircle" size={21} color="#fff" />
              {item.post.comments > 0 && (
                <Text style={styles.pillText} color="#fff">
                  {compactCount(item.post.comments)}
                </Text>
              )}
            </PressableScale>
            <PressableScale
              scaleTo={0.9}
              accessibilityRole="button"
              accessibilityLabel="Share"
              onPress={() => {
                onClose();
                item.post!.onShare();
              }}
              style={[styles.pill, styles.pillRound]}
            >
              <Icon name="Share" size={20} color="#fff" />
            </PressableScale>
          </View>
          {many && (
            <View style={styles.dots}>
              {uris.map((u, i) => (
                <View key={`${u}-${i}`} style={[styles.dot, i === idx && styles.dotOn]} />
              ))}
            </View>
          )}
        </View>
      )}

      <Sheet open={menu} onClose={() => setMenu(false)} height="fit">
        <View style={{ paddingBottom: 10 }}>
          <MenuRow
            icon="Download"
            label="Save to phone"
            onPress={async () => {
              setMenu(false);
              try {
                const r = await saveToPhone(uri, item.video);
                toast.show(
                  r === "saved" ? "Saved to your phone" : "Ember needs permission to save to your gallery",
                  r === "saved" ? "success" : "error"
                );
              } catch (e) {
                toast.show(friendlyError(e), "error");
              }
            }}
          />
          <MenuRow
            icon="Share"
            label="Share to another app"
            onPress={() => {
              setMenu(false);
              Share.share({ url: uri, message: uri }).catch(() => {});
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

function MenuRow({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale scaleTo={0.98} accessibilityRole="button" onPress={onPress} style={styles.menuRow}>
      <Icon name={icon} size={21} color={colors.foreground} />
      <Text variant="body">{label}</Text>
    </PressableScale>
  );
}

function ViewerVideo({ uri }: { uri: string }) {
  // Your own video plays from the copy on your phone, at once, as a story does.
  const src = localVideoFor(uri) ?? uri;
  const player = useVideoPlayer(src.startsWith("file:") ? src : { uri: src, useCaching: true }, (p) => {
    p.loop = false;
  });
  useClosesMini(player);
  useEffect(() => {
    const id = `viewer-${uri}`;
    nowPlaying(id, () => player.pause());
    player.play();
    return () => stoppedPlaying(id);
  }, [player, uri]);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Ember's own player, leaving room for the viewer's buttons above and below.
  const h = height - insets.top - insets.bottom - 150;
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
      <EmberPlayer player={player} width={width} height={h} />
    </View>
  );
}

const LIKED = "hsl(16, 55%, 62%)";

const styles = StyleSheet.create({
  layer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 1000 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 18, paddingTop: 40, gap: 12 },
  name: { fontFamily: "Figtree-SemiBold", fontSize: 16 },
  pills: { flexDirection: "row", gap: 10 },
  pill: {
    height: 46,
    minWidth: 46,
    paddingHorizontal: 16,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.35)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pillRound: { paddingHorizontal: 0, width: 46 },
  pillText: { fontFamily: "Figtree-SemiBold", fontSize: 15 },
  dots: { flexDirection: "row", alignSelf: "center", gap: 6, alignItems: "center", paddingTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.45)" },
  dotOn: { width: 18, backgroundColor: "#fff" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12 },
  count: { alignSelf: "center", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: "rgba(20,18,15,0.45)" },
  once: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 6 },
  onceMark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  onceText: { fontSize: 12, fontFamily: "Figtree-Bold", lineHeight: 14 },
});
