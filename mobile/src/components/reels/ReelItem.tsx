import { useEvent } from "expo";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView } from "expo-video";
import { memo, useEffect, useRef, useState } from "react";
import { Pressable, Share, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming, Easing } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { HeartBurst } from "@/components/post/HeartBurst";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { WEB_URL } from "@/lib/links";
import type { Reel } from "@/lib/reels";
import { Icon, type IconName } from "@/icons/Icon";

const LIKED = "hsl(4, 78%, 58%)";

type Props = {
  reel: Reel;
  height: number;
  /** This reel is the one on screen and the screen is open. */
  active: boolean;
  /** Within one of the reel on screen: load it so it starts at once. */
  near: boolean;
  muted: boolean;
  bottom: number;
  onToggleMute: () => void;
  onLike: (reel: Reel, like: boolean) => void;
  onComments: (reel: Reel) => void;
};

/** One reel, full screen. Tap to pause, double-tap to like; the video's thin progress line at the bottom. */
export const ReelItem = memo(function ReelItem({ reel, height, active, near, muted, bottom, onToggleMute, onLike, onComments }: Props) {
  const player = useVideoPlayer(near ? reel.video : null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  const [paused, setPaused] = useState(false);
  const [burst, setBurst] = useState(0);
  const [expanded, setExpanded] = useState(false);
  // The video's own shape. Tall videos fill the screen; anything wider (square, landscape)
  // shows whole on a soft blur of itself instead of being cropped and blown up.
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(size.width / size.height);
    });
    return () => sub.remove();
  }, [player]);
  const last = useRef(0);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (active && !paused) player.play();
    else player.pause();
  }, [player, active, paused]);

  // Each time it comes back on screen it plays from the start, unpaused.
  useEffect(() => {
    if (!active) {
      setPaused(false);
      setExpanded(false);
      if (near) player.currentTime = 0;
    }
  }, [active, near, player]);

  const progress = useSharedValue(0);
  useEffect(() => {
    const d = player.duration || 0;
    progress.value = withTiming(d > 0 ? Math.min(1, currentTime / d) : 0, { duration: 250, easing: Easing.linear });
  }, [currentTime, player, progress]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));

  const tap = () => {
    const now = Date.now();
    if (now - last.current < 280) {
      last.current = 0;
      haptic.light();
      setBurst((b) => b + 1);
      if (!reel.liked) onLike(reel, true);
      return;
    }
    last.current = now;
    setTimeout(() => {
      if (last.current === now) {
        haptic.tick();
        setPaused((p) => !p);
      }
    }, 290);
  };

  const ready = status === "readyToPlay";
  // Cover only when the video is close to the screen's own shape (about 9:16 to 3:4).
  const fit: "cover" | "contain" = ratio === null || ratio <= 0.8 ? "cover" : "contain";

  return (
    <View style={{ height, backgroundColor: "#000" }}>
      {fit === "contain" && reel.thumbnail && (
        <Image source={{ uri: reel.thumbnail }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
      )}
      {reel.thumbnail && !ready && <Image source={{ uri: reel.thumbnail }} style={StyleSheet.absoluteFill} contentFit={fit} />}
      {near && (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          nativeControls={false}
          surfaceType="textureView"
          pointerEvents="none"
        />
      )}
      {/* The tap layer sits over the video: Android's video view keeps touches to itself otherwise. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={tap} accessibilityLabel={paused ? "Play" : "Pause"} accessibilityRole="button" />

      {paused && (
        <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} pointerEvents="none" style={styles.playGlyph}>
          <Icon name="Play" size={34} color="rgba(255,255,255,0.92)" solid />
        </Animated.View>
      )}
      {burst > 0 && <HeartBurst key={burst} />}

      <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.55)"]} style={[styles.shade, { height: bottom + 200 }]} />

      <View style={[styles.side, { bottom: bottom + 18 }]}>
        <Action
          icon="Heart"
          solid={reel.liked}
          color={reel.liked ? LIKED : "#fff"}
          label={reel.likes ? String(reel.likes) : "Like"}
          a11y={reel.liked ? "Unlike" : "Like"}
          onPress={() => {
            haptic.light();
            onLike(reel, !reel.liked);
          }}
        />
        <Action
          icon="MessageCircle"
          label={reel.comments ? String(reel.comments) : "Comment"}
          a11y="Comments"
          onPress={() => onComments(reel)}
        />
        <Action
          icon="Share2"
          label="Share"
          a11y="Share"
          onPress={() => {
            haptic.tick();
            Share.share({ message: `${WEB_URL}/reels/${reel.id}` }).catch(() => {});
          }}
        />
        <Action
          icon={muted ? "VolumeX" : "Volume2"}
          label={muted ? "Muted" : "Sound"}
          a11y={muted ? "Turn sound on" : "Mute"}
          onPress={onToggleMute}
        />
      </View>

      <View style={[styles.info, { bottom: bottom + 18 }]}>
        <View style={styles.author}>
          <Avatar uri={reel.author.avatar} name={reel.author.name} size={34} />
          <Text variant="name" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>
            {reel.author.name}
          </Text>
        </View>
        {!!reel.caption && (
          <Pressable onPress={() => setExpanded((e) => !e)}>
            <Text variant="body" color="rgba(255,255,255,0.92)" numberOfLines={expanded ? 8 : 2}>
              {reel.caption}
            </Text>
          </Pressable>
        )}
      </View>

      <View style={[styles.track, { bottom: bottom - 6 }]} pointerEvents="none">
        <Animated.View style={[styles.fill, bar]} />
      </View>
    </View>
  );
});

function Action({
  icon,
  label,
  a11y,
  onPress,
  solid,
  color = "#fff",
}: {
  icon: IconName;
  label: string;
  a11y: string;
  onPress: () => void;
  solid?: boolean;
  color?: string;
}) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={a11y} scaleTo={0.86} onPress={onPress} style={styles.action} hitSlop={6}>
      <Icon name={icon} size={30} color={color} solid={solid} />
      <Text style={styles.actionLabel} color="#fff">
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  playGlyph: {
    position: "absolute",
    alignSelf: "center",
    top: "45%",
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.32)",
  },
  shade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  side: { position: "absolute", right: 10, alignItems: "center", gap: 18 },
  action: { alignItems: "center", gap: 3, minWidth: 48 },
  actionLabel: { fontSize: 12, lineHeight: 15, fontFamily: "Figtree-SemiBold", textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 4 },
  info: { position: "absolute", left: 16, right: 84, gap: 8 },
  author: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: {
    position: "absolute",
    left: 16,
    right: 16,
    height: 2,
    borderRadius: 1,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  fill: { flex: 1, backgroundColor: "rgba(255,255,255,0.9)", transformOrigin: "left" },
});
