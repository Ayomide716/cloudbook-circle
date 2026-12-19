/**
 * The call itself lives here, above every screen, so leaving the call screen doesn't end it:
 * you can go back to your chats while you talk, as on WhatsApp, and a bar at the top brings
 * you back. Android's ongoing-call notification (Hang up, tap to return) starts once connected.
 */
import { router, usePathname } from "expo-router";
import { createContext, memo, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AppState, StyleSheet, View } from "react-native";
import Animated, { SlideInUp } from "react-native-reanimated";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "@/components/PressableScale";
import { Avatar } from "@/components/Avatar";
import { Video } from "@/components/call/Video";
import { usePipMode, usePipVideo } from "@/lib/pip";
import { VideoView } from "expo-video";
import { Text } from "@/components/Text";
import { useMyProfile, useUserId } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";
import { nativeCalls } from "../../../modules/ember-calls";
import { useCalls, type ActiveCall } from "./CallProvider";
import { useGroupCall, type GroupCallInfo } from "./group";
import { startRingback, stopRingback } from "./ring";
import { useCallSession } from "./session";

type Session = ReturnType<typeof useCallSession>;
const SessionContext = createContext<{ call: ActiveCall; s: Session } | null>(null);

/** The running call and its controls, for the call screen and the bar. */
export const useActiveSession = () => useContext(SessionContext);

type GroupSession = ReturnType<typeof useGroupCall> & { waitingChime: boolean };
const GroupContext = createContext<{ call: GroupCallInfo; s: GroupSession } | null>(null);

/** The group call you're in, kept going while you look at other screens. */
export const useGroupSession = () => useContext(GroupContext);

/**
 * The app's screens always sit in the same place under this, whether a call is on or not.
 * (Before, starting or ending a call swapped the element around every screen, so React rebuilt
 * the whole app: the launch animation played again and you saw the splash before the call.)
 * The call runs in a small piece beside the screens and hands its state up.
 */
export function ActiveCallHost({ children }: { children: ReactNode }) {
  const { active, endCall, group, leaveGroupCall } = useCalls();
  const me = useUserId();
  const profile = useMyProfile().data;
  const [session, setSession] = useState<{ call: ActiveCall; s: Session } | null>(null);
  const report = useCallback((v: { call: ActiveCall; s: Session } | null) => setSession(v), []);
  const live = active && me ? session : null;
  const [groupSession, setGroupSession] = useState<{ call: GroupCallInfo; s: GroupSession } | null>(null);
  const reportGroup = useCallback((v: { call: GroupCallInfo; s: GroupSession } | null) => setGroupSession(v), []);
  // No call on: make sure Android's ongoing-call service isn't left running (for example after
  // Ember restarted for an update in the middle of one). Checked now and each time Ember comes back.
  const onCall = !!active || !!group;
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
      <GroupContext.Provider value={group && me && groupSession?.call.id === group.id ? groupSession : null}>
        {active && me && <CallRunner key={active.key} call={active} me={me} onEnd={endCall} report={report} />}
        {group && me && (
          <GroupRunner
            key={group.id}
            call={group}
            me={{ id: me, name: profile?.full_name || "You", avatar: profile?.avatar_url ?? null }}
            onEnd={leaveGroupCall}
            report={reportGroup}
          />
        )}
        {children}
      </GroupContext.Provider>
    </SessionContext.Provider>
  );
}

/**
 * A group call runs here, above the screens, so you can step out to your chats and come back
 * (a bar at the top, and Android's ongoing-call notice with Hang up), as with a one-to-one call.
 */
const GroupRunner = memo(function GroupRunner({
  call,
  me,
  onEnd,
  report,
}: {
  call: GroupCallInfo;
  me: { id: string; name: string; avatar: string | null };
  onEnd: ReturnType<typeof useCalls>["leaveGroupCall"];
  report: (v: { call: GroupCallInfo; s: GroupSession } | null) => void;
}) {
  const s = useGroupCall(call, me, onEnd);
  // Whoever started the call hears Ember's soft ringback until the first person joins, for up to
  // a minute (then it stops, and the call stays open for anyone who comes later).
  const [waited, setWaited] = useState(false);
  const someone = s.peers.length > 0;
  const [joinedOnce, setJoinedOnce] = useState(false);
  useEffect(() => {
    if (someone) setJoinedOnce(true);
  }, [someone]);
  const waitingChime = !!call.started && s.joined && !someone && !joinedOnce && !waited;
  useEffect(() => {
    if (!waitingChime) return;
    startRingback();
    const t = setTimeout(() => setWaited(true), 60_000);
    return () => {
      clearTimeout(t);
      stopRingback();
    };
  }, [waitingChime]);
  useEffect(() => {
    report({ call, s: { ...s, waitingChime } });
  });
  useEffect(() => () => report(null), [report]);
  useEffect(() => {
    if (!s.joined) return;
    nativeCalls.startOngoing(call.name, !call.isVoiceOnly);
  }, [s.joined, call.name, call.isVoiceOnly]);
  useEffect(() => () => nativeCalls.stopOngoing(), []);
  return null;
});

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
  const { callAnswered } = useCalls();
  useEffect(() => {
    if (!connected) return;
    nativeCalls.startOngoing(call.peer.name, s.video);
    if (!call.isIncoming) callAnswered(call.key);
  }, [connected, call.peer.name, s.video, call.isIncoming, call.key, callAnswered]);
  useEffect(() => () => nativeCalls.stopOngoing(), []);
  return null;
});

const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

/** What the call bar shows, or null when there's no call to return to (or you're on its screen). */
function useCallBar(): { text: string; label: string; video: boolean; go: () => void } | null {
  const session = useActiveSession();
  const groupCall = useGroupSession();
  const path = usePathname();
  if (!session && groupCall && path !== "/group-call") {
    const { call, s } = groupCall;
    const label = s.peers.length ? `${clock(s.seconds)} · ${s.peers.length + 1} in the call` : s.joined ? "Waiting for others" : "Joining…";
    return {
      text: `${call.name} · ${label} · Tap to return`,
      label: `Return to the group call in ${call.name}`,
      video: !call.isVoiceOnly,
      go: () => router.push("/group-call"),
    };
  }
  if (!session || path === "/call") return null;
  const { call, s } = session;
  const label = s.status === "connected" ? clock(s.seconds) : s.status === "ringing" ? "Calling…" : "Connecting…";
  return {
    text: `${call.peer.name} · ${label} · Tap to return`,
    label: `Return to your call with ${call.peer.name}`,
    video: !call.isVoiceOnly,
    go: () => router.push("/call"),
  };
}

/**
 * "Tap to return to the call", a slim bar at the very top while a call is on. It pushes the app
 * down rather than covering it, so search, alerts and back stay where you can tap them.
 */
export function CallBarLayout({ children }: { children: ReactNode }) {
  const bar = useCallBar();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.flex}>
      {bar && (
        <Animated.View entering={SlideInUp.duration(200)} style={[styles.wrap, { paddingTop: insets.top }]}>
          <PressableScale scaleTo={0.98} accessibilityRole="button" accessibilityLabel={bar.label} onPress={bar.go} style={styles.bar}>
            <Icon name={bar.video ? "Video" : "Phone"} size={14} color="#fff" solid />
            <Text color="#fff" style={styles.text} numberOfLines={1}>
              {bar.text}
            </Text>
          </PressableScale>
        </Animated.View>
      )}
      <SafeAreaInsetsContext.Provider value={bar ? { ...insets, top: 0 } : insets}>
        <View style={styles.flex}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/**
 * The floating window (picture-in-picture) when you leave Ember: during a call, from any screen,
 * it shows the other person with Mute and Hang up, like WhatsApp; otherwise a video from Ember's
 * player shows alone in it with Play and Pause. The call screen and Reels draw their own.
 */
export function FloatingWindowLayer() {
  const pip = usePipMode();
  const video = usePipVideo();
  const session = useActiveSession();
  const path = usePathname();
  const callHere = !!session && path !== "/call";
  const isVideo = !!session?.s.video;
  const mic = session?.s.mic;
  const toggleMic = session?.s.toggleMic;
  useEffect(() => {
    if (!callHere || !nativeCalls.pipAvailable) return;
    nativeCalls.autoPip(true, isVideo ? 9 : 1, isVideo ? 16 : 1);
    nativeCalls.pipActions([mic ? "mute" : "unmute", "hangup"]);
    const sub = nativeCalls.onPipAction((a) => {
      if (a === "mute" || a === "unmute") toggleMic?.();
    });
    return () => {
      sub.remove();
      nativeCalls.autoPip(false);
      nativeCalls.pipActions([]);
    };
  }, [callHere, isVideo, mic, toggleMic]);
  if (!pip) return null;
  if (session && callHere) {
    const { call, s } = session;
    const remoteVideo = s.video && !!s.remote && (s.remoteMedia.video || s.remoteMedia.screen);
    return (
      <View style={[StyleSheet.absoluteFill, styles.window]}>
        {remoteVideo ? (
          <Video stream={s.remote!} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={styles.windowCenter}>
            <Avatar uri={call.peer.avatar} name={call.peer.name} size={56} />
            <Text color="#fff" style={styles.text} numberOfLines={1}>
              {s.status === "connected" ? clock(s.seconds) : "Calling…"}
            </Text>
          </View>
        )}
      </View>
    );
  }
  if (video && !session) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.window]}>
        <VideoView player={video.player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  window: { backgroundColor: "#000", zIndex: 100, elevation: 100 },
  windowCenter: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  wrap: { backgroundColor: "#22A06B" },
  bar: { height: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  text: { fontFamily: fonts.sansSemiBold, fontSize: 13, flexShrink: 1 },
});
