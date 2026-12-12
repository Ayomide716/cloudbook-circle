import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";

const CANCEL_AT = -90;
const BARS = 44;

export const voiceLabel = (seconds: number) => `🎤 Voice message (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")})`;

type Callbacks = {
  onSend: (uri: string, seconds: number, once: boolean) => void;
  onHint: () => void;
  /** The microphone was refused. */
  onDenied?: () => void;
  /** Recording couldn't start. */
  onFailed?: () => void;
};

export type VoiceRecorder = ReturnType<typeof useVoiceRecorder>;

/**
 * A voice message being recorded, as on WhatsApp: hold the mic and it starts, with the panel
 * (timer, live wave, view once, delete, pause and send) over the composer. Let go and the panel
 * stays, so you can listen back to the length, pause, or send. Slide left while holding to drop it.
 */
export function useVoiceRecorder(cb: Callbacks) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const state = useAudioRecorderState(recorder, 100);
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [once, setOnce] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const started = useRef(false);
  const holdingRef = useRef(false);
  const busy = useRef(false);
  const cbRef = useRef(cb);
  cbRef.current = cb;

  // The live wave: one bar per tenth of a second, from the microphone's level.
  useEffect(() => {
    if (!active || paused || !state.isRecording) return;
    const db = state.metering ?? -60;
    const level = Math.max(0.08, Math.min(1, (db + 55) / 50));
    setLevels((l) => [...l.slice(-(BARS - 1)), level]);
  }, [state.durationMillis, state.metering, state.isRecording, active, paused]);

  const reset = async () => {
    try {
      if (recorder.isRecording || started.current) await recorder.stop();
    } catch {
      // Nothing was recording.
    }
    started.current = false;
  };

  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // The first time, ask for the microphone and stop there: the hold that asked has ended
      // by the time you answer, so you hold again to record.
      const current = await getRecordingPermissionsAsync();
      if (!current.granted) {
        const asked = await requestRecordingPermissionsAsync();
        if (!asked.granted) cbRef.current.onDenied?.();
        else cbRef.current.onHint();
        return;
      }
      await reset();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!holdingRef.current) {
        // Let go before it was ready: nothing to keep.
        await recorder.stop().catch(() => {});
        return;
      }
      recorder.record();
      started.current = true;
      haptic.hold();
      setLevels([]);
      setOnce(false);
      setPaused(false);
      setActive(true);
    } catch {
      await reset();
      setActive(false);
      cbRef.current.onFailed?.();
    } finally {
      busy.current = false;
    }
  };

  const close = async () => {
    started.current = false;
    try {
      await recorder.stop();
    } catch {
      // Already stopped.
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    setActive(false);
    setPaused(false);
  };

  const discard = async () => {
    holdingRef.current = false;
    setHolding(false);
    if (!started.current) return;
    await close();
  };

  const send = async () => {
    if (!started.current) return;
    const seconds = Math.round((state.durationMillis ?? 0) / 1000);
    const sendOnce = once;
    await close();
    if (seconds < 1 || !recorder.uri) return cbRef.current.onHint();
    cbRef.current.onSend(recorder.uri, Math.max(1, seconds), sendOnce);
  };

  const togglePause = () => {
    if (!started.current) return;
    if (paused) {
      recorder.record();
      setPaused(false);
    } else {
      recorder.pause();
      setPaused(true);
    }
  };

  const press = () => {
    holdingRef.current = true;
    setHolding(true);
    start();
  };
  const release = (cancel: boolean) => {
    holdingRef.current = false;
    setHolding(false);
    if (cancel) discard();
  };

  return {
    active,
    paused,
    holding,
    once,
    setOnce,
    levels,
    seconds: Math.floor((state.durationMillis ?? 0) / 1000),
    press,
    release,
    discard,
    send,
    togglePause,
    hint: () => cbRef.current.onHint(),
  };
}

/** The mic: hold it to start recording. A quick tap shows how. Slide left while holding to drop it. */
export function VoiceButton({ rec }: { rec: VoiceRecorder }) {
  const { colors } = useTheme();
  const x = useSharedValue(0);
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = rec.holding ? withRepeat(withTiming(1, { duration: 900 }), -1, true) : 0;
  }, [rec.holding, pulse]);

  const pan = usePanGesture({
    activateAfterLongPress: 220,
    onActivate: () => {
      x.value = 0;
      scheduleOnRN(rec.press);
    },
    onUpdate: (e) => {
      x.value = Math.min(0, e.translationX);
    },
    onDeactivate: () => {
      const cancel = x.value < CANCEL_AT;
      x.value = withSpring(0, spring.snappy);
      scheduleOnRN(rec.release, cancel);
    },
  });
  const tap = useTapGesture({ onActivate: () => scheduleOnRN(rec.hint) });
  // Holding wins over the tap; a quick tap only shows how.
  const gesture = useExclusiveGestures(pan, tap);

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale: rec.holding ? 1.25 : 1 }] }), [rec.holding]);
  const halo = useAnimatedStyle(() => ({ opacity: 0.25 + 0.25 * pulse.value, transform: [{ scale: 1.4 + 0.25 * pulse.value }] }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={knob} accessibilityRole="button" accessibilityLabel="Hold to record a voice message">
        {rec.holding && <Animated.View style={[styles.halo, { backgroundColor: colors.destructive }, halo]} />}
        <View style={[styles.btn, { backgroundColor: rec.holding ? colors.destructive : colors.foreground }]}>
          <Icon name="Mic" size={19} color={colors.background} />
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

/** The recording panel, as in WhatsApp: time, live wave, the view-once "1", then delete, pause and send. */
export function VoicePanel({ rec, bottom }: { rec: VoiceRecorder; bottom: number }) {
  const { colors } = useTheme();
  const time = `${Math.floor(rec.seconds / 60)}:${String(rec.seconds % 60).padStart(2, "0")}`;
  const bars = [...Array(Math.max(0, BARS - rec.levels.length)).fill(0), ...rec.levels];
  return (
    <View style={[styles.panel, { backgroundColor: colors.background, borderColor: colors.border, paddingBottom: bottom }]}>
      <View style={styles.top}>
        <View style={styles.timeRow}>
          {!rec.paused && <View style={[styles.dot, { backgroundColor: colors.destructive }]} />}
          <Text variant="body" style={styles.time}>
            {time}
          </Text>
        </View>
        <View style={styles.wave}>
          {bars.map((v, i) => (
            <View
              key={i}
              style={[styles.bar, { height: v ? 4 + v * 22 : 3, backgroundColor: v ? colors.foreground : colors.mutedForeground, opacity: v ? 0.85 : 0.35 }]}
            />
          ))}
        </View>
        <PressableScale
          scaleTo={0.9}
          accessibilityRole="switch"
          accessibilityState={{ checked: rec.once }}
          accessibilityLabel="View once"
          onPress={() => rec.setOnce(!rec.once)}
          style={[
            styles.once,
            { borderColor: rec.once ? colors.primary : colors.foreground, backgroundColor: rec.once ? colors.primary : "transparent" },
            !rec.once && { borderStyle: "dashed" },
          ]}
        >
          <Text style={styles.onceNum} color={rec.once ? colors.primaryForeground : colors.foreground}>
            1
          </Text>
        </PressableScale>
      </View>
      {rec.holding ? (
        <Text variant="second" tone="muted" style={{ textAlign: "center", paddingVertical: 14 }}>
          Let go to review · ‹ slide left to cancel
        </Text>
      ) : (
        <View style={styles.actions}>
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="button"
            accessibilityLabel="Delete recording"
            onPress={rec.discard}
            style={[styles.round, { backgroundColor: colors.secondary }]}
          >
            <Icon name="Trash2" size={21} color={colors.destructive} />
          </PressableScale>
          <PressableScale
            scaleTo={0.97}
            accessibilityRole="button"
            accessibilityLabel={rec.paused ? "Resume recording" : "Pause recording"}
            onPress={rec.togglePause}
            style={[styles.pause, { backgroundColor: colors.secondary }]}
          >
            <Icon name={rec.paused ? "Mic" : "Pause"} size={20} color={colors.foreground} solid={!rec.paused} />
            <Text variant="body" style={{ fontFamily: "Figtree-SemiBold" }}>
              {rec.paused ? "Resume" : "Pause"}
            </Text>
          </PressableScale>
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="button"
            accessibilityLabel={rec.once ? "Send view once voice message" : "Send voice message"}
            onPress={rec.send}
            style={[styles.round, { backgroundColor: colors.primary }]}
          >
            <Icon name="Send" size={21} color={colors.primaryForeground} />
          </PressableScale>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 42, height: 42, borderRadius: 21 },
  panel: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingTop: 12, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 58 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontVariant: ["tabular-nums"], fontSize: 20 },
  wave: { flex: 1, height: 28, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bar: { width: 2.5, borderRadius: 2 },
  once: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceNum: { fontSize: 13, fontFamily: "Figtree-Bold", lineHeight: 15 },
  actions: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 14, paddingBottom: 6 },
  round: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  pause: { flex: 1, height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
