import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { fallbackPeaks } from "@shared/waveform";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { nowPlaying, stoppedPlaying } from "@/lib/now-playing";
import { pauseVoice, playVoice, seekVoice, setVoiceRate, useVoiceFor } from "@/lib/voice-playback";
import { fonts } from "@/theme/tokens";

const BARS = 34;
const SPEEDS = [1, 1.5, 2] as const;

/** Seconds from a voice message's text, "🎤 Voice message (0:12)", for before it has loaded. */
const fromLabel = (content: string) => {
  const m = content.match(/\((\d+):(\d{2})\)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

type Owner = { who: string; chat: string };

/**
 * A voice message, as on the web: play, the recording's waveform filling as it plays (drag or
 * tap it to jump), the time, and a 1× / 1.5× / 2× speed button. In a chat (with owner) it plays
 * through Ember's one voice note player, so it keeps going when you leave the chat.
 */
export function VoicePlayer(props: { uri: string; content: string; fg: string; owner?: Owner }) {
  return props.owner ? <SharedVoice {...props} owner={props.owner} /> : <LocalVoice {...props} />;
}

/** Plays through the app-wide player (lib/voice-playback): one at a time, carries on across screens. */
function SharedVoice({ uri, content, fg, owner }: { uri: string; content: string; fg: string; owner: Owner }) {
  const now = useVoiceFor(uri);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const total = now?.duration || fromLabel(content);
  const playing = !!now?.playing;
  const toggle = () => {
    if (playing) pauseVoice();
    else playVoice({ uri, who: owner.who, chat: owner.chat, rate: now?.rate ?? speed, duration: total });
  };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf((now?.rate ?? speed) as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
    setSpeed(next);
    setVoiceRate(uri, next);
  };
  if (now?.failed)
    return (
      <PressableScale accessibilityRole="button" onPress={toggle} style={styles.row}>
        <View style={[styles.btn, { borderColor: fg }]}>
          <Icon name="RotateCcw" size={15} color={fg} />
        </View>
        <Text variant="second" color={fg} style={{ flex: 1 }}>
          Couldn't play this voice note. Tap to try again.
        </Text>
      </PressableScale>
    );
  return (
    <VoiceRow
      src={uri.split("#")[0]}
      loading={!!now?.loading}
      fg={fg}
      playing={playing}
      at={now?.at ?? 0}
      total={total}
      speed={(now?.rate as (typeof SPEEDS)[number]) ?? speed}
      onToggle={toggle}
      onSpeed={nextSpeed}
      onSeek={(t) => (now ? seekVoice(uri, t) : undefined)}
    />
  );
}

/** Its own player, for a draft or a view-once voice note: it stops when you leave. */
function LocalVoice({ uri, content, fg }: { uri: string; content: string; fg: string }) {
  const src = uri.split("#")[0];
  const player = useAudioPlayer(src, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const total = status.duration || fromLabel(content);
  const at = status.currentTime || 0;
  const playing = status.playing;

  // Starting this voice note stops any other one that's playing.
  const id = useId();
  useEffect(() => {
    if (!playing) stoppedPlaying(id);
  }, [playing, id]);
  useEffect(() => () => stoppedPlaying(id), [id]);
  const toggle = () => {
    if (playing) player.pause();
    else {
      if (status.didJustFinish || (total && at >= total - 0.2)) player.seekTo(0);
      player.setPlaybackRate(speed);
      nowPlaying(id, () => player.pause());
      player.play();
    }
  };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    player.setPlaybackRate(next);
  };
  return (
    <VoiceRow
      src={src}
      fg={fg}
      playing={playing}
      at={at}
      total={total}
      speed={speed}
      onToggle={toggle}
      onSpeed={nextSpeed}
      onSeek={(t) => player.seekTo(t)}
    />
  );
}

function VoiceRow({
  src,
  loading = false,
  fg,
  playing,
  at: playedAt,
  total,
  speed,
  onToggle,
  onSpeed,
  onSeek,
}: {
  src: string;
  loading?: boolean;
  fg: string;
  playing: boolean;
  at: number;
  total: number;
  speed: number;
  onToggle: () => void;
  onSpeed: () => void;
  onSeek: (t: number) => void;
}) {
  const [scrub, setScrub] = useState<number | null>(null);
  const [w, setW] = useState(0);
  const width = useRef(0);
  // The same bars the web draws for this recording before it has read the sound.
  const peaks = useMemo(() => fallbackPeaks(src, BARS), [src]);
  const at = scrub ?? playedAt;
  const share = total ? Math.min(1, at / total) : 0;
  const timeAt = (x: number) => (width.current && total ? Math.max(0, Math.min(total, (x / width.current) * total)) : 0);
  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onBegin: (e) => setScrub(timeAt(e.x)),
    onUpdate: (e) => setScrub(timeAt(e.x)),
    onDeactivate: (e) => {
      const t = timeAt(e.x);
      setScrub(null);
      onSeek(t);
    },
  });

  const bars = peaks.map((p, i) => <View key={i} style={[styles.bar, { height: Math.max(3, p * 26), backgroundColor: fg }]} />);

  return (
    <View style={styles.row}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={playing ? "Pause" : "Play voice message"}
        scaleTo={0.88}
        onPress={onToggle}
        hitSlop={8}
        style={[styles.btn, { borderColor: fg }]}
      >
        {loading ? <ActivityIndicator size="small" color={fg} /> : <Icon name={playing ? "Pause" : "Play"} size={15} color={fg} solid />}
      </PressableScale>
      <View style={{ flex: 1, gap: 2 }}>
        <GestureDetector gesture={pan}>
          <View
            style={styles.wave}
            onLayout={(e: LayoutChangeEvent) => {
              width.current = e.nativeEvent.layout.width;
              setW(e.nativeEvent.layout.width);
            }}
            accessibilityRole="adjustable"
            accessibilityLabel="Position in the voice message"
          >
            <View style={[styles.bars, { opacity: 0.35 }]}>{bars}</View>
            {/* The same bars at full strength, up to how far it has played. */}
            <View style={[styles.played, { width: w * share }]} pointerEvents="none">
              <View style={[styles.bars, { width: w }]}>{bars}</View>
            </View>
            <View pointerEvents="none" style={[styles.knob, { left: w * share - 5, backgroundColor: fg }]} />
          </View>
        </GestureDetector>
        <Text variant="second" color={fg} style={styles.time}>
          {clock(playing || at > 0 ? at : total)}
        </Text>
      </View>
      {(playing || speed !== 1) && (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${speed} times`}
          onPress={onSpeed}
          scaleTo={0.9}
          hitSlop={6}
          style={[styles.speed, { borderColor: fg }]}
        >
          <Text style={styles.speedText} color={fg}>
            {speed}×
          </Text>
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 2, minWidth: 220 },
  btn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  wave: { height: 28, justifyContent: "center" },
  bars: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 28 },
  bar: { width: 2.5, borderRadius: 2 },
  played: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  knob: { position: "absolute", width: 10, height: 10, borderRadius: 5 },
  time: { fontVariant: ["tabular-nums"], fontSize: 11.5 },
  speed: {
    height: 26,
    minWidth: 38,
    paddingHorizontal: 8,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  speedText: { fontFamily: fonts.sansSemiBold, fontSize: 12.5 },
});
