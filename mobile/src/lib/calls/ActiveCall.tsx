/**
 * The call itself lives here, above every screen, so leaving the call screen doesn't end it:
 * you can go back to your chats while you talk, as on WhatsApp, and a bar at the top brings
 * you back. Android's ongoing-call notification (Hang up, tap to return) starts once connected.
 */
import { router, usePathname } from "expo-router";
import { createContext, memo, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AppState, StyleSheet } from "react-native";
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

/**
 * The app's screens always sit in the same place under this, whether a call is on or not.
 * (Before, starting or ending a call swapped the element around every screen, so React rebuilt
 * the whole app: the launch animation played again and you saw the splash before the call.)
 * The call runs in a small piece beside the screens and hands its state up.
 */
export function ActiveCallHost({ children }: { children: ReactNode }) {
  const { active, endCall } = useCalls();
  const me = useUserId();
  const [session, setSession] = useState<{ call: ActiveCall; s: Session } | null>(null);
  const report = useCallback((v: { call: ActiveCall; s: Session } | null) => setSession(v), []);
  const live = active && me ? session : null;
  // No call on: make sure Android's ongoing-call service isn't left running (for example after
  // Ember restarted for an update in the middle of one). Checked now and each time Ember comes back.
  const onCall = !!active;
  useEffect(() => {
    if (onCall) return;
    nativeCalls.stopOngoing();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") nativeCalls.stopOngoing();
    });
    return () => sub.remove();
  }, [onCall]);
  return (
    <SessionContext.Provider value={live && live.call.key === active?.key ? live : null}>
      {active && me && <CallRunner key={active.key} call={active} me={me} onEnd={endCall} report={report} />}
      {children}
    </SessionContext.Provider>
  );
}

const CallRunner = memo(function CallRunner({
  call,
  me,
  onEnd,
  report,
}: {
  call: ActiveCall;
  me: string;
  onEnd: ReturnType<typeof useCalls>["endCall"];
  report: (v: { call: ActiveCall; s: Session } | null) => void;
}) {
  const s = useCallSession(call, me, onEnd);
  useEffect(() => {
    report({ call, s });
  });
  useEffect(() => () => report(null), [report]);
  const connected = s.status === "connected";
  useEffect(() => {
    if (!connected) return;
    nativeCalls.startOngoing(call.peer.name, !call.isVoiceOnly);
  }, [connected, call.peer.name, call.isVoiceOnly]);
  useEffect(() => () => nativeCalls.stopOngoing(), []);
  return null;
});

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
