import { useEvent } from "expo";
import { useClosesMini } from "@/lib/mini-player";
import { setPlayer } from "@/lib/player-safe";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { memo, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, useExclusiveGestures, useLongPressGesture, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming, Easing } from "react-native-reanimated";
import { openProfile } from "@/lib/nav";
import { playable } from "@/lib/offline";
import { Avatar } from "@/components/Avatar";
import { HeartBurst } from "@/components/post/HeartBurst";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { TaggedText } from "@/components/TaggedText";
import { haptic } from "@/lib/haptics";
import { useWatchLog } from "@/lib/views";
import type { Reel } from "@/lib/reels";
import { useUserId } from "@/lib/session";
import { clearPlayingReel, setPlayingReel } from "@/lib/pip";
import { EmberShareSheet, useReelShares } from "@/components/reshare/EmberShareSheet";
import { Icon, type IconName } from "@/icons/Icon";

const LIKED = "hsl(4, 78%, 58%)";

type Props = {
  reel: Reel;
  height: number;
  /** This reel is the one on screen and the screen is open. */
  active: boolean;
  /** This reel is the one on screen, whether or not Reels is open right now. */
  current: boolean;
  /** Within one of the reel on screen: load it so it starts at once. */
  near: boolean;
  muted: boolean;
  bottom: number;
  onLike: (reel: Reel, like: boolean) => void;
  onComments: (reel: Reel) => void;
  /** Opens the ⋯ sheet (speed, auto scroll, clear display, report…). */
  onMore: (reel: Reel) => void;
  /** Playback speed from the ⋯ sheet. */
  speed: number;
  /** Auto scroll: play once and call onEnded, instead of looping. */
  autoScroll: boolean;
  onEnded: () => void;
  /** Clear display: only the video shows. */
  clear: boolean;
  /** Shown as a small floating window: the video alone. */
  pip?: boolean;
  onExitClear: () => void;
};

/** One reel, full screen. Tap to pause, double-tap to like; the video's thin progress line at the bottom. */
export const ReelItem = memo(function ReelItem({
  reel,
  height,
  active,
  current,
  near,
  muted,
  bottom,
  onLike,
  onComments,
  onMore,
  speed,
  autoScroll,
  onEnded,
  clear,
  pip = false,
  onExitClear,
}: Props) {
  // Cached on the phone: a reel seen once plays at once the next time.
  const local = playable(reel.video);
  const player = useVideoPlayer(near ? { uri: local ?? reel.video, useCaching: local === reel.video } : null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  useClosesMini(player);
  const [paused, setPaused] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shares = useReelShares(reel.id);
  const me = useUserId();
  // The cover shows until the video has drawn its first picture, and never again after that
  // (it used to come back whenever the video buffered or restarted, which looked like a flicker).
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!near) setShown(false);
  }, [near]);
  const [burst, setBurst] = useState(0);
  const [held, setHeld] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // The video's own shape. Full-screen-shaped videos fill the screen; anything wider (4:5,
  // square, landscape) shows whole on black bars, never cropped and blown up.
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(size.width / size.height);
    });
    return () => sub.remove();
  }, [player]);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  // The playing reel lends its player to the floating window, which shows only the video.
  useEffect(() => {
    if (!current || !near) return;
    setPlayingReel({ player, ratio });
    return () => clearPlayingReel(player);
  }, [current, near, player, ratio]);
  // Back from the floating window: the reel takes its video back.
  const [epoch, setEpoch] = useState(0);
  const wasPip = useRef(pip);
  useEffect(() => {
    if (wasPip.current && !pip) setEpoch((e) => e + 1);
    wasPip.current = pip;
  }, [pip]);
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  // For You: how long this reel was watched, saved once it's swiped away.
  useWatchLog("reel", reel.id, current, currentTime, player.duration || 0);

  useEffect(() => {
    setPlayer(player, "muted", muted);
  }, [player, muted]);
  useEffect(() => {
    setPlayer(player, "playbackRate", speed);
  }, [player, speed]);
  useEffect(() => {
    setPlayer(player, "loop", !autoScroll);
  }, [player, autoScroll]);
  // With auto scroll on, the next reel comes up when this one ends.
  const ended = useRef(onEnded);
  ended.current = onEnded;
  const isActive = useRef(active);
  isActive.current = active;
  // Android also reports "played to the end" each time a looping video starts over, so this
  // checks the setting itself: with auto scroll off, a reel only ever loops.
  const auto = useRef(autoScroll);
  auto.current = autoScroll;
  useEffect(() => {
    const sub = player.addListener("playToEnd", () => {
      if (isActive.current && auto.current) ended.current();
    });
    return () => sub.remove();
  }, [player]);

  // Plays while it's the reel on screen and Reels is open, unless you paused it with a tap.
  // Leaving (another tab, a screen on top, Ember in the background) pauses it; coming back
  // carries on from the same spot. Android can still be restoring the video when Ember comes
  // back, so it asks once more a moment later.
  const ready = status === "readyToPlay";
  const wantPlay = active && !paused && !held;
  useEffect(() => {
    if (!wantPlay) {
      if (player.playing) player.pause();
      return;
    }
    if (!player.playing) player.play();
    const again = setTimeout(() => {
      if (!player.playing) player.play();
    }, 400);
    return () => clearTimeout(again);
  }, [player, wantPlay, ready]);

  // Scrolled away: it stops at once, and next time it comes up it starts from the beginning,
  // unpaused, as on TikTok. The neighbours waiting above and below stay at the start too.
  const wasCurrent = useRef(current);
  useEffect(() => {
    if (current === wasCurrent.current) return;
    wasCurrent.current = current;
    // Leaving or coming back, it's never left paused: a tap-pause belongs to one viewing.
    setPaused(false);
    setHeld(false);
    setTapFlash(null);
    if (!current) {
      player.pause();
      setExpanded(false);
      if (near) player.currentTime = 0;
    } else {
      player.currentTime = 0;
    }
  }, [current, near, player]);

  // In case a phone never reports the first picture: once the video is moving, the cover goes.
  useEffect(() => {
    if (!shown && currentTime > 0.25) setShown(true);
  }, [currentTime, shown]);

  const progress = useSharedValue(0);
  useEffect(() => {
    const d = player.duration || 0;
    progress.value = withTiming(d > 0 ? Math.min(1, currentTime / d) : 0, { duration: 250, easing: Easing.linear });
  }, [currentTime, player, progress]);
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));

  // As on the web (and TikTok): a tap pauses or plays; a double tap on the left or right third
  // goes back or forward 10 seconds, in the middle it likes. Hold near an edge for double speed;
  // hold in the middle to pause and clear the screen. Drag along the line at the bottom to seek.
  const { width } = useWindowDimensions();
  const [fast, setFast] = useState(false);
  const [seekFlash, setSeekFlash] = useState<{ side: -1 | 1; n: number } | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  // The 10 s and play/pause marks show for a moment, then fade away (as on TikTok).
  const [tapFlash, setTapFlash] = useState<{ playing: boolean; n: number } | null>(null);
  useEffect(() => {
    if (!seekFlash) return;
    const t = setTimeout(() => setSeekFlash(null), 650);
    return () => clearTimeout(t);
  }, [seekFlash]);
  useEffect(() => {
    if (!tapFlash) return;
    const t = setTimeout(() => setTapFlash(null), 700);
    return () => clearTimeout(t);
  }, [tapFlash]);
  const resumeAfterScrub = useRef(false);
  // Where the buttons and the caption are. A tap there belongs to them: Android hands the same
  // touch to the pause layer underneath too, which is why a Like also paused the reel.
  type Rect = { x: number; y: number; width: number; height: number };
  const sideRect = useRef<Rect | null>(null);
  const infoRect = useRef<Rect | null>(null);
  const onUi = (x: number, y: number) => {
    const inside = (r: Rect | null) => !!r && x >= r.x - 10 && x <= r.x + r.width + 10 && y >= r.y - 10 && y <= r.y + r.height + 10;
    return inside(sideRect.current) || inside(infoRect.current) || y > height - bottom + 6;
  };
  const seekBy = (secs: number) => {
    const d = player.duration || 0;
    if (!d) return;
    player.currentTime = Math.min(d - 0.1, Math.max(0, player.currentTime + secs));
  };
  const single = useTapGesture({
    runOnJS: true,
    maxDuration: 250,
    onActivate: (e) => {
      if (onUi(e.x, e.y)) return;
      setPaused((p) => {
        setTapFlash((f) => ({ playing: p, n: (f?.n ?? 0) + 1 }));
        return !p;
      });
    },
  });
  const double = useTapGesture({
    runOnJS: true,
    numberOfTaps: 2,
    maxDelay: 250,
    onActivate: (e) => {
      if (onUi(e.x, e.y)) return;
      const x = e.x / width;
      if (x < 0.35 || x > 0.65) {
        const side = x < 0.35 ? -1 : 1;
        seekBy(side * 10);
        setSeekFlash((f) => ({ side, n: (f?.n ?? 0) + 1 }));
        return;
      }
      haptic.like();
      setBurst((b) => b + 1);
      if (!reel.liked) onLike(reel, true);
    },
  });
  const hold = useLongPressGesture({
    runOnJS: true,
    minDuration: 300,
    onActivate: (e) => {
      if (onUi(e.x, e.y)) return;
      const x = e.x / width;
      haptic.hold();
      if (x < 0.22 || x > 0.78) {
        setPlayer(player, "playbackRate", 2);
        setFast(true);
      } else {
        setHeld(true);
      }
    },
    onFinalize: () => {
      setPlayer(player, "playbackRate", speed);
      setFast(false);
      setHeld(false);
    },
  });
  const touches = useExclusiveGestures(hold, double, single);
  const scrubTo = (x: number) => {
    const d = player.duration || 0;
    const r = Math.min(1, Math.max(0, (x - 16) / (width - 32)));
    setScrub(r);
    if (d) player.currentTime = r * d;
  };
  const scrubPan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (e) => {
      resumeAfterScrub.current = player.playing;
      player.pause();
      scrubTo(e.absoluteX);
    },
    onUpdate: (e) => scrubTo(e.absoluteX),
    onFinalize: () => {
      setScrub(null);
      if (resumeAfterScrub.current && active && !paused) player.play();
    },
  });

  // Cover only when the video is already close to the screen's shape (9:16 up to about 3:5);
  // until its shape is known it shows whole.
  const fit: "cover" | "contain" = ratio !== null && ratio <= 0.62 ? "cover" : "contain";

  return (
    <View style={{ height, backgroundColor: "#000" }}>
      {near && (
        <VideoView
          key={`v${epoch}`}
          player={player}
          onFirstFrameRender={() => setShown(true)}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          nativeControls={false}
          surfaceType="textureView"
          pointerEvents="none"
        />
      )}
      {reel.thumbnail && !shown && (
        <Image source={{ uri: reel.thumbnail }} style={StyleSheet.absoluteFill} contentFit={fit} pointerEvents="none" />
      )}
      {/* The touch layer sits over the video: Android's video view keeps touches to itself otherwise. */}
      <GestureDetector gesture={touches}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityLabel={paused ? "Play" : "Pause"} accessibilityRole="button" />
      </GestureDetector>
      {fast && speed < 2 && (
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(120)}
          pointerEvents="none"
          style={[styles.fast, { bottom: bottom + 60 }]}
        >
          <Text style={styles.fastText} color="#fff">
            2× speed
          </Text>
        </Animated.View>
      )}
      {seekFlash && (
        <Animated.View
          key={seekFlash.n}
          entering={FadeIn.duration(100)}
          exiting={FadeOut.duration(300)}
          pointerEvents="none"
          style={[styles.seek, seekFlash.side < 0 ? { left: 24 } : { right: 24 }]}
        >
          <Icon name={seekFlash.side < 0 ? "RotateCcw" : "RotateCw"} size={22} color="#fff" />
          <Text style={styles.fastText} color="#fff">
            10s
          </Text>
        </Animated.View>
      )}

      {tapFlash && (
        <Animated.View
          key={tapFlash.n}
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(260)}
          pointerEvents="none"
          style={styles.playGlyph}
        >
          <Icon name={tapFlash.playing ? "Play" : "Pause"} size={34} color="rgba(255,255,255,0.92)" solid />
        </Animated.View>
      )}
      {/* Paused with a tap: the play mark stays until you tap again (as on TikTok). */}
      {paused && active && !tapFlash && !held && (
        <View pointerEvents="none" style={styles.playGlyph}>
          <Icon name="Play" size={34} color="rgba(255,255,255,0.92)" solid />
        </View>
      )}
      {burst > 0 && <HeartBurst key={burst} />}

      {!clear && (
        <LinearGradient
          pointerEvents="none"
          colors={["transparent", "rgba(0,0,0,0.55)"]}
          style={[styles.shade, { height: bottom + 200 }]}
        />
      )}
      {clear && !pip && (
        <Animated.View entering={FadeIn.duration(200)} style={[styles.exitClear, { bottom: bottom + 24 }]}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Show buttons again"
            scaleTo={0.9}
            onPress={onExitClear}
            style={styles.exitBtn}
          >
            <Icon name="Minimize2" size={20} color="#fff" />
          </PressableScale>
        </Animated.View>
      )}

      <View
        onLayout={(e) => (sideRect.current = e.nativeEvent.layout)}
        style={[styles.side, { bottom: bottom + 18 }, (held || clear) && styles.away]}
        pointerEvents={clear ? "none" : "auto"}
      >
        <Action
          icon="Heart"
          solid={reel.liked}
          color={reel.liked ? LIKED : "#fff"}
          label={reel.likes ? String(reel.likes) : "Like"}
          a11y={reel.liked ? "Unlike" : "Like"}
          onPress={() => {
            if (!reel.liked) haptic.like();
            onLike(reel, !reel.liked);
          }}
        />
        <Action
          icon="MessageCircle"
          label={reel.comments ? String(reel.comments) : "Comment"}
          a11y="Comments"
          onPress={() => onComments(reel)}
        />
        <Action icon="Share2" label={shares.data ? String(shares.data) : "Share"} a11y="Share" onPress={() => setSharing(true)} />
        <Action icon="MoreHorizontal" label="More" a11y="More options" onPress={() => onMore(reel)} />
      </View>

      <View
        onLayout={(e) => (infoRect.current = e.nativeEvent.layout)}
        style={[styles.info, { bottom: bottom + 18 }, (held || clear) && styles.away]}
        pointerEvents={clear ? "none" : "auto"}
      >
        <Pressable
          style={styles.author}
          accessibilityRole="button"
          accessibilityLabel={`${reel.author.name}'s profile`}
          onPress={() => openProfile(reel.author.id)}
        >
          <Avatar uri={reel.author.avatar} name={reel.author.name} size={34} />
          <Text variant="name" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>
            {reel.author.name}
          </Text>
        </Pressable>
        {!!reel.caption && (
          <Pressable onPress={() => setExpanded((e) => !e)}>
            <TaggedText variant="body" color="rgba(255,255,255,0.92)" tagColor="#fff" numberOfLines={expanded ? 8 : 2}>
              {reel.caption}
            </TaggedText>
          </Pressable>
        )}
      </View>

      {/* The line at the bottom: drag along it to seek. Its touch area is taller than it looks. */}
      <GestureDetector gesture={scrubPan}>
        <View style={[styles.scrubZone, { bottom: bottom - 20 }]}>
          <View style={[styles.track, scrub !== null && styles.trackBig]}>
            {scrub !== null ? (
              <View style={[styles.fillStatic, { width: `${scrub * 100}%` }]} />
            ) : (
              <Animated.View style={[styles.fill, bar]} />
            )}
          </View>
        </View>
      </GestureDetector>
      {scrub !== null && (
        <View pointerEvents="none" style={[styles.scrubTime, { bottom: bottom + 24 }]}>
          <Text style={styles.fastText} color="#fff">
            {clock(scrub * (player.duration || 0))} / {clock(player.duration || 0)}
          </Text>
        </View>
      )}
      {!!me && (
        <EmberShareSheet
          item={{ kind: "reel", id: reel.id, ownerId: reel.author.id, video: reel.video }}
          me={me}
          open={sharing}
          onClose={() => setSharing(false)}
        />
      )}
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

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const styles = StyleSheet.create({
  away: { opacity: 0 },
  exitClear: { position: "absolute", right: 14 },
  exitBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.4)" },
  fast: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  fastText: { fontFamily: "Figtree-SemiBold", fontSize: 13 },
  seek: {
    position: "absolute",
    top: "45%",
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  scrubZone: { position: "absolute", left: 0, right: 0, height: 30, justifyContent: "center", paddingHorizontal: 16 },
  trackBig: { height: 6, borderRadius: 3 },
  fillStatic: { height: "100%", backgroundColor: "#fff" },
  scrubTime: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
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
    height: 2,
    borderRadius: 1,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  fill: { flex: 1, backgroundColor: "rgba(255,255,255,0.9)", transformOrigin: "left" },
});
