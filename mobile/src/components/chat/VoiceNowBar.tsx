import { router, usePathname } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated, { SlideInUp, SlideOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useActiveSession } from "@/lib/calls/ActiveCall";
import { pauseVoice, playVoice, stopVoice, useVoiceNow } from "@/lib/voice-playback";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * At the top of every other screen while a voice note plays (or is paused), as on WhatsApp:
 * whose it is and how far along, play or pause, close. Tap it to go back to that chat.
 */
export function VoiceNowBar() {
  const now = useVoiceNow();
  const path = usePathname();
  const call = useActiveSession();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  // In its own chat the bubble shows it; a call has its own bar.
  if (!now || call || path === `/chat/${now.chat}` || path === "/call" || path === "/group-call") return null;
  const left = Math.max(0, (now.duration || 0) - now.at);
  return (
    <Animated.View
      entering={SlideInUp.duration(220)}
      exiting={SlideOutUp.duration(180)}
      style={[styles.wrap, { paddingTop: insets.top, backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={styles.bar}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={now.playing ? "Pause voice note" : "Play voice note"}
          hitSlop={8}
          scaleTo={0.88}
          onPress={() => (now.playing ? pauseVoice() : playVoice(now))}
          style={[styles.btn, { backgroundColor: colors.primary }]}
        >
          <Icon name={now.playing ? "Pause" : "Play"} size={14} color={colors.primaryForeground} solid />
        </PressableScale>
        <PressableScale
          scaleTo={0.98}
          accessibilityRole="button"
          accessibilityLabel={`Voice note from ${now.who}. Open the chat`}
          onPress={() => router.push({ pathname: "/chat/[id]", params: { id: now.chat } })}
          style={{ flex: 1 }}
        >
          <Text style={styles.who} numberOfLines={1}>
            {now.who === "You" ? "Your voice note" : `${now.who}'s voice note`}
          </Text>
          <Text variant="second" tone="muted" style={styles.time}>
            {now.finished ? "Played" : now.duration ? `${clock(left)} left` : "Playing"}
          </Text>
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Close voice note"
          hitSlop={10}
          onPress={stopVoice}
          style={styles.close}
        >
          <Icon name="X" size={16} color={colors.mutedForeground} />
        </PressableScale>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 49, elevation: 49, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { height: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  btn: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  who: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
  time: { fontVariant: ["tabular-nums"], fontSize: 12 },
  close: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
});
