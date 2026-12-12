import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useId, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Icon } from "@/icons/Icon";
import { nowPlaying, stoppedPlaying } from "@/lib/now-playing";

/**
 * A video sent in a chat: its first frame with a play button. A tap opens it full screen (as on
 * WhatsApp) when the chat gives an onOpen; otherwise it plays in place.
 */
export function ChatVideo({ uri, onOpen }: { uri: string; onOpen?: () => void }) {
  const player = useVideoPlayer({ uri, useCaching: true }, (p) => {
    p.loop = false;
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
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
      {!isPlaying && (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(140)} pointerEvents="none" style={styles.play}>
          <Icon name="Play" size={24} color="#fff" solid />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
