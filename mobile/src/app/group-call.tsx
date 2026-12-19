import { router } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { Video } from "@/components/call/Video";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useCalls } from "@/lib/calls/CallProvider";
import { AudioRouteSheet } from "@/components/call/AudioRouteSheet";
import { useGroupSession } from "@/lib/calls/ActiveCall";
import type { GroupCallInfo } from "@/lib/calls/group";
import { formatDuration } from "@/lib/calls/ice";
import { useMyProfile, useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { fonts, launch } from "@/theme/tokens";

const INK = "#F4EFE6";
const SOFT = "hsla(40, 20%, 92%, 0.66)";
const TILE = "hsla(40, 20%, 92%, 0.07)";
const HANG_UP = "hsl(4, 66%, 50%)";

export default function GroupCallRoute() {
  const { group } = useCalls();
  const session = useGroupSession();
  const me = useUserId();
  const profile = useMyProfile().data;
  useSystemBars({ icons: "light" });

  useEffect(() => {
    if (!group && router.canGoBack()) router.back();
    else if (!group) router.replace("/");
  }, [group]);

  // Back keeps the call on and goes to your chats (a bar at the top brings you back), as in a
  // one-to-one call; only the red button leaves it.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (router.canGoBack()) router.back();
      else router.replace("/");
      return true;
    });
    return () => sub.remove();
  }, []);

  if (!group || !me || !session) return <View style={{ flex: 1, backgroundColor: launch.dark }} />;
  return <GroupCallScreen call={session.call} s={session.s} myAvatar={profile?.avatar_url ?? null} />;
}

/** Everyone in a grid: two across, video where it's on, a photo where it's off; a ring round whoever is talking. */
function GroupCallScreen({
  call,
  s,
  myAvatar,
}: {
  call: GroupCallInfo;
  s: NonNullable<ReturnType<typeof useGroupSession>>["s"];
  myAvatar: string | null;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [routesOpen, setRoutesOpen] = useState(false);
  const people = 1 + s.peers.length;
  const cols = people <= 2 ? 1 : 2;
  const gap = 8;
  const tileW = (width - 24 - gap * (cols - 1)) / cols;
  const tileH = people <= 2 ? tileW * 0.9 : tileW * 1.25;
  const someone = s.peers.length > 0;
  const status = !s.joined
    ? "Joining…"
    : someone
      ? formatDuration(s.seconds)
      : s.waitingChime
        ? "Ringing the group…"
        : "Waiting for others to join";

  return (
    <View style={styles.root}>
      <View style={[styles.head, { paddingTop: insets.top + 14 }]}>
        <Text style={styles.name} numberOfLines={1}>
          {call.name}
        </Text>
        <Text variant="second" color={SOFT} style={{ fontVariant: ["tabular-nums"] }}>
          {status}
          {s.peers.length > 0 ? ` · ${people} in the call` : ""}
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

      {s.sharing && (
        <View style={styles.sharing} pointerEvents="none">
          <Icon name="Monitor" size={15} color={INK} />
          <Text variant="second" color={INK}>
            You're sharing your screen
          </Text>
        </View>
      )}

      <ScrollView contentContainerStyle={[styles.grid, { gap, paddingBottom: insets.bottom + 140 }]}>
        <Tile
          w={tileW}
          h={tileH}
          name="You"
          avatar={myAvatar}
          stream={!call.isVoiceOnly && s.camera && !s.sharing ? s.local : null}
          muted={!s.mic}
          mirror={s.front}
          talking={s.speaking.has("self")}
        />
        {s.peers.map((p) => (
          <Tile
            key={p.userId}
            w={tileW}
            h={tileH}
            name={p.screen ? `${p.name} · sharing` : p.name}
            avatar={p.avatar}
            stream={p.stream && (p.video || p.screen) ? p.stream : null}
            muted={!p.audio}
            audioOnly={!!p.stream && !(p.video || p.screen)}
            waiting={!p.sfu}
            talking={s.speaking.has(p.userId)}
          />
        ))}
      </ScrollView>
      <AudioRouteSheet
        open={routesOpen}
        routes={s.audio.routes}
        route={s.audio.route}
        onPick={(r) => s.audio.choose(r)}
        onClose={() => setRoutesOpen(false)}
      />

      <View style={[styles.controls, { bottom: insets.bottom + 24 }]}>
        <View style={styles.glass}>
          <Control
            icon={s.audio.route === "BLUETOOTH" ? "Radio" : s.speaker ? "Volume2" : "VolumeX"}
            label={s.audio.extra ? "Choose where the sound plays" : s.speaker ? "Speaker on" : "Speaker off"}
            on={s.speaker || s.audio.route === "BLUETOOTH" || s.audio.route === "WIRED_HEADSET"}
            onPress={s.audio.extra ? () => setRoutesOpen(true) : s.toggleSpeaker}
          />
          {!call.isVoiceOnly && s.hasCamera && (
            <Control
              icon={s.camera ? "Video" : "VideoOff"}
              label={s.camera ? "Turn camera off" : "Turn camera on"}
              on={s.camera}
              onPress={s.toggleCamera}
            />
          )}
          {!call.isVoiceOnly && s.camera && !s.sharing && <Control icon="SwitchCamera" label="Switch camera" onPress={s.flip} />}
          {!call.isVoiceOnly && s.hasCamera && (s.canShare || s.sharing) && (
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
          accessibilityLabel="Leave call"
          scaleTo={0.9}
          onPress={() => {
            s.leave();
          }}
          style={styles.hangUp}
        >
          <Icon name="PhoneOff" size={24} color="#fff" />
        </PressableScale>
      </View>
    </View>
  );
}

function Tile({
  w,
  h,
  name,
  avatar,
  stream,
  muted,
  mirror,
  audioOnly,
  waiting,
  talking,
}: {
  w: number;
  h: number;
  name: string;
  avatar: string | null;
  stream: NonNullable<ReturnType<typeof useGroupSession>>["s"]["local"];
  muted: boolean;
  mirror?: boolean;
  audioOnly?: boolean;
  waiting?: boolean;
  talking?: boolean;
}) {
  return (
    <View
      style={[styles.tile, { width: w, height: h }, talking && styles.talking]}
      accessibilityLabel={`${name}${muted ? ", muted" : ""}${talking ? ", talking" : ""}`}
    >
      {stream ? (
        <Video stream={stream} mirror={mirror} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={styles.center}>
          <Avatar uri={avatar} name={name} size={Math.min(84, w * 0.42)} />
          {audioOnly === false && waiting && (
            <Text variant="second" color={SOFT} style={{ marginTop: 8 }}>
              On an older app
            </Text>
          )}
        </View>
      )}
      <View style={styles.label}>
        {muted && <Icon name="MicOff" size={13} color={INK} />}
        <Text variant="second" color={INK} numberOfLines={1} style={{ maxWidth: w - 40 }}>
          {name}
        </Text>
      </View>
    </View>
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
      <Icon name={icon} size={22} color={on ? INK : launch.dark} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: launch.dark },
  head: { paddingHorizontal: 24, paddingBottom: 14, alignItems: "center", gap: 2 },
  name: { fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, letterSpacing: -0.2, color: INK },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12 },
  tile: { borderRadius: 22, overflow: "hidden", backgroundColor: TILE, borderWidth: 3, borderColor: "transparent" },
  // Whoever is talking: a soft green ring round their tile, as on WhatsApp and Meet.
  talking: { borderColor: "hsl(142, 45%, 52%)" },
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
  sharing: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: 15,
    marginBottom: 10,
    backgroundColor: "hsla(40, 20%, 92%, 0.14)",
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  label: {
    position: "absolute",
    left: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  controls: { position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 },
  glass: { flexDirection: "row", gap: 8, padding: 8, borderRadius: 999, backgroundColor: "hsla(40, 20%, 92%, 0.1)" },
  ctrl: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "hsla(40, 20%, 92%, 0.12)",
  },
  hangUp: { width: 62, height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center", backgroundColor: HANG_UP },
});
