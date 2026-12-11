import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";

const CANCEL_AT = -90;

export const voiceLabel = (seconds: number) => `🎤 Voice message (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")})`;

/**
 * Hold to record a voice message, let go to send it, slide left to throw it away.
 * A short tap shows how. Medium impact when it starts, a warning buzz when cancelled.
 */
export function VoiceButton({
  onSend,
  onHint,
  onRecording,
  onDenied,
  onFailed,
}: {
  onSend: (uri: string, seconds: number) => void;
  onHint: () => void;
  onRecording?: (on: boolean) => void;
  /** The microphone was refused. */
  onDenied?: () => void;
  /** Recording couldn't start. */
  onFailed?: () => void;
}) {
  const { colors } = useTheme();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 200);
  const [recording, setRecording] = useState(false);
  const started = useRef(false);
  const x = useSharedValue(0);
  const pulse = useSharedValue(0);

  // Whether the finger is still down: the hold can end while we wait for the microphone.
  const holding = useRef(false);
  const busy = useRef(false);

  /** Stops and releases a recording session left open (a hold that ended mid-start). */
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
        if (!asked.granted) onDenied?.();
        else onHint();
        return;
      }
      await reset();
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!holding.current) {
        // Let go before it was ready: nothing to keep.
        await recorder.stop().catch(() => {});
        return;
      }
      recorder.record();
      started.current = true;
      haptic.medium();
      setRecording(true);
      onRecording?.(true);
      pulse.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
    } catch {
      await reset();
      setRecording(false);
      onRecording?.(false);
      haptic.warning();
      onFailed?.();
    } finally {
      busy.current = false;
    }
  };

  const begin = () => {
    holding.current = true;
    start();
  };

  const finish = async (cancel: boolean) => {
    holding.current = false;
    if (!started.current) return;
    started.current = false;
    const seconds = Math.round((recorder.currentTime || 0) as number);
    try {
      await recorder.stop();
    } catch {
      // Already stopped.
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    setRecording(false);
    onRecording?.(false);
    pulse.value = 0;
    if (cancel || seconds < 1 || !recorder.uri) {
      if (cancel) haptic.warning();
      else onHint();
      return;
    }
    haptic.light();
    onSend(recorder.uri, Math.max(1, seconds));
  };

  const pan = usePanGesture({
    activateAfterLongPress: 220,
    onActivate: () => {
      x.value = 0;
      scheduleOnRN(begin);
    },
    onUpdate: (e) => {
      x.value = Math.min(0, e.translationX);
    },
    onDeactivate: () => {
      const cancel = x.value < CANCEL_AT;
      x.value = withSpring(0, spring.snappy);
      scheduleOnRN(finish, cancel);
    },
  });
  const tap = useTapGesture({ onActivate: () => scheduleOnRN(onHint) });
  // Holding wins over the tap; a quick tap only shows how.
  const gesture = useExclusiveGestures(pan, tap);

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale: recording ? 1.25 : 1 }] }), [recording]);
  const halo = useAnimatedStyle(() => ({ opacity: 0.25 + 0.25 * pulse.value, transform: [{ scale: 1.4 + 0.25 * pulse.value }] }));
  const secs = Math.floor((state.durationMillis ?? 0) / 1000);

  return (
    <View>
      {recording && (
        <Animated.View
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(150)}
          style={[styles.strip, { backgroundColor: colors.background }]}
          pointerEvents="none"
        >
          <View style={[styles.dot, { backgroundColor: colors.destructive }]} />
          <Text variant="body" style={{ fontVariant: ["tabular-nums"] }}>
            {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}
          </Text>
          <Text variant="second" tone="muted" style={{ marginLeft: "auto", marginRight: 64 }}>
            ‹ Slide to cancel
          </Text>
        </Animated.View>
      )}
      <GestureDetector gesture={gesture}>
        <Animated.View style={knob} accessibilityRole="button" accessibilityLabel="Hold to record a voice message">
          {recording && <Animated.View style={[styles.halo, { backgroundColor: colors.destructive }, halo]} />}
          <View style={[styles.btn, { backgroundColor: recording ? colors.destructive : colors.foreground }]}>
            <Icon name="Mic" size={19} color={colors.background} />
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 42, height: 42, borderRadius: 21 },
  strip: {
    position: "absolute",
    right: 0,
    bottom: 0,
    height: 42,
    width: 1000,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 14,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
