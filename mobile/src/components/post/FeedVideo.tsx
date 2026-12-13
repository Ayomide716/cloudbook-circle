import { useEvent } from "expo";
import { setPlayer } from "@/lib/player-safe";
import { router } from "expo-router";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { playable } from "@/lib/offline";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useClosesMini, useMini } from "@/lib/mini-player";
import { setFeedSound, useFeedSound } from "@/lib/feed-sound";
import { useAppActive } from "@/lib/screen-active";
import { Icon } from "@/icons/Icon";

/**
 * Which post's video may play by itself. The feed sets it to the post most in view while the
 * feed is on screen; `undefined` (a profile, Saved) means none play until tapped.
 */
export const VideoFocus = createContext<string | null | undefined>(undefined);

/**
 * A video in a post. In the feed it plays when it's the post in view, muted until you turn sound
 * on for one (then the next ones have sound too), like the big apps. Elsewhere it waits for a tap. It keeps the video's own shape,
 * between square-ish portrait (4:5) and wide (16:9).
 */
export function FeedVideo({
  postId,
  uri,
  alwaysActive = false,
  onDoubleTap,
}: {
  postId: string;
  uri: string;
  alwaysActive?: boolean;
  /** A double tap likes it (with the heart), as on a photo; it keeps playing. */
  onDoubleTap?: () => void;
}) {
  const focus = useContext(VideoFocus);
  const appActive = useAppActive();
  // While the small player is up, feed videos wait for a tap: one video plays at a time.
  const miniUp = useMini() !== null;
  const auto = !miniUp && (alwaysActive || (focus !== undefined && focus === postId));
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  // In the feed, sound on or off carries from one video to the next; on a post's own page it's
  // just this video.
  const inFeed = focus !== undefined && !alwaysActive;
  const feedSound = useFeedSound();
  const [ownMuted, setOwnMuted] = useState(false);
  const muted = inFeed ? !feedSound : ownMuted;
  const [ratio, setRatio] = useState(1);
  // Cached on the phone: watched once, it plays at once next time.
  const local = playable(uri) ?? uri;
  const player = useVideoPlayer({ uri: local, useCaching: local === uri }, (p) => {
    p.loop = true;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  useClosesMini(player);

  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(Math.min(16 / 9, Math.max(4 / 5, size.width / size.height)));
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    setPlayer(player, "muted", muted);
  }, [player, muted]);

  // Plays while it's the one in view (or you started it), unless you paused it.
  const playing =
    appActive && (auto || started) && !paused && (focus === undefined || alwaysActive || focus === postId) && (!miniUp || started);
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  // Scrolled away: forget the pause, so it plays again when it comes back.
  useEffect(() => {
    if (focus !== undefined && focus !== postId && !alwaysActive) setPaused(false);
  }, [focus, postId, alwaysActive]);

  // A tap opens the video full screen (as on Facebook), carrying on from where it is. A double
  // tap likes it instead, so a single tap waits a moment to be sure.
  const lastTap = useRef(0);
  const tap = () => {
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < 280) {
      lastTap.current = 0;
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    const open = () => {
      player.pause();
      router.push({ pathname: "/video/[id]", params: { id: postId, t: String(Math.floor(player.currentTime || 0)) } });
    };
    if (!onDoubleTap) return open();
    setTimeout(() => lastTap.current === now && open(), 290);
  };
  const toggleSound = () => {
    if (!auto && !started) setStarted(true);
    if (inFeed) setFeedSound(muted);
    else setOwnMuted((m) => !m);
    setPaused(false);
  };

  return (
    <View style={[styles.box, { aspectRatio: ratio }]}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        // Fills the box (4:5 at the tallest, as on Instagram), so a tall video has no side bars.
        // Tapping opens it whole.
        contentFit="cover"
        nativeControls={false}
        surfaceType="textureView"
        pointerEvents="none"
      />
      <Pressable style={StyleSheet.absoluteFill} onPress={tap} accessibilityRole="button" accessibilityLabel="Open video full screen" />
      {!playing && status !== "loading" && (
        <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} pointerEvents="none" style={styles.play}>
          <Icon name="Play" size={30} color="rgba(255,255,255,0.95)" solid />
        </Animated.View>
      )}
      {playing && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={muted ? "Turn sound on" : "Mute"}
          hitSlop={10}
          onPress={toggleSound}
          style={styles.sound}
        >
          <Icon name={muted ? "VolumeX" : "Volume2"} size={15} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 10, width: "100%", borderRadius: 14, overflow: "hidden", backgroundColor: "#000" },
  play: {
    position: "absolute",
    alignSelf: "center",
    top: "50%",
    marginTop: -32,
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  sound: {
    position: "absolute",
    right: 10,
    bottom: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
});
