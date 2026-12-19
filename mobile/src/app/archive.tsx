import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useClosesMini } from "@/lib/mini-player";
import { Image } from "expo-image";
import { VideoFrame } from "@/components/video/VideoFrame";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useEffect, useState } from "react";
import { FlatList, Modal, StyleSheet, useWindowDimensions, View, type ListViewToken } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shortTime } from "@shared/time";
import { useConfirm } from "@/components/Confirm";
import { EmptyState } from "@/components/EmptyState";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { useUserId } from "@/lib/session";
import { addStory, deleteStory } from "@/lib/stories";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";

type Archived = { id: string; media_url: string; media_type: string; caption: string | null; created_at: string };

/**
 * Your story archive: every story you've shared, kept here after its 24 hours. Only you see it.
 * Tap one to see it full screen and swipe through the rest; share it to your story again or
 * delete it, as on Instagram.
 */
export default function Archive() {
  const me = useUserId();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [openAt, setOpenAt] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["story-archive", me],
    enabled: !!me,
    queryFn: async () => {
      const { data } = await supabase
        .from("stories")
        .select("id, media_url, media_type, caption, created_at")
        .eq("user_id", me!)
        .order("created_at", { ascending: false })
        .limit(120);
      return (data ?? []) as Archived[];
    },
  });
  const list = q.data ?? [];
  const w = (width - space.page * 2 - 8) / 3;
  return (
    <Screen title="Story archive" back padded>
      {list.length === 0 && !q.isLoading ? (
        <EmptyState icon="History" title="No stories yet" body="Stories you share stay here after they disappear from your bubble." />
      ) : (
        <View style={styles.grid}>
          {list.map((s, i) => (
            <PressableScale
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`Open your story from ${shortTime(s.created_at)}`}
              scaleTo={0.97}
              onPress={() => setOpenAt(i)}
              style={{ width: w, height: w * 1.6, borderRadius: 10, overflow: "hidden", backgroundColor: colors.secondary }}
            >
              {s.media_type === "image" ? (
                <Image source={{ uri: s.media_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: "#000" }]}>
                  <VideoFrame url={s.media_url} />
                  <Icon name="Play" size={22} color="#fff" solid />
                </View>
              )}
              <View style={styles.date}>
                <Text style={styles.dateText} color="#fff">
                  {shortTime(s.created_at)}
                </Text>
              </View>
            </PressableScale>
          ))}
        </View>
      )}
      {openAt !== null && me && <Viewer list={list} start={openAt} me={me} onClose={() => setOpenAt(null)} />}
    </Screen>
  );
}

/** Your archived stories full screen, one at a time; swipe sideways for the next. */
function Viewer({ list, start, me, onClose }: { list: Archived[]; start: number; me: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [index, setIndex] = useState(start);
  const [busy, setBusy] = useState(false);
  const s = list[index];
  // Deleting the last one left closes the viewer.
  useEffect(() => {
    if (!s) onClose();
  }, [s, onClose]);
  const onViewable = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setIndex(first.index);
  })[0];

  const shareAgain = async () => {
    if (!s || busy) return;
    setBusy(true);
    try {
      await addStory(me, s.media_url, s.media_type === "video" ? "video" : "image", { caption: s.caption });
      await qc.invalidateQueries({ queryKey: ["stories"] });
      await qc.invalidateQueries({ queryKey: ["story-archive", me] });
      toast.show("Shared to your story");
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!s || busy) return;
    const yes = await confirm({
      title: "Delete this story?",
      body: "It's removed from your archive for good.",
      confirm: "Delete",
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    try {
      await deleteStory(me, s.id);
      qc.setQueryData<Archived[]>(["story-archive", me], (l) => l?.filter((x) => x.id !== s.id));
      toast.show("Story deleted");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.viewer}>
        <FlatList
          data={list}
          keyExtractor={(x) => x.id}
          horizontal
          pagingEnabled
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          windowSize={3}
          renderItem={({ item, index: i }) => (
            <View style={{ width, height }}>
              {item.media_type === "video" ? (
                <ArchiveVideo uri={item.media_url} active={i === index} />
              ) : (
                <Image source={{ uri: item.media_url }} style={StyleSheet.absoluteFill} contentFit="contain" />
              )}
              {!!item.caption && (
                <View style={[styles.caption, { bottom: insets.bottom + 96 }]}>
                  <Text variant="body" color="#fff" style={{ textAlign: "center" }}>
                    {item.caption}
                  </Text>
                </View>
              )}
            </View>
          )}
        />
        <View style={[styles.top, { top: insets.top + 8 }]}>
          <PressableScale accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose} style={styles.round}>
            <Icon name="X" size={20} color="#fff" />
          </PressableScale>
          {s && (
            <Text variant="second" color="rgba(255,255,255,0.9)">
              {shortTime(s.created_at)} · {index + 1} of {list.length}
            </Text>
          )}
          <View style={{ width: 40 }} />
        </View>
        <View style={[styles.actions, { bottom: insets.bottom + 20 }]}>
          <Action icon="PlusCircle" label="Share to story" onPress={shareAgain} />
          <Action icon="Trash2" label="Delete" onPress={remove} />
        </View>
      </View>
    </Modal>
  );
}

function ArchiveVideo({ uri, active }: { uri: string; active: boolean }) {
  const player = useVideoPlayer({ uri, useCaching: true }, (p) => {
    p.loop = true;
  });
  useClosesMini(player);
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);
  return (
    <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} surfaceType="textureView" />
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} scaleTo={0.92} onPress={onPress} style={styles.action}>
      <Icon name={icon} size={22} color="#fff" />
      <Text style={styles.dateText} color="#fff">
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  center: { alignItems: "center", justifyContent: "center" },
  date: {
    position: "absolute",
    left: 6,
    bottom: 6,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dateText: { fontSize: 11, lineHeight: 15, fontFamily: "Figtree-SemiBold" },
  viewer: { flex: 1, backgroundColor: "#000" },
  top: { position: "absolute", left: 14, right: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  caption: { position: "absolute", left: 24, right: 24 },
  actions: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 40 },
  action: { alignItems: "center", gap: 4, minWidth: 80 },
});
