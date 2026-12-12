import { useEvent } from "expo";
import { useClosesMini } from "@/lib/mini-player";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import { useState } from "react";
import { Modal, StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shortTime } from "@shared/time";
import { useConfirm } from "@/components/Confirm";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { removeAllOffline, removeOffline, sizeLabel, useOffline, type OfflineVideo } from "@/lib/offline";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, stagger } from "@/theme/tokens";

const KIND = { reel: "Reel", post: "Post", watch: "Watch" } as const;

/** What's saved on this phone to watch with no connection, the space it takes, and Remove all. */
export default function Offline() {
  const { colors } = useTheme();
  const confirm = useConfirm();
  const { list, progress } = useOffline();
  const [playing, setPlaying] = useState<OfflineVideo | null>(null);
  const total = list.reduce((n, v) => n + v.bytes, 0);
  const busy = Object.keys(progress).length;

  const clear = async () => {
    const yes = await confirm({
      title: "Remove all offline videos?",
      body: `This frees ${sizeLabel(total)} on your phone. You can still watch them online.`,
      confirm: "Remove all",
      danger: true,
    });
    if (yes) removeAllOffline();
  };

  return (
    <Screen
      title="Offline videos"
      back
      padded
      actions={list.length ? <IconButton icon="Trash2" label="Remove all" onPress={clear} /> : undefined}
    >
      {list.length > 0 && (
        <Text variant="second" tone="muted" style={{ marginBottom: 12 }}>
          {list.length} {list.length === 1 ? "video" : "videos"} · {sizeLabel(total)} on this phone
          {busy ? ` · ${busy} saving` : ""}
        </Text>
      )}
      {list.length === 0 ? (
        <EmptyState
          icon="Download"
          title="Nothing saved yet"
          body="Tap Offline on a reel, or Save for offline in a video's ⋯ menu, to watch it with no connection."
        />
      ) : (
        <View style={{ gap: 10 }}>
          {list.map((v, i) => (
            <Animated.View key={v.url} entering={FadeInDown.delay(stagger(i)).duration(300).easing(ease.out)}>
              <PressableScale
                scaleTo={0.985}
                onPress={() => setPlaying(v)}
                style={[styles.row, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <View style={[styles.thumb, { backgroundColor: colors.secondary }]}>
                  {v.thumb ? (
                    <Image source={{ uri: v.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Icon name="Play" size={22} color={colors.mutedForeground} solid />
                  )}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text variant="name" numberOfLines={2} style={{ fontSize: 15 }}>
                    {v.title}
                  </Text>
                  <Text variant="second" tone="muted" style={{ fontSize: 12.5 }}>
                    {KIND[v.kind]} · {sizeLabel(v.bytes)} · saved {shortTime(new Date(v.savedAt).toISOString())}
                  </Text>
                </View>
                <IconButton icon="X" label="Remove" variant="plain" onPress={() => removeOffline(v.url)} />
              </PressableScale>
            </Animated.View>
          ))}
        </View>
      )}
      {playing && <Player video={playing} onClose={() => setPlaying(null)} />}
    </Screen>
  );
}

/** Plays a saved video from the phone, full screen, with the phone's own controls. */
function Player({ video, onClose }: { video: OfflineVideo; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(video.file, (p) => {
    p.loop = video.kind === "reel";
    p.play();
  });
  useClosesMini(player);
  useEvent(player, "statusChange", { status: player.status });
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.player}>
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
        <View style={[styles.close, { top: insets.top + 10 }]}>
          <IconButton icon="X" label="Close" variant="glass" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumb: { width: 64, height: 84, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  player: { flex: 1, backgroundColor: "#000" },
  close: { position: "absolute", left: 12 },
});
