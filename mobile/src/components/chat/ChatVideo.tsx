import { useEvent } from "expo";
import { localVideoFor } from "@/lib/local-videos";
import { useClosesMini } from "@/lib/mini-player";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useEffect, useId, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/Text";
import { useUploadStage } from "@/lib/upload-progress";
import { loadPhoto, useHoldVideo } from "@/lib/data-saver";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Icon } from "@/icons/Icon";
import { nowPlaying, stoppedPlaying } from "@/lib/now-playing";

/**
 * A video sent in a chat: its first frame with a play button. A tap opens it full screen (as on
 * WhatsApp) when the chat gives an onOpen; otherwise it plays in place.
 */
export function ChatVideo({
  uri,
  onOpen,
  onHold,
  progressKey,
  mine = false,
}: {
  uri: string;
  onOpen?: () => void;
  onHold?: () => void;
  progressKey?: string | null;
  mine?: boolean;
}) {
  const stage = useUploadStage(progressKey);
  // Data saver: on mobile data a video from someone else waits for a tap before it downloads.
  const waiting = useHoldVideo(uri, mine);
  // Your own video plays from the copy on your phone, at once; others' are kept once watched.
  const local = localVideoFor(uri) ?? (uri.startsWith("file:") ? uri : null);
  // The player starts just after the chat has opened, so opening a chat with videos stays quick.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 400);
    return () => clearTimeout(t);
  }, []);
  const player = useVideoPlayer(waiting || !ready ? null : local ?? { uri, useCaching: true }, (p) => {
    p.loop = false;
    // A chat can hold many videos, each loading ahead: a small buffer each keeps memory low.
    try {
      p.bufferOptions = { maxBufferBytes: 4 * 1024 * 1024, preferredForwardBufferDuration: 4, minBufferForPlayback: 1 };
    } catch {
      // Keeps the usual buffer.
    }
  });
  useClosesMini(player);
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const length = status === "readyToPlay" && player.duration ? Math.round(player.duration) : 0;
  const [ratio, setRatio] = useState(3 / 4);
  // One thing plays at a time in a chat: a video stops a voice note, and the other way round.
  const id = useId();
  useEffect(() => {
    if (!isPlaying) stoppedPlaying(id);
  }, [isPlaying, id]);
  useEffect(() => () => stoppedPlaying(id), [id]);
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(Math.min(16 / 9, Math.max(9 / 16, size.width / size.height)));
    });
    const end = player.addListener("playToEnd", () => {
      player.currentTime = 0;
    });
    return () => {
      sub.remove();
      end.remove();
    };
  }, [player]);
  const width = ratio >= 1 ? 250 : 210;
  if (waiting) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Download video"
        onPress={() => loadPhoto(uri)}
        onLongPress={onHold}
        delayLongPress={320}
        style={[styles.box, styles.waiting, { width, height: width / ratio }]}
      >
        <View style={styles.waitBadge}>
          <Icon name="Download" size={22} color="#fff" />
        </View>
        <Text style={styles.badgeText} color="#fff">
          Video · tap to download
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.box, { width, height: width / ratio }]}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        surfaceType="textureView"
        pointerEvents="none"
      />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pause video" : "Play video"}
        // Holding a video opens the message's menu, as holding any message does.
        onLongPress={onHold}
        delayLongPress={320}
        onPress={() => {
          if (onOpen) {
            player.pause();
            return onOpen();
          }
          if (player.playing) player.pause();
          else {
            nowPlaying(id, () => player.pause());
            player.play();
          }
        }}
      />
      {stage ? (
        <View pointerEvents="none" style={styles.uploading}>
          <ActivityIndicator color="#fff" />
          <Text style={styles.badgeText} color="#fff">
            {stage.phase === "preparing" ? "Preparing…" : `${Math.round(stage.pct * 100)}%`}
          </Text>
        </View>
      ) : (
        !isPlaying && (
          <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(140)} pointerEvents="none" style={styles.play}>
            <Icon name="Play" size={24} color="#fff" solid />
          </Animated.View>
        )
      )}
      {length > 0 && !isPlaying && (
        <View pointerEvents="none" style={styles.length}>
          <Icon name="Video" size={13} color="#fff" />
          <Text style={styles.badgeText} color="#fff">
            {Math.floor(length / 60)}:{String(length % 60).padStart(2, "0")}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: { backgroundColor: "#2A2724", alignItems: "center", justifyContent: "center", gap: 8 },
  waitBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  uploading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.35)" },
  length: {
    position: "absolute",
    left: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  badgeText: { fontSize: 12, fontFamily: "Figtree-SemiBold" },
  box: { borderRadius: 16, overflow: "hidden", backgroundColor: "#000" },
  play: {
    position: "absolute",
    top: "50%",
    left: "50%",
    marginTop: -24,
    marginLeft: -24,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
});
