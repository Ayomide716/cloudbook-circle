import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { AudioRouteSheet } from "@/components/call/AudioRouteSheet";
import { Video } from "@/components/call/Video";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { nativeCalls } from "../../modules/ember-calls";
import { usePipMode } from "@/lib/pip";
import { useCalls, type ActiveCall } from "@/lib/calls/CallProvider";
import { formatDuration } from "@/lib/calls/ice";
import { useActiveSession } from "@/lib/calls/ActiveCall";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { fonts, launch, spring } from "@/theme/tokens";

const INK = "#F4EFE6";
const SOFT = "hsla(40, 20%, 92%, 0.66)";
const HANG_UP = "hsl(4, 66%, 50%)";

/** The call screen: calm and dark, the person's name in the serif, controls in one glass row. */
export default function CallRoute() {
  const { active, endCall } = useCalls();
  const me = useUserId();
  useSystemBars({ icons: "light" });

  // The call ended (here or on the other side): leave the screen.
  useEffect(() => {
    if (!active && router.canGoBack()) router.back();
    else if (!active) router.replace("/");
  }, [active]);

  // Back keeps the call on and goes to your chats (a bar at the top brings you back), as on
  // WhatsApp; only the red button ends it.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (router.canGoBack()) router.back();
      else router.replace("/");
      return true;
    });
    return () => sub.remove();
  }, []);

  if (!active || !me) return <View style={{ flex: 1, backgroundColor: launch.dark }} />;
  return <CallScreen key={active.key} call={active} me={me} onEnd={endCall} />;
}

function CallScreen({ call }: { call: ActiveCall; me: string; onEnd: ReturnType<typeof useCalls>["endCall"] }) {
  // The call runs above the screens (ActiveCallHost), so going back keeps it on.
  const session = useActiveSession();
  if (!session) return <View style={{ flex: 1, backgroundColor: launch.dark }} />;
  return <CallView call={call} s={session.s} />;
}

function CallView({ call, s }: { call: ActiveCall; s: NonNullable<ReturnType<typeof useActiveSession>>["s"] }) {
  const { peerRinging } = useCalls();
  const insets = useSafeAreaInsets();
  const [controls, setControls] = useState(true);
  // Leaving Ember during a video call shrinks it into a small floating window, like WhatsApp.
  const pip = usePipMode();
  useEffect(() => {
    // A voice call gets the window too, on the APK that has its buttons (Mute, Hang up).
    if (!s.video && !nativeCalls.pipAvailable) return;
    nativeCalls.autoPip(true, s.video ? 9 : 1, s.video ? 16 : 1);
    nativeCalls.pipActions([s.mic ? "mute" : "unmute", "hangup"]);
    const sub = nativeCalls.onPipAction((a) => {
      if (a === "mute" || a === "unmute") s.toggleMic();
    });
    return () => {
      sub.remove();
      nativeCalls.autoPip(false);
      nativeCalls.pipActions([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.video, s.mic]);
  const [routesOpen, setRoutesOpen] = useState(false);
  // A voice call can turn into a video call, so what shows follows the call, not how it started.
  const remoteVideo = s.video && !!s.remote && (s.remoteMedia.video || s.remoteMedia.screen);
  const localVideo = !!s.local && s.hasCamera && s.camera;
  const statusText = s.onHold
    ? "On hold"
    : s.status === "connected"
      ? formatDuration(s.seconds)
      : s.status === "reconnecting"
        ? "Reconnecting…"
        : s.status === "ringing"
          ? // Calling until their phone says it's ringing, as on WhatsApp.
            peerRinging
            ? "Ringing…"
            : "Calling…"
          : "Connecting…";

  // Controls fade away during a video call and come back with a tap.
  useEffect(() => {
    if (!remoteVideo || !controls) return;
    const t = setTimeout(() => setControls(false), 4000);
    return () => clearTimeout(t);
  }, [remoteVideo, controls]);

  // In the floating window: just the other person (or their photo), nothing to press.
  if (pip) {
    return (
      <View style={styles.root}>
        {remoteVideo ? (
          <Video stream={s.remote!} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={styles.center}>
            <Avatar uri={call.peer.avatar} name={call.peer.name} size={64} />
          </View>
        )}
      </View>
    );
  }

  return (
    <Pressable style={styles.root} onPress={() => remoteVideo && setControls((c) => !c)} accessible={false}>
      {remoteVideo ? (
        <Animated.View entering={FadeIn.duration(300)} style={StyleSheet.absoluteFill}>
          <Video stream={s.remote!} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : (
        <View style={styles.center}>
          <Breathing active={s.status !== "connected"}>
            <Avatar uri={call.peer.avatar} name={call.peer.name} size={120} />
          </Breathing>
          {!s.remoteMedia.audio && s.status === "connected" && (
            <Text variant="second" color={SOFT} style={{ marginTop: 18 }}>
              {call.peer.name.split(" ")[0]} is muted
            </Text>
          )}
        </View>
      )}

      {(controls || !remoteVideo) && (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(180)}
          style={StyleSheet.absoluteFill}
          pointerEvents="box-none"
        >
          {remoteVideo && (
            <LinearGradient colors={["rgba(0,0,0,0.5)", "transparent"]} style={[styles.shade, { height: insets.top + 120 }]} />
          )}
          <View style={[styles.head, { paddingTop: insets.top + 28 }]} pointerEvents="none">
            <Text style={styles.name} numberOfLines={1}>
              {call.peer.name}
            </Text>
            <Text variant="second" color={SOFT} style={{ fontVariant: ["tabular-nums"] }}>
              {call.isVoiceOnly && s.status !== "connected" ? `Voice call · ${statusText}` : statusText}
            </Text>
          </View>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Minimize the call"
            hitSlop={12}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            style={[styles.minimize, { top: insets.top + 12 }]}
          >
            <Icon name="ChevronDown" size={26} color={INK} />
          </PressableScale>
          {remoteVideo && (
            <LinearGradient colors={["transparent", "rgba(0,0,0,0.55)"]} style={[styles.shadeBottom, { height: insets.bottom + 180 }]} />
          )}
          <View style={[styles.controls, { bottom: insets.bottom + 28 }]}>
            <View style={styles.glass}>
              <Control
                icon={s.audio.route === "BLUETOOTH" ? "Radio" : s.speaker ? "Volume2" : "VolumeX"}
                label={s.audio.extra ? "Choose where the sound plays" : s.speaker ? "Speaker on" : "Speaker off"}
                on={s.speaker || s.audio.route === "BLUETOOTH" || s.audio.route === "WIRED_HEADSET"}
                onPress={s.audio.extra ? () => setRoutesOpen(true) : s.toggleSpeaker}
              />
              <Control
                icon={s.hasCamera && s.camera ? "Video" : "VideoOff"}
                label={!s.hasCamera ? "Switch to video" : s.camera ? "Turn camera off" : "Turn camera on"}
                on={s.hasCamera && s.camera}
                onPress={s.toggleCamera}
              />
              {s.hasCamera && s.camera && !s.sharing && <Control icon="SwitchCamera" label="Switch camera" onPress={s.flip} />}
              {s.video && (s.canShare || s.sharing) && (
                <Control
                  icon={s.sharing ? "MonitorOff" : "Monitor"}
                  label={s.sharing ? "Stop sharing your screen" : "Share your screen"}
                  on={!s.sharing}
                  onPress={s.toggleScreen}
                />
              )}
              <Control icon={s.mic ? "Mic" : "MicOff"} label={s.mic ? "Mute" : "Unmute"} on={s.mic} onPress={s.toggleMic} />
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="End call"
              scaleTo={0.9}
              onPress={() => {
                s.end("hangup");
              }}
              style={styles.hangUp}
            >
              <Icon name="PhoneOff" size={26} color="#fff" />
            </PressableScale>
          </View>
        </Animated.View>
      )}

      {s.sharing && (
        <View style={[styles.sharing, { top: insets.top + 96 }]} pointerEvents="none">
          <Icon name="Monitor" size={15} color={INK} />
          <Text variant="second" color={INK}>
            You're sharing your screen
          </Text>
        </View>
      )}

      {localVideo && !s.sharing && <SelfView stream={s.local!} mirror={s.front} />}
      <AudioRouteSheet
        open={routesOpen}
        routes={s.audio.routes}
        route={s.audio.route}
        onPick={(r) => s.audio.choose(r)}
        onClose={() => setRoutesOpen(false)}
      />
    </Pressable>
  );
}

function Control({ icon, label, onPress, on = true }: { icon: IconName; label: string; onPress: () => void; on?: boolean }) {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={0.9}
      onPress={() => {
        onPress();
      }}
      style={[styles.ctrl, !on && { backgroundColor: INK }]}
    >
      <Icon name={icon} size={23} color={on ? INK : launch.dark} />
    </PressableScale>
  );
}

function Breathing({ active, children }: { active: boolean; children: React.ReactNode }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = active ? withRepeat(withTiming(1, { duration: 2200, easing: Easing.out(Easing.quad) }), -1, false) : withTiming(0);
  }, [active, p]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.35 * (1 - p.value), transform: [{ scale: 1 + p.value * 0.5 }] }));
  return (
    <View style={styles.breath}>
      <Animated.View style={[styles.ring, ring]} />
      {children}
    </View>
  );
}

const SELF_W = 104;
const SELF_H = 152;
const EDGE = 16;

/** You, small, in a corner. Drag it to another corner and it springs there. */
function SelfView({
  stream,
  mirror,
}: {
  stream: NonNullable<NonNullable<ReturnType<typeof useActiveSession>>["s"]["local"]>;
  mirror: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const left = EDGE;
  const right = width - SELF_W - EDGE;
  const top = insets.top + 96;
  const bottom = height - SELF_H - insets.bottom - 140;
  const x = useSharedValue(right);
  const y = useSharedValue(top);
  const start = useSharedValue({ x: 0, y: 0 });
  const pan = usePanGesture({
    onActivate: () => {
      start.value = { x: x.value, y: y.value };
    },
    onUpdate: (e) => {
      x.value = start.value.x + e.translationX;
      y.value = start.value.y + e.translationY;
    },
    onDeactivate: (e) => {
      const toX = x.value + e.velocityX * 0.15 > width / 2 - SELF_W / 2 ? right : left;
      const toY = y.value + e.velocityY * 0.15 > height / 2 - SELF_H / 2 ? bottom : top;
      x.value = withSpring(toX, { ...spring.soft, velocity: e.velocityX });
      y.value = withSpring(toY, { ...spring.soft, velocity: e.velocityY });
    },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View entering={FadeIn.duration(250)} style={[styles.self, style]}>
        <Video stream={stream} mirror={mirror} zOrder={1} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  minimize: {
    position: "absolute",
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  root: { flex: 1, backgroundColor: launch.dark },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 60 },
  head: { position: "absolute", left: 24, right: 24, alignItems: "center", gap: 4 },
  name: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, letterSpacing: -0.3, color: INK },
  shade: { position: "absolute", top: 0, left: 0, right: 0 },
  shadeBottom: { position: "absolute", bottom: 0, left: 0, right: 0 },
  controls: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 22 },
  glass: { flexDirection: "row", gap: 10, padding: 8, borderRadius: 999, backgroundColor: "hsla(40, 20%, 92%, 0.1)" },
  ctrl: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "hsla(40, 20%, 92%, 0.12)",
  },
  sharing: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    backgroundColor: "hsla(40, 20%, 92%, 0.14)",
  },
  hangUp: { width: 68, height: 68, borderRadius: 34, alignItems: "center", justifyContent: "center", backgroundColor: HANG_UP },
  breath: { alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", width: 120, height: 120, borderRadius: 60, backgroundColor: launch.dot.dark },
  self: {
    position: "absolute",
    top: 0,
    left: 0,
    width: SELF_W,
    height: SELF_H,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#000",
  },
});
