/**
 * The call itself lives here, above every screen, so leaving the call screen doesn't end it:
 * you can go back to your chats while you talk, as on WhatsApp, and a bar at the top brings
 * you back. Android's ongoing-call notification (Hang up, tap to return) starts once connected.
 */
import { router, usePathname } from "expo-router";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, { SlideInUp, SlideOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useUserId } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";
import { nativeCalls } from "../../../modules/ember-calls";
import { useCalls, type ActiveCall } from "./CallProvider";
import { useCallSession } from "./session";

type Session = ReturnType<typeof useCallSession>;
const SessionContext = createContext<{ call: ActiveCall; s: Session } | null>(null);

/** The running call and its controls, for the call screen and the bar. */
export const useActiveSession = () => useContext(SessionContext);

export function ActiveCallHost({ children }: { children: ReactNode }) {
  const { active, endCall } = useCalls();
  const me = useUserId();
  if (!active || !me) return <SessionContext.Provider value={null}>{children}</SessionContext.Provider>;
  return (
    <Host key={active.key} call={active} me={me} onEnd={endCall}>
      {children}
    </Host>
  );
}

function Host({ call, me, onEnd, children }: { call: ActiveCall; me: string; onEnd: ReturnType<typeof useCalls>["endCall"]; children: ReactNode }) {
  const s = useCallSession(call, me, onEnd);
  const connected = s.status === "connected";
  useEffect(() => {
    if (!connected) return;
    nativeCalls.startOngoing(call.peer.name, !call.isVoiceOnly);
  }, [connected, call.peer.name, call.isVoiceOnly]);
  useEffect(() => () => nativeCalls.stopOngoing(), []);
  return <SessionContext.Provider value={{ call, s }}>{children}</SessionContext.Provider>;
}

const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

/** "Tap to return to the call", at the top of every other screen while a call is on. */
export function ReturnToCallBar() {
  const session = useActiveSession();
  const path = usePathname();
  const insets = useSafeAreaInsets();
  if (!session || path === "/call") return null;
  const { call, s } = session;
  const label = s.status === "connected" ? clock(s.seconds) : s.status === "ringing" ? "Calling…" : "Connecting…";
  return (
    <Animated.View entering={SlideInUp.duration(220)} exiting={SlideOutUp.duration(180)} style={[styles.wrap, { paddingTop: insets.top }]}>
      <PressableScale
        scaleTo={0.98}
        accessibilityRole="button"
        accessibilityLabel={`Return to your call with ${call.peer.name}`}
        onPress={() => router.push("/call")}
        style={styles.bar}
      >
        <Icon name={call.isVoiceOnly ? "Phone" : "Video"} size={16} color="#fff" solid />
        <Text color="#fff" style={styles.text} numberOfLines={1}>
          {call.peer.name} · {label} · Tap to return
        </Text>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 50, elevation: 50, backgroundColor: "#22A06B" },
  bar: { height: 34, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  text: { fontFamily: fonts.sansSemiBold, fontSize: 14, flexShrink: 1 },
});

