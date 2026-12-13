import { useEvent } from "expo";
import { setPlayer } from "@/lib/player-safe";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { nativeCalls } from "../../../modules/ember-calls";
import { noteWatching } from "@/lib/mini-player";
import { usePipMode } from "@/lib/pip";
import { playable } from "@/lib/offline";
import { memo, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, useExclusiveGestures, useLongPressGesture, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compactCount } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { EmberShareSheet } from "@/components/reshare/EmberShareSheet";
import { ExpandableCaption } from "@/components/ExpandableCaption";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { saveReaction, toggleReaction, useUpdatePost, type Post } from "@/lib/feed";
import { haptic } from "@/lib/haptics";
import { Icon, type IconName } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

type Props = {
  post: Post;
  userId: string;
  height: number;
  active: boolean;
  /** Where the feed's copy had got to, so it carries on from there. */
  startAt?: number;
  muted: boolean;
  wide: boolean;
  onToggleMute: () => void;
  onToggleWide: () => void;
  onClose: () => void;
  /** Keep watching in the small player in a corner. */
  onMini: () => void;
  onComments: (post: Post) => void;
};

/**
 * One video, full screen on black, as on Facebook. A tap shows the controls: a big play/pause
 * in the middle, the seek line and times, sound and full-width. They fade after a moment while
 * it plays, and stay while it's paused. Double-tap a side for 10 seconds back or forward, hold
 * near an edge for double speed, drag the line to seek. Like, comment and share sit at the bottom.
 */
export const FullVideo = memo(function FullVideo({
  post,
  userId,
  height,
  active,
  startAt = 0,
  muted,
  wide,
  onToggleMute,
  onToggleWide,
  onClose,
  onMini,
  onComments,
}: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const update = useUpdatePost();
  const [sharing, setSharing] = useState(false);
  const local = playable(post.video_url) ?? post.video_url!;
  const player = useVideoPlayer({ uri: local, useCaching: local === post.video_url }, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
    if (startAt > 0) p.currentTime = startAt;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const [paused, setPaused] = useState(false);
  const [controls, setControls] = useState(true);
  const [fast, setFast] = useState(false);
  const [seekFlash, setSeekFlash] = useState<{ side: -1 | 1; n: number } | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const resumeAfterScrub = useRef(false);

  useEffect(() => {
    setPlayer(player, "muted", muted);
  }, [player, muted]);
  useEffect(() => {
    if (active && !paused) player.play();
    else player.pause();
  }, [player, active, paused]);
  // Controls fade after a moment while it plays; while paused they stay.
  useEffect(() => {
    if (!controls || paused || scrub !== null) return;
    const t = setTimeout(() => setControls(false), 2600);
    return () => clearTimeout(t);
  }, [controls, paused, scrub]);
  useEffect(() => {
    if (!seekFlash) return;
    const t = setTimeout(() => setSeekFlash(null), 650);
    return () => clearTimeout(t);
  }, [seekFlash]);

  const duration = player.duration || 0;
  const seekBy = (secs: number) => {
    if (!duration) return;
    player.currentTime = Math.min(duration - 0.1, Math.max(0, player.currentTime + secs));
  };
  const togglePlay = () => {
    setPaused((p) => !p);
    setControls(true);
  };

  const single = useTapGesture({
    runOnJS: true,
    maxDuration: 250,
    onActivate: () => setControls((c) => !c),
  });
  const double = useTapGesture({
    runOnJS: true,
    numberOfTaps: 2,
    maxDelay: 250,
    onActivate: (e) => {
      const x = e.x / width;
      if (x > 0.35 && x < 0.65) return togglePlay();
      const side = x < 0.5 ? -1 : 1;
      seekBy(side * 10);
      setSeekFlash((f) => ({ side, n: (f?.n ?? 0) + 1 }));
    },
  });
  const hold = useLongPressGesture({
    runOnJS: true,
    minDuration: 300,
    onActivate: (e) => {
      const x = e.x / width;
      if (x < 0.25 || x > 0.75) {
        setPlayer(player, "playbackRate", 2);
        setFast(true);
      }
    },
    onFinalize: () => {
      setPlayer(player, "playbackRate", 1);
      setFast(false);
    },
  });
  const touches = useExclusiveGestures(hold, double, single);

  const scrubTo = (x: number) => {
    const r = Math.min(1, Math.max(0, (x - 20) / (width - 40)));
    setScrub(r);
    if (duration) player.currentTime = r * duration;
  };
  const scrubPan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-4, 4],
    failOffsetY: [-14, 14],
    onBegin: () => setControls(true),
    onActivate: (e) => {
      resumeAfterScrub.current = !paused;
      player.pause();
      scrubTo(e.absoluteX);
    },
    onUpdate: (e) => scrubTo(e.absoluteX),
    onFinalize: () => {
      setScrub(null);
      if (resumeAfterScrub.current && active) player.play();
    },
  });

  // Likes: each tap shows at once, and the database follows the last one.
  const latest = useRef(post);
  latest.current = post;
  const saved = useRef<string | null | undefined>(undefined);
  const syncing = useRef(false);
  const like = async () => {
    if (saved.current === undefined) saved.current = latest.current.myReaction;
    const type = latest.current.myReaction ?? "like";
    if (!latest.current.myReaction) haptic.like();
    update(post.id, (p) => toggleReaction(p, type));
    latest.current = toggleReaction(latest.current, type);
    if (syncing.current) return;
    syncing.current = true;
    try {
      while (saved.current !== latest.current.myReaction) {
        const from = saved.current ?? null;
        const to: string | null = latest.current.myReaction;
        await saveReaction(post.id, userId, from, to ?? from ?? "like");
        saved.current = to;
      }
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      syncing.current = false;
    }
  };

  const shown = controls || paused || scrub !== null;
  const progress = scrub ?? (duration ? Math.min(1, currentTime / duration) : 0);
  const total = Object.values(post.reactions).reduce((a, b) => a + b, 0);
  const liked = !!post.myReaction;

  // Leaving Ember while this plays shrinks it into a small floating window (its own shape).
  const pipMode = usePipMode();
  const [shape, setShape] = useState<{ w: number; h: number }>({ w: 16, h: 9 });
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setShape({ w: size.width, h: size.height });
    });
    return () => sub.remove();
  }, [player]);
  useEffect(() => {
    if (!active) return;
    nativeCalls.autoPip(!paused, shape.w, shape.h);
    return () => nativeCalls.autoPip(false);
  }, [active, paused, shape]);

  // Kept up to date, so the mini player button carries on from the same spot.
  useEffect(() => {
    if (!active) return;
    noteWatching({
      postId: post.id,
      uri: local,
      time: currentTime,
      ratio: shape.w / shape.h,
      muted,
      playing: !paused && status === "readyToPlay",
    });
  }, [active, post.id, local, currentTime, shape, muted, paused, status]);

  if (pipMode && active) {
    return (
      <View style={{ height, backgroundColor: "#000" }}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} surfaceType="textureView" />
      </View>
    );
  }

  return (
    <View style={{ height, backgroundColor: "#000" }}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
        surfaceType="textureView"
        pointerEvents="none"
      />
      <GestureDetector gesture={touches}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="button" accessibilityLabel="Show controls" />
      </GestureDetector>

      {seekFlash && (
        <Animated.View
          key={seekFlash.n}
          entering={FadeIn.duration(100)}
          exiting={FadeOut.duration(300)}
          pointerEvents="none"
          style={[styles.flash, seekFlash.side < 0 ? { left: 28 } : { right: 28 }]}
        >
          <Icon name={seekFlash.side < 0 ? "RotateCcw" : "RotateCw"} size={22} color="#fff" />
          <Text style={styles.small}>10s</Text>
        </Animated.View>
      )}
      {fast && (
        <Animated.View
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(120)}
          pointerEvents="none"
          style={[styles.pill, { top: insets.top + 64 }]}
        >
          <Text style={styles.small}>2× speed</Text>
        </Animated.View>
      )}
      {status === "loading" && !shown && (
        <View pointerEvents="none" style={styles.center}>
          <Icon name="CircleDashed" size={34} color="rgba(255,255,255,0.7)" />
        </View>
      )}

      {shown && (
        <Animated.View
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(220)}
          pointerEvents="box-none"
          style={StyleSheet.absoluteFill}
        >
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.28)" }]} />
          <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
            <Round icon="ChevronDown" label="Close" onPress={onClose} />
            <View style={{ flex: 1 }} />
            <Round icon="PictureInPicture2" label="Mini player" onPress={onMini} />
            <Round icon={muted ? "VolumeX" : "Volume2"} label={muted ? "Turn sound on" : "Mute"} onPress={onToggleMute} />
            <Round icon={wide ? "Minimize2" : "Maximize2"} label={wide ? "Back to upright" : "Full width"} onPress={onToggleWide} />
          </View>
          <View pointerEvents="box-none" style={styles.center}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={paused ? "Play" : "Pause"}
              scaleTo={0.9}
              onPress={togglePlay}
              style={styles.bigPlay}
            >
              <Icon name={paused ? "Play" : "Pause"} size={34} color="#fff" solid />
            </PressableScale>
          </View>
        </Animated.View>
      )}

      <View pointerEvents="box-none" style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}>
        {shown && (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(220)}>
            <Pressable style={styles.author} accessibilityRole="button" onPress={() => openProfile(post.user_id)}>
              <Avatar uri={post.author.avatar} name={post.author.name} size={30} />
              <Text style={styles.name} numberOfLines={1}>
                {post.author.name}
              </Text>
            </Pressable>
            {!!post.content && (
              <View style={{ marginBottom: 8 }}>
                <ExpandableCaption text={post.content} />
              </View>
            )}
            <View style={styles.times}>
              <Text style={styles.small}>{clock(progress * duration)}</Text>
              <Text style={styles.small}>{clock(duration)}</Text>
            </View>
          </Animated.View>
        )}
        <GestureDetector gesture={scrubPan}>
          <View style={styles.lineHit} accessible accessibilityLabel="Seek" accessibilityRole="adjustable">
            <View style={[styles.line, shown && styles.lineTall]}>
              <View style={[styles.lineFill, { width: `${progress * 100}%` }]} />
            </View>
          </View>
        </GestureDetector>
        {shown && (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(220)} style={styles.actions}>
            <Pill
              icon="Heart"
              solid={liked}
              color={liked ? LIKED : "#fff"}
              label={liked ? "Remove your like" : "Like"}
              count={total}
              onPress={like}
            />
            <Pill icon="MessageCircle" label="Comments" count={post.comments} onPress={() => onComments(post)} />
            <Pill icon="Share" label="Share" round onPress={() => setSharing(true)} />
          </Animated.View>
        )}
      </View>
      <EmberShareSheet
        item={{
          kind: "post",
          id: post.id,
          ownerId: post.user_id,
          author: post.author.name,
          content: post.content,
          photo: null,
          audience: post.audience ?? "public",
        }}
        me={userId}
        open={sharing}
        onClose={() => setSharing(false)}
      />
    </View>
  );
});

function Round({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} hitSlop={6} scaleTo={0.9} onPress={onPress} style={styles.round}>
      <Icon name={icon} size={20} color="#fff" />
    </PressableScale>
  );
}

const LIKED = "hsl(16, 55%, 62%)";

/** The same round-ended buttons as on a photo you open from the feed. */
function Pill({
  icon,
  label,
  onPress,
  count,
  round,
  solid,
  color = "#fff",
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  count?: number;
  round?: boolean;
  solid?: boolean;
  color?: string;
}) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={0.9}
      onPress={onPress}
      style={[styles.pillBtn, round && styles.pillRound]}
    >
      <Icon name={icon} size={round ? 20 : 21} color={color} solid={solid} />
      {!!count && count > 0 && <Text style={[styles.pillText, { color }]}>{compactCount(count)}</Text>}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  center: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  bigPlay: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.42)" },
  flash: {
    position: "absolute",
    top: "46%",
    alignItems: "center",
    gap: 2,
    padding: 12,
    borderRadius: 40,
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  pill: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: 12,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  small: { color: "#fff", fontFamily: fonts.sansSemiBold, fontSize: 12 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20 },
  author: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  name: { color: "#fff", fontFamily: fonts.sansSemiBold, fontSize: 15, flexShrink: 1 },
  caption: { color: "rgba(255,255,255,0.9)", fontFamily: fonts.sans, fontSize: 14, lineHeight: 19, marginBottom: 8 },
  times: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  lineHit: { height: 26, justifyContent: "center" },
  line: { height: 2, borderRadius: 1, backgroundColor: "rgba(255,255,255,0.28)", overflow: "hidden" },
  lineTall: { height: 4, borderRadius: 2 },
  lineFill: { height: "100%", backgroundColor: "#fff" },
  actions: { flexDirection: "row", gap: 10, paddingTop: 8 },
  pillBtn: {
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
  pillText: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
});
