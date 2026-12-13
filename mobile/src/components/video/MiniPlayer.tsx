import { useEvent } from "expo";
import { router, usePathname } from "expo-router";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { PressableScale } from "@/components/PressableScale";
import { closeMini, useMini, type Mini } from "@/lib/mini-player";
import { usePipMode } from "@/lib/pip";
import { useAppActive } from "@/lib/screen-active";
import { setPlayer } from "@/lib/player-safe";
import { Icon } from "@/icons/Icon";

// Screens where the small player steps aside (it carries on once you leave them).
const HIDE_ON = ["/video", "/story", "/call", "/group-call", "/reel-new", "/story-new", "/reels", "/add-account"];
const GAP = 12;
const TAB_BAR = 64;

/**
 * The small player in a corner, as on YouTube: it keeps playing what you were watching while you
 * use the rest of Ember. Drag it to any corner, tap it to open it full screen again, or swipe it
 * off the side to close it.
 */
export function MiniPlayer() {
  const mini = useMini();
  const path = usePathname();
  const pip = usePipMode();
  if (!mini || pip) return null;
  return <Floating key={`${mini.postId}:${mini.uri}`} mini={mini} hidden={HIDE_ON.some((p) => path.startsWith(p))} />;
}

function Floating({ mini, hidden }: { mini: Mini; hidden: boolean }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const appActive = useAppActive();
  const [paused, setPaused] = useState(false);
  const player = useVideoPlayer({ uri: mini.uri, useCaching: /^https?:/.test(mini.uri) }, (p) => {
    p.loop = true;
    p.muted = mini.muted;
    if (mini.time > 0) p.currentTime = mini.time;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const playing = appActive && !hidden && !paused;
  useEffect(() => {
    try {
      if (playing) player.play();
      else player.pause();
    } catch {
      // Let go already.
    }
  }, [player, playing]);
  const [muted, setMuted] = useState(mini.muted);
  useEffect(() => setPlayer(player, "muted", muted), [player, muted]);

  // Its size follows the video's shape: wide videos are wider, upright ones taller.
  const ratio = Math.min(16 / 9, Math.max(9 / 16, mini.ratio || 16 / 9));
  const w = ratio >= 1 ? Math.min(220, width * 0.55) : Math.min(132, width * 0.36);
  const h = w / ratio;
  const left = GAP;
  const right = width - w - GAP;
  const top = insets.top + 56;
  const bottom = height - insets.bottom - TAB_BAR - h - GAP;

  const x = useSharedValue(right);
  const y = useSharedValue(bottom);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const pan = usePanGesture({
    minDistance: 6,
    onActivate: () => {
      startX.value = x.value;
      startY.value = y.value;
    },
    onUpdate: (e) => {
      x.value = startX.value + e.translationX;
      y.value = Math.min(bottom + 40, Math.max(top - 20, startY.value + e.translationY));
    },
    onDeactivate: (e) => {
      // Flung or dragged off a side: gone.
      const offLeft = x.value < -w * 0.45 || (e.velocityX < -1400 && x.value < left);
      const offRight = x.value > width - w * 0.55 || (e.velocityX > 1400 && x.value > right);
      if (offLeft || offRight) {
        x.value = withTiming(offLeft ? -w - 20 : width + 20, { duration: 180 }, (done) => {
          if (done) scheduleOnRN(closeMini);
        });
        return;
      }
      // Otherwise it settles in the nearest corner, carried a little by the throw.
      const px = x.value + e.velocityX * 0.08;
      const py = y.value + e.velocityY * 0.08;
      x.value = withSpring(px + w / 2 < width / 2 ? left : right, { damping: 18, stiffness: 180 });
      y.value = withSpring(py + h / 2 < height / 2 ? top : bottom, { damping: 18, stiffness: 180 });
    },
  });
  const place = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));

  const expand = () => {
    const t = player.currentTime ?? mini.time;
    closeMini();
    router.push({ pathname: "/video/[id]", params: { id: mini.postId, t: String(t) } });
  };

  if (hidden) return null;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View entering={FadeIn.duration(180)} style={[styles.box, { width: w, height: h }, place]}>
        <PressableScale scaleTo={0.97} onPress={expand} accessibilityRole="button" accessibilityLabel="Open the video full screen" style={StyleSheet.absoluteFill}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" pointerEvents="none" />
          {status === "loading" && <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.3)" }]} />}
        </PressableScale>
        <View style={styles.controls} pointerEvents="box-none">
          <PressableScale hitSlop={8} onPress={() => setPaused((p) => !p)} style={styles.btn} accessibilityLabel={paused ? "Play" : "Pause"}>
            <Icon name={paused ? "Play" : "Pause"} size={14} color="#fff" solid />
          </PressableScale>
          <PressableScale hitSlop={8} onPress={() => setMuted((m) => !m)} style={styles.btn} accessibilityLabel={muted ? "Sound on" : "Sound off"}>
            <Icon name={muted ? "VolumeX" : "Volume2"} size={14} color="#fff" />
          </PressableScale>
          <View style={{ flex: 1 }} />
          <PressableScale hitSlop={8} onPress={closeMini} style={styles.btn} accessibilityLabel="Close the small player">
            <Icon name="X" size={14} color="#fff" />
          </PressableScale>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  box: {
    position: "absolute",
    left: 0,
    top: 0,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#000",
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  controls: { position: "absolute", left: 6, right: 6, top: 6, flexDirection: "row", gap: 6 },
  btn: { width: 26, height: 26, borderRadius: 13, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
});
