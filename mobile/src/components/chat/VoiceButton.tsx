import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioRecorder,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeOut,
  SlideInDown,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import * as Sentry from "@sentry/react-native";
import { haptic } from "@/lib/haptics";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";

const CANCEL_AT = -110;
/** How far up to slide to lock the recording, in px. */
const LOCK_AT = -80;
const BARS = 44;
/** How often the microphone's level is read for the wave, in ms. */
const SAMPLE = 80;
/** One bar and its gap, in px. */
const STEP = 5;

export const voiceLabel = (seconds: number) => `🎤 Voice message (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")})`;

type Callbacks = {
  onSend: (uri: string, seconds: number, once: boolean) => void;
  onHint: () => void;
  /** The microphone was just allowed (the press that asked has ended). */
  onAllowed?: () => void;
  /** The microphone was refused. */
  onDenied?: () => void;
  /** Recording couldn't start. */
  onFailed?: () => void;
};

export type VoiceRecorder = ReturnType<typeof useVoiceRecorder>;

/**
 * A voice message, as on WhatsApp. Tap the mic: recording starts with the full panel (timer,
 * live wave, view once, delete, pause and send). Hold the mic: recording happens right in the
 * message bar; let go and it's sent, slide left to drop it, or slide up to the lock to keep
 * recording hands-free in the full panel.
 */
export function useVoiceRecorder(cb: Callbacks) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  // Only these few change the chat screen. The time and the wave are read by the panel alone
  // (VoicePanel), so the chat isn't drawn again ten times a second while you record.
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [once, setOnce] = useState(false);
  const started = useRef(false);
  const holdingRef = useRef(false);
  const busy = useRef(false);
  const cbRef = useRef(cb);
  cbRef.current = cb;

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
        else (cbRef.current.onAllowed ?? cbRef.current.onHint)();
        return;
      }
      await reset();
      // Keeps recording with the screen off or Ember in the background (a "Recording" notification shows).
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true });
      await recorder.prepareToRecordAsync();
      if (!holdingRef.current) {
        // Let go before it was ready: nothing to keep.
        await recorder.stop().catch(() => {});
        return;
      }
      await recordWhenReady();
      started.current = true;
      haptic.hold();
      setOnce(false);
      setPaused(false);
      setActive(true);
    } catch (e) {
      await reset();
      setActive(false);
      Sentry.captureException(e, { tags: { where: "voice-record-start" } });
      cbRef.current.onFailed?.();
    } finally {
      busy.current = false;
    }
  };

  /**
   * Android's recording service (which keeps recording with the screen off) is connected a moment
   * after the recorder is prepared. Starting before it's there failed with "Couldn't start
   * recording", mostly on a quick tap. So it waits for it, and if it never comes, records without
   * it (recording then stops if you leave Ember, but it starts).
   */
  const recordWhenReady = async () => {
    for (let i = 0; i < 12; i++) {
      try {
        recorder.record();
        return;
      } catch (e) {
        if (i === 11) {
          await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: false });
          await recorder.prepareToRecordAsync();
          recorder.record();
          return;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
    }
  };

  const close = async () => {
    started.current = false;
    try {
      await recorder.stop();
    } catch {
      // Already stopped.
    }
    await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => {});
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
    let ms = 0;
    try {
      ms = recorder.getStatus().durationMillis ?? 0;
    } catch {
      ms = (recorder.currentTime ?? 0) * 1000;
    }
    const seconds = Math.round(ms / 1000);
    const sendOnce = once;
    await close();
    if (seconds < 1 || !recorder.uri) return cbRef.current.onHint();
    cbRef.current.onSend(recorder.uri, Math.max(1, seconds), sendOnce);
  };

  /** Leaving the chat mid-recording: stop and hand back the recording, to keep as a draft. */
  const stash = async (): Promise<{ uri: string; seconds: number; once: boolean } | null> => {
    holdingRef.current = false;
    setHolding(false);
    if (!started.current) return null;
    let ms = 0;
    try {
      ms = recorder.getStatus().durationMillis ?? 0;
    } catch {
      ms = (recorder.currentTime ?? 0) * 1000;
    }
    const keepOnce = once;
    await close();
    const seconds = Math.round(ms / 1000);
    if (seconds < 1 || !recorder.uri) return null;
    return { uri: recorder.uri, seconds, once: keepOnce };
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

  // Hold: record in the message bar. Tap: record with the full panel.
  const press = () => {
    holdingRef.current = true;
    setHolding(true);
    start();
  };
  const tap = () => {
    holdingRef.current = true;
    setHolding(false);
    start().then(() => {
      holdingRef.current = false;
    });
  };
  /** Slid up to the lock: keep recording, now in the full panel. */
  const lock = () => {
    haptic.tick();
    holdingRef.current = false;
    setHolding(false);
  };
  /** Let go while holding: send it, or drop it when slid left. */
  const release = (cancel: boolean) => {
    const wasReady = started.current;
    holdingRef.current = false;
    // Hide straight away: a hold that's let go sends (or drops) at once, with no review panel.
    setActive(false);
    setHolding(false);
    if (cancel) return discard();
    if (wasReady) send();
  };

  return {
    active,
    paused,
    holding,
    once,
    setOnce,
    recorder,
    press,
    tap,
    lock,
    release,
    discard,
    send,
    stash,
    togglePause,
    hint: () => cbRef.current.onHint(),
  };
}

/**
 * The mic. Tap: record with the full panel. Hold: record in the bar, let go to send, slide left
 * to drop it, slide up to the lock to keep going hands-free. All on the UI thread.
 */
export function VoiceButton({ rec }: { rec: VoiceRecorder }) {
  const { colors } = useTheme();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const locked = useSharedValue(0);
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = rec.holding ? withRepeat(withTiming(1, { duration: 900 }), -1, true) : 0;
  }, [rec.holding, pulse]);

  const pan = usePanGesture({
    activateAfterLongPress: 220,
    onActivate: () => {
      x.value = 0;
      y.value = 0;
      locked.value = 0;
      scheduleOnRN(rec.press);
    },
    onUpdate: (e) => {
      if (locked.value) return;
      // One way at a time: sideways to cancel, or up to lock.
      if (Math.abs(e.translationX) > Math.abs(e.translationY)) {
        x.value = Math.min(0, e.translationX);
        y.value = withSpring(0, spring.snappy);
      } else {
        y.value = Math.max(LOCK_AT - 10, Math.min(0, e.translationY));
        x.value = withSpring(0, spring.snappy);
      }
      if (y.value <= LOCK_AT) {
        locked.value = 1;
        x.value = withSpring(0, spring.snappy);
        y.value = withSpring(0, spring.snappy);
        scheduleOnRN(rec.lock);
      }
    },
    onDeactivate: () => {
      if (locked.value) return;
      const cancel = x.value < CANCEL_AT;
      x.value = withSpring(0, spring.snappy);
      y.value = withSpring(0, spring.snappy);
      scheduleOnRN(rec.release, cancel);
    },
  });
  const tap = useTapGesture({ onActivate: () => scheduleOnRN(rec.tap) });
  // Holding wins over the tap.
  const gesture = useExclusiveGestures(pan, tap);

  const knob = useAnimatedStyle(
    () => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: rec.holding ? 1.35 : 1 }] }),
    [rec.holding]
  );
  const halo = useAnimatedStyle(() => ({ opacity: 0.25 + 0.25 * pulse.value, transform: [{ scale: 1.4 + 0.25 * pulse.value }] }));
  const lockStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(0.6, Math.abs(x.value) / 120),
    transform: [{ translateY: Math.max(-30, y.value * 0.4) }],
  }));
  const chevron = useAnimatedStyle(() => ({ opacity: 0.4 + 0.6 * pulse.value, transform: [{ translateY: -3 * pulse.value }] }));

  return (
    <View>
      {rec.holding && (
        <Animated.View
          style={[styles.lock, { backgroundColor: colors.background, borderColor: colors.border }, lockStyle]}
          pointerEvents="none"
        >
          <Icon name="Lock" size={18} color={colors.foreground} />
          <Animated.View style={chevron}>
            <Icon name="ChevronUp" size={16} color={colors.mutedForeground} />
          </Animated.View>
        </Animated.View>
      )}
      <GestureDetector gesture={gesture}>
        <Animated.View
          style={knob}
          accessibilityRole="button"
          accessibilityLabel="Record a voice message"
          accessibilityHint="Tap to record, or hold and let go to send"
        >
          {rec.holding && <Animated.View style={[styles.halo, { backgroundColor: colors.destructive }, halo]} />}
          <View style={[styles.btn, { backgroundColor: rec.holding ? colors.destructive : colors.foreground }]}>
            <Icon name="Mic" size={19} color={colors.background} />
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** While holding the mic: in the message bar, a red dot, the time and "‹ Slide to cancel". */
export function VoiceHoldStrip({ rec }: { rec: VoiceRecorder }) {
  const { colors } = useTheme();
  const wave = useLiveWave(rec.recorder, rec.active);
  const time = `${Math.floor(wave.seconds / 60)}:${String(wave.seconds % 60).padStart(2, "0")}`;
  const dot = useSharedValue(1);
  const nudge = useSharedValue(0);
  useEffect(() => {
    dot.value = withRepeat(withTiming(0.25, { duration: 600 }), -1, true);
    nudge.value = withRepeat(withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [dot, nudge]);
  const dotStyle = useAnimatedStyle(() => ({ opacity: dot.value }));
  const hint = useAnimatedStyle(() => ({ transform: [{ translateX: -6 * nudge.value }] }));
  return (
    <View style={styles.strip}>
      <Animated.View style={[styles.dot, { backgroundColor: colors.destructive }, dotStyle]} />
      <Text variant="body" style={styles.stripTime}>
        {time}
      </Text>
      <Animated.View style={[styles.slideHint, hint]}>
        <Icon name="ChevronLeft" size={16} color={colors.mutedForeground} />
        <Text variant="second" tone="muted">
          Slide to cancel
        </Text>
      </Animated.View>
    </View>
  );
}

/**
 * Reads the recorder about twelve times a second and feeds the wave on the UI thread: each new
 * level is pushed into a fixed row of bars that slides left smoothly between readings. Only the
 * time (once a second) re-renders anything.
 */
function useLiveWave(recorder: AudioRecorder, running: boolean) {
  const levels = useSharedValue<number[]>(Array(BARS).fill(0));
  const shift = useSharedValue(0);
  const [seconds, setSeconds] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      let st: { durationMillis?: number; metering?: number; isRecording?: boolean } = {};
      try {
        st = recorder.getStatus();
      } catch {
        return;
      }
      const secs = Math.floor((st.durationMillis ?? 0) / 1000);
      if (secs !== last.current) {
        last.current = secs;
        setSeconds(secs);
      }
      if (!st.isRecording) return;
      const db = st.metering ?? -60;
      const level = Math.max(0.08, Math.min(1, (db + 55) / 50));
      const next = levels.value.slice(1);
      next.push(level);
      levels.value = next;
      // Start one bar to the right and glide into place over the next reading.
      shift.value = STEP;
      shift.value = withTiming(0, { duration: SAMPLE, easing: Easing.linear });
    }, SAMPLE);
    return () => clearInterval(id);
  }, [recorder, running, levels, shift]);
  return { levels, shift, seconds };
}

function Bar({ i, levels, on, off }: { i: number; levels: SharedValue<number[]>; on: string; off: string }) {
  const style = useAnimatedStyle(() => {
    const v = levels.value[i] ?? 0;
    return { height: v ? 4 + v * 22 : 3, backgroundColor: v ? on : off, opacity: v ? 0.85 : 0.35 };
  });
  return <Animated.View style={[styles.bar, style]} />;
}

/** The recording panel, as in WhatsApp: time, live wave, the view-once "1", then delete, pause and send. */
export function VoicePanel({ rec, bottom }: { rec: VoiceRecorder; bottom: number }) {
  const { colors } = useTheme();
  const wave = useLiveWave(rec.recorder, rec.active && !rec.paused);
  const time = `${Math.floor(wave.seconds / 60)}:${String(wave.seconds % 60).padStart(2, "0")}`;
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: wave.shift.value }] }));
  const dot = useSharedValue(1);
  useEffect(() => {
    dot.value = rec.paused ? 1 : withRepeat(withTiming(0.25, { duration: 600 }), -1, true);
  }, [rec.paused, dot]);
  const dotStyle = useAnimatedStyle(() => ({ opacity: dot.value }));
  return (
    <Animated.View
      entering={SlideInDown.duration(220).easing(Easing.out(Easing.cubic))}
      exiting={FadeOut.duration(140)}
      style={[styles.panel, { backgroundColor: colors.background, borderColor: colors.border, paddingBottom: bottom }]}
    >
      <View style={styles.top}>
        <View style={styles.timeRow}>
          <Animated.View style={[styles.dot, { backgroundColor: rec.paused ? colors.mutedForeground : colors.destructive }, dotStyle]} />
          <Text variant="body" style={styles.time}>
            {time}
          </Text>
        </View>
        <View style={styles.waveClip}>
          <Animated.View style={[styles.wave, slide]}>
            {Array.from({ length: BARS }, (_, i) => (
              <Bar key={i} i={i} levels={wave.levels} on={colors.foreground} off={colors.mutedForeground} />
            ))}
          </Animated.View>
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
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  lock: {
    position: "absolute",
    bottom: 58,
    alignSelf: "center",
    width: 38,
    paddingVertical: 8,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    gap: 2,
    elevation: 3,
  },
  strip: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, height: 44, paddingLeft: 10 },
  stripTime: { fontVariant: ["tabular-nums"], minWidth: 44 },
  slideHint: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 42, height: 42, borderRadius: 21 },
  panel: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingTop: 12,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 58 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontVariant: ["tabular-nums"], fontSize: 20 },
  waveClip: { flex: 1, height: 28, overflow: "hidden", justifyContent: "center", alignItems: "flex-end" },
  wave: { flexDirection: "row", alignItems: "center", gap: STEP - 2.5 },
  bar: { width: 2.5, borderRadius: 2 },
  once: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceNum: { fontSize: 13, fontFamily: "Figtree-Bold", lineHeight: 15 },
  actions: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 14, paddingBottom: 6 },
  round: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  pause: { flex: 1, height: 52, borderRadius: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
