import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { StyleSheet, View } from "react-native";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { Icon } from "@/icons/Icon";

/** Seconds from a voice message's text, "🎤 Voice message (0:12)", for before it has loaded. */
const fromLabel = (content: string) => {
  const m = content.match(/\((\d+):(\d{2})\)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** A voice message: play or pause, a line that fills as it plays, and the time. */
export function VoicePlayer({ uri, content, fg }: { uri: string; content: string; fg: string }) {
  const player = useAudioPlayer(uri.split("#")[0], { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const total = status.duration || fromLabel(content);
  const at = status.currentTime || 0;
  const playing = status.playing;
  const toggle = () => {
    haptic.tick();
    if (playing) player.pause();
    else {
      if (status.didJustFinish || (total && at >= total - 0.2)) player.seekTo(0);
      player.play();
    }
  };
  return (
    <View style={styles.row}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause" : "Play voice message"}
        scaleTo={0.88}
        onPress={toggle}
        hitSlop={8}
        style={[styles.btn, { borderColor: fg }]}
      >
        <Icon name={playing ? "Pause" : "Play"} size={15} color={fg} solid />
      </PressableScale>
      <View style={[styles.track, { backgroundColor: fg + "40" }]}>
        <View style={[styles.fill, { backgroundColor: fg, width: `${total ? Math.min(100, (at / total) * 100) : 0}%` }]} />
      </View>
      <Text variant="second" color={fg} style={{ fontVariant: ["tabular-nums"], minWidth: 34 }}>
        {clock(playing || at > 0 ? at : total)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2, minWidth: 190 },
  btn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  track: { flex: 1, height: 3, borderRadius: 2, overflow: "hidden" },
  fill: { height: 3 },
});
