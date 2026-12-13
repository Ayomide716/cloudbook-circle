import { useEvent } from "expo";
import { useClosesMini } from "@/lib/mini-player";
import { Image } from "expo-image";
import { useVideoPlayer } from "@/lib/video-player";
import { useState } from "react";
import { Modal, StyleSheet, View } from "react-native";
import { EmberPlayer } from "@/components/video/EmberPlayer";
import { resumeAt, saveProgress, useProgress } from "@/lib/watch-progress";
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
  const done = useProgress();
  // When one ends, the next saved video plays (reels just go round again).
  const playNext = (v: OfflineVideo) => {
    const i = list.findIndex((x) => x.url === v.url);
    const next = list.slice(i + 1).find((x) => x.kind !== "reel");
    setPlaying(next ?? null);
  };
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
                  {/* How far you got. */}
                  {!!done[progressKey(v)] && (
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { backgroundColor: colors.primary, width: `${Math.min(100, (done[progressKey(v)].at / done[progressKey(v)].duration) * 100)}%` },
                        ]}
                      />
                    </View>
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
      {playing && <Player key={playing.url} video={playing} onClose={() => setPlaying(null)} onEnd={() => playNext(playing)} />}
    </Screen>
  );
}

/** Where a saved video's progress is kept: the same as the video's own page, for Watch videos. */
const progressKey = (v: OfflineVideo) => v.id ?? v.url;

/** Plays a saved video from the phone, full screen, in Ember's player, from where you stopped. */
function Player({ video, onClose, onEnd }: { video: OfflineVideo; onClose: () => void; onEnd: () => void }) {
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const player = useVideoPlayer(video.file, (p) => {
    p.loop = video.kind === "reel";
    p.play();
  });
  useClosesMini(player);
  useEvent(player, "statusChange", { status: player.status });
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View
        style={[styles.player, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height - insets.top - insets.bottom })}
      >
        {size && (
          <EmberPlayer
            player={player}
            title={video.title}
            width={size.w}
            height={size.h}
            startAt={resumeAt(progressKey(video))}
            onProgress={(at, d) => saveProgress(progressKey(video), at, d)}
            onEnd={video.kind === "reel" ? undefined : onEnd}
            corner={<IconButton icon="X" label="Close" variant="glass" onPress={onClose} />}
          />
        )}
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
  progressTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: "rgba(0,0,0,0.35)" },
  progressFill: { height: 3 },
});
