/**
 * Ember's own video player, for Watch and saved (offline) videos, in place of Android's plain
 * controls. Tap to show or hide the controls; double-tap the left or right half to go back or
 * forward 10 seconds; drag the bar to move through the video; a speed button; full screen turns
 * the phone sideways; and a lock hides every control so a tap in a pocket can't stop the video.
 */
import { useEvent } from "expo";
import * as ScreenOrientation from "expo-screen-orientation";
import { VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, Modal, Pressable, StatusBar, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/icons/Icon";
import { haptic } from "@/lib/haptics";
import { fonts } from "@/theme/tokens";
import { clearPipVideo, pipShape, setPipVideo, usePipMode, usePipPlayback } from "@/lib/pip";
import { nativeCalls } from "../../../modules/ember-calls";
import { setPlayer } from "@/lib/player-safe";
import { Text } from "../Text";

const SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;
const SKIP = 10;
const HIDE_AFTER = 3000;

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

type Props = {
  player: VideoPlayer;
  /** Shown at the top of the controls (the video's title). */
  title?: string | null;
  /** Width and height on the page (full screen fills the phone). */
  width: number;
  height: number;
  /** Something to keep in the top left corner over the video, like a back button. */
  corner?: ReactNode;
  /** Where to start, in seconds (where you stopped last time). */
  startAt?: number;
  /** Called every few seconds while it plays, and when it ends, with where it got to. */
  onProgress?: (at: number, duration: number) => void;
  onEnd?: () => void;
  /** The video to play next: when this one ends it counts down from 5 and plays it, unless you cancel. */
  upNext?: { title: string; thumb: string | null; onPlay: () => void } | null;
};

const COUNTDOWN = 5;

export function EmberPlayer({ player, title, width, height, corner, startAt = 0, onProgress, onEnd, upNext }: Props) {
  const [countdown, setCountdown] = useState<number | null>(null);
  const nextRef = useRef(upNext);
  nextRef.current = upNext;
  const hasNext = !!upNext;
  const [full, setFull] = useState(false);
  const [shown, setShown] = useState(true);
  const [locked, setLocked] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [jump, setJump] = useState<{ side: "back" | "ahead"; n: number } | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTap = useRef<{ t: number; side: "back" | "ahead" } | null>(null);
  const started = useRef(false);

  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });

  // Leaving Ember while it plays shrinks it into the floating window, showing just the video in
  // its own shape, with Play and Pause. The window borrows the video and hands it back after.
  const pip = usePipMode();
  const [ratio, setRatio] = useState<number | null>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(size.width / size.height);
    });
    return () => sub.remove();
  }, [player]);
  useEffect(() => {
    if (!isPlaying || !nativeCalls.pipAvailable) return;
    const [pw, ph] = pipShape(ratio ?? 16 / 9);
    setPipVideo({ player, ratio });
    nativeCalls.autoPip(true, pw, ph);
    return () => nativeCalls.autoPip(false);
  }, [isPlaying, player, ratio]);
  useEffect(() => () => clearPipVideo(player), [player]);
  usePipPlayback(player, isPlaying, nativeCalls.pipAvailable);
  useEffect(() => {
    if (pip) setFull(false);
    else setEpoch((e) => e + 1);
  }, [pip]);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const duration = player.duration || 0;

  useEffect(() => {
    player.timeUpdateEventInterval = 0.5;
  }, [player]);

  // Picks up where you stopped, once the video is ready.
  useEffect(() => {
    if (started.current || status !== "readyToPlay") return;
    started.current = true;
    if (startAt > 0 && startAt < (player.duration || Infinity) - 5) player.currentTime = startAt;
  }, [status, startAt, player]);

  // Where it got to, every few seconds, and at the end.
  const lastSaved = useRef(0);
  useEffect(() => {
    if (!onProgress || !duration) return;
    if (Math.abs(currentTime - lastSaved.current) >= 4) {
      lastSaved.current = currentTime;
      onProgress(currentTime, duration);
    }
  }, [currentTime, duration, onProgress]);
  useEffect(() => {
    const sub = player.addListener("playToEnd", () => {
      onProgress?.(duration, duration);
      onEnd?.();
      if (nextRef.current) setCountdown(COUNTDOWN);
    });
    return () => sub.remove();
  }, [player, duration, onProgress, onEnd]);
  // Up next: counts down, then plays it (in place of this page, as YouTube does).
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      nextRef.current?.onPlay();
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  // The controls hide on their own while it plays.
  const poke = () => {
    clearTimeout(hideTimer.current);
    setShown(true);
    hideTimer.current = setTimeout(() => setShown(false), HIDE_AFTER);
  };
  useEffect(() => {
    if (!isPlaying) {
      clearTimeout(hideTimer.current);
      setShown(true);
    } else poke();
    return () => clearTimeout(hideTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  // Leaving puts the phone back upright.
  useEffect(
    () => () => {
      clearTimeout(tapTimer.current);
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    },
    []
  );
  const setFullScreen = (on: boolean) => {
    setFull(on);
    ScreenOrientation.lockAsync(on ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
      () => {}
    );
  };

  const toggle = () => {
    if (isPlaying) player.pause();
    else {
      if (duration && currentTime >= duration - 0.3) player.currentTime = 0;
      player.play();
    }
    poke();
  };
  const skip = (side: "back" | "ahead") => {
    const by = side === "ahead" ? SKIP : -SKIP;
    player.currentTime = Math.max(0, Math.min(duration || Infinity, player.currentTime + by));
    haptic.select();
    setJump((j) => (j && j.side === side ? { side, n: j.n + 1 } : { side, n: 1 }));
    setTimeout(() => setJump(null), 700);
  };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    setPlayer(player, "playbackRate", next);
    poke();
  };

  // One tap shows or hides the controls; two quick taps on a side skip 10 seconds.
  const onTap = (e: GestureResponderEvent, w: number) => {
    if (locked) return poke();
    const side = e.nativeEvent.locationX < w / 2 ? "back" : "ahead";
    const now = Date.now();
    if (lastTap.current && now - lastTap.current.t < 280 && lastTap.current.side === side) {
      clearTimeout(tapTimer.current);
      lastTap.current = { t: now, side };
      skip(side);
      return;
    }
    lastTap.current = { t: now, side };
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      if (shown && isPlaying) {
        clearTimeout(hideTimer.current);
        setShown(false);
      } else poke();
    }, 260);
  };

  const view = (w: number, h: number, isFull: boolean) => (
    <View style={{ width: w, height: h, backgroundColor: "#000" }}>
      {!pip && <VideoView key={epoch} player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />}
      <Pressable style={StyleSheet.absoluteFill} onPress={(e) => onTap(e, w)} accessibilityLabel={isPlaying ? "Video playing" : "Video paused"} />

      {(status === "loading" || (status === "idle" && !duration)) && (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color="#fff" size="large" />
        </View>
      )}

      {jump && (
        <Animated.View
          entering={FadeIn.duration(100)}
          exiting={FadeOut.duration(200)}
          pointerEvents="none"
          style={[styles.jump, jump.side === "back" ? { left: w * 0.12 } : { right: w * 0.12 }]}
        >
          <Icon name={jump.side === "back" ? "RotateCcw" : "RotateCw"} size={26} color="#fff" />
          <Text style={styles.jumpText} color="#fff">
            {jump.side === "back" ? "-" : "+"}
            {SKIP * jump.n}s
          </Text>
        </Animated.View>
      )}

      {countdown !== null && upNext && (
        <Animated.View entering={FadeIn.duration(200)} style={styles.next}>
          <Text style={styles.small} color="rgba(255,255,255,0.75)">
            Up next in {countdown}
          </Text>
          <View style={styles.nextRow}>
            {upNext.thumb && <Image source={{ uri: upNext.thumb }} style={styles.nextThumb} contentFit="cover" />}
            <Text style={styles.nextTitle} color="#fff" numberOfLines={2}>
              {upNext.title}
            </Text>
          </View>
          <View style={styles.nextRow}>
            <Pressable accessibilityRole="button" onPress={() => setCountdown(null)} style={[styles.nextBtn, styles.nextCancel]}>
              <Text style={styles.small} color="#fff">
                Cancel
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setCountdown(null);
                upNext.onPlay();
              }}
              style={[styles.nextBtn, { backgroundColor: "#fff" }]}
            >
              <Text style={styles.small} color="#111">
                Play now
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      )}

      {countdown !== null && hasNext ? null : locked ? (
        shown && (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={styles.lockedWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Unlock the controls"
              hitSlop={10}
              onPress={() => {
                setLocked(false);
                poke();
              }}
              style={styles.lockBtn}
            >
              <Icon name="LockOpen" size={20} color="#fff" />
              <Text style={styles.small} color="#fff">
                Tap to unlock
              </Text>
            </Pressable>
          </Animated.View>
        )
      ) : (
        shown && (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(220)} style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <View style={styles.shade} pointerEvents="none" />
            <View style={[styles.top, isFull && styles.topFull]} pointerEvents="box-none">
              {!isFull && corner}
              {isFull && (
                <Pressable accessibilityRole="button" accessibilityLabel="Leave full screen" hitSlop={10} onPress={() => setFullScreen(false)} style={styles.iconBtn}>
                  <Icon name="ChevronLeft" size={24} color="#fff" />
                </Pressable>
              )}
              {!!title && isFull && (
                <Text style={styles.title} color="#fff" numberOfLines={1}>
                  {title}
                </Text>
              )}
              <View style={{ flex: 1 }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Lock the controls"
                hitSlop={10}
                onPress={() => {
                  setLocked(true);
                  haptic.select();
                  poke();
                }}
                style={styles.iconBtn}
              >
                <Icon name="Lock" size={19} color="#fff" />
              </Pressable>
            </View>

            <View style={styles.middle} pointerEvents="box-none">
              <Pressable accessibilityRole="button" accessibilityLabel="Back 10 seconds" hitSlop={8} onPress={() => (skip("back"), poke())} style={styles.side}>
                <Icon name="RotateCcw" size={26} color="#fff" />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={isPlaying ? "Pause" : "Play"} onPress={toggle} style={styles.play}>
                <Icon name={isPlaying ? "Pause" : "Play"} size={30} color="#fff" solid />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Forward 10 seconds" hitSlop={8} onPress={() => (skip("ahead"), poke())} style={styles.side}>
                <Icon name="RotateCw" size={26} color="#fff" />
              </Pressable>
            </View>

            <View style={[styles.bottom, isFull && styles.bottomFull]} pointerEvents="box-none">
              <Bar
                at={scrub ?? currentTime}
                duration={duration}
                onScrub={(t) => {
                  setScrub(t);
                  clearTimeout(hideTimer.current);
                }}
                onDone={(t) => {
                  player.currentTime = t;
                  setScrub(null);
                  poke();
                }}
              />
              <View style={styles.row}>
                <Text style={styles.time} color="#fff">
                  {clock(scrub ?? currentTime)} / {clock(duration)}
                </Text>
                <View style={{ flex: 1 }} />
                <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${speed} times`} hitSlop={8} onPress={nextSpeed} style={styles.speed}>
                  <Text style={styles.small} color="#fff">
                    {speed}×
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isFull ? "Leave full screen" : "Full screen"}
                  hitSlop={8}
                  onPress={() => setFullScreen(!isFull)}
                  style={styles.iconBtn}
                >
                  <Icon name={isFull ? "Minimize2" : "Maximize2"} size={19} color="#fff" />
                </Pressable>
              </View>
            </View>
          </Animated.View>
        )
      )}
    </View>
  );

  return (
    <>
      {full ? <View style={{ width, height, backgroundColor: "#000" }} /> : view(width, height, false)}
      {full && <FullScreen onClose={() => setFullScreen(false)}>{(w, h) => view(w, h, true)}</FullScreen>}
    </>
  );
}

/** The player over everything, sideways, with the phone's bars out of the way. */
function FullScreen({ children, onClose }: { children: (w: number, h: number) => ReactNode; onClose: () => void }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="fade" supportedOrientations={["landscape", "portrait"]} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar hidden />
      <View
        style={{ flex: 1, backgroundColor: "#000", paddingLeft: insets.left, paddingRight: insets.right }}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width - insets.left - insets.right, h: e.nativeEvent.layout.height })}
      >
        {size && children(size.w, size.h)}
      </View>
    </Modal>
  );
}

/** The bar along the bottom: how far it's got, and a dot to drag. */
function Bar({ at, duration, onScrub, onDone }: { at: number; duration: number; onScrub: (t: number) => void; onDone: (t: number) => void }) {
  const w = useRef(1);
  const timeAt = (x: number) => (duration ? Math.max(0, Math.min(duration, (x / w.current) * duration)) : 0);
  const pct = duration ? Math.min(1, at / duration) : 0;
  return (
    <View
      style={styles.barHit}
      onLayout={(e) => (w.current = Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => duration > 0}
      onMoveShouldSetResponder={() => duration > 0}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => onScrub(timeAt(e.nativeEvent.locationX))}
      onResponderMove={(e) => onScrub(timeAt(e.nativeEvent.locationX))}
      onResponderRelease={(e) => onDone(timeAt(e.nativeEvent.locationX))}
      accessibilityRole="adjustable"
      accessibilityLabel="Video position"
      accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(at) }}
    >
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%` }]} />
      </View>
      <View style={[styles.knob, { left: `${pct * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  shade: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.32)" },
  top: { position: "absolute", top: 8, left: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 6 },
  topFull: { top: 14, left: 18, right: 18 },
  title: { fontFamily: fonts.sansSemiBold, fontSize: 15, flexShrink: 1 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  middle: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 44 },
  side: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  play: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.35)",
  },
  bottom: { position: "absolute", left: 12, right: 12, bottom: 4 },
  bottomFull: { left: 24, right: 24, bottom: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  time: { fontFamily: fonts.sansMedium, fontSize: 12.5, fontVariant: ["tabular-nums"] },
  small: { fontFamily: fonts.sansSemiBold, fontSize: 12.5 },
  speed: { paddingHorizontal: 9, height: 26, borderRadius: 13, borderWidth: 1, borderColor: "rgba(255,255,255,0.6)", justifyContent: "center", marginRight: 2 },
  barHit: { height: 26, justifyContent: "center" },
  track: { height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.3)", overflow: "hidden" },
  fill: { height: 3, backgroundColor: "#D9774F" },
  knob: { position: "absolute", width: 13, height: 13, borderRadius: 7, marginLeft: -6.5, backgroundColor: "#fff", top: 6.5 },
  jump: { position: "absolute", top: "40%", alignItems: "center", gap: 2 },
  jumpText: { fontFamily: fonts.sansBold, fontSize: 13 },
  next: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 24,
  },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 12, maxWidth: 420 },
  nextThumb: { width: 96, height: 54, borderRadius: 8 },
  nextTitle: { fontFamily: fonts.sansSemiBold, fontSize: 15, flexShrink: 1 },
  nextBtn: { height: 36, paddingHorizontal: 18, borderRadius: 18, justifyContent: "center" },
  nextCancel: { borderWidth: 1, borderColor: "rgba(255,255,255,0.6)" },
  lockedWrap: { position: "absolute", top: 12, alignSelf: "center" },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
});
