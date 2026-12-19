/**
 * The preview before sending photos or videos, as on WhatsApp: full screen, HD, turn a photo,
 * trim a video along its frames (with its length and size), a caption, and Send with who it's
 * going to. With several picked, a row of small pictures along the bottom switches between them,
 * and the selected one can be taken out.
 */
import { Image } from "expo-image";
import { VideoView, type VideoThumbnail } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import * as FS from "expo-file-system/legacy";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import { useEvent } from "expo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { usePrefs } from "@/lib/prefs";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";
import { canTrim, trimVideo } from "../../../modules/ember-media";
import type { AttachItem } from "./AttachPicker";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const sizeLabel = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} kB`);

export function MediaEditor({
  items,
  to,
  onClose,
  onSend,
}: {
  items: AttachItem[] | null;
  to: string;
  onClose: () => void;
  onSend: (items: AttachItem[], caption: string, hd: boolean) => void;
}) {
  const open = !!items?.length;
  return (
    <Modal visible={open} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>{open && <Editor items={items} to={to} onClose={onClose} onSend={onSend} />}</GestureHandlerRootView>
    </Modal>
  );
}

type Edit = { rotate: number; range: [number, number] };
const NO_EDIT: Edit = { rotate: 0, range: [0, 1] };

function Editor({
  items,
  to,
  onClose,
  onSend,
}: {
  items: AttachItem[];
  to: string;
  onClose: () => void;
  onSend: (items: AttachItem[], caption: string, hd: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const toast = useToast();
  const prefs = usePrefs();
  const [list, setList] = useState(items);
  const [at, setAt] = useState(0);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [caption, setCaption] = useState("");
  const [hd, setHd] = useState(prefs.chatHd);
  const [bytes, setBytes] = useState(0);
  const [busy, setBusy] = useState(false);
  const item = list[Math.min(at, list.length - 1)];
  const edit = edits[item.key] ?? NO_EDIT;
  const rotate = edit.rotate;
  // Trim, as a share of the video (0 to 1).
  const range = edit.range;
  const change = (e: Partial<Edit>) => setEdits((cur) => ({ ...cur, [item.key]: { ...(cur[item.key] ?? NO_EDIT), ...e } }));
  const setRotate = (f: (r: number) => number) => change({ rotate: f(rotate) });
  const setRange = (r: [number, number]) => change({ range: r });

  useEffect(() => {
    setBytes(0);
    FS.getInfoAsync(item.uri)
      .then((i) => setBytes(i.exists ? (i.size ?? 0) : 0))
      .catch(() => {});
  }, [item.uri]);

  const remove = () => {
    if (list.length <= 1) return onClose();
    setList((cur) => cur.filter((x) => x.key !== item.key));
    setAt((i) => Math.max(0, Math.min(i, list.length - 2)));
  };

  const send = async () => {
    if (busy) return;
    const out: AttachItem[] = [];
    for (const it of list) {
      const e = edits[it.key] ?? NO_EDIT;
      let one: AttachItem = e.rotate ? { ...it, rotate: e.rotate } : it;
      const trimmed = e.range[0] > 0.01 || e.range[1] < 0.99;
      if (it.video && trimmed && canTrim) {
        // The one on screen has its player's exact length; the others use the picker's.
        const total = it.key === item.key && playerRef?.duration ? playerRef.duration : it.duration;
        if (total > 0) {
          setBusy(true);
          try {
            const uri = await trimVideo(it.uri, e.range[0] * total * 1000, e.range[1] * total * 1000);
            one = { ...one, uri, duration: (e.range[1] - e.range[0]) * total };
          } catch {
            setBusy(false);
            return toast.show("Couldn't trim a video. Try again, or send it whole.", "error");
          }
        }
      }
      out.push(one);
    }
    onSend(out, caption.trim(), hd);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        {item.video ? (
          <VideoStage key={item.key} uri={item.uri} range={range} onRange={setRange} bytes={bytes} topInset={insets.top} />
        ) : (
          <Image key={item.key} source={{ uri: item.uri }} style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${rotate}deg` }] }]} contentFit="contain" />
        )}
      </View>

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <IconButton icon="X" label="Discard" variant="glass" size={42} onPress={onClose} />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="switch"
            accessibilityState={{ checked: hd }}
            accessibilityLabel="Send in HD"
            onPress={() => setHd((v) => !v)}
            style={[styles.round, hd && { backgroundColor: "#fff" }]}
          >
            <Text style={styles.hdText} color={hd ? "#000" : "#fff"}>
              HD
            </Text>
          </PressableScale>
          {!item.video && (
            <IconButton icon="RotateCw" label="Turn the photo" variant="glass" size={42} onPress={() => setRotate((r) => (r + 90) % 360)} />
          )}
        </View>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}>
        {list.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs} keyboardShouldPersistTaps="handled">
            {list.map((x, i) => {
              const on = x.key === item.key;
              return (
                <Pressable
                  key={x.key}
                  onPress={() => (on ? remove() : setAt(i))}
                  accessibilityRole="button"
                  accessibilityLabel={on ? `Take out ${x.video ? "this video" : "this photo"}` : `Show ${x.video ? "video" : "photo"} ${i + 1}`}
                  style={[styles.thumb, on && { borderColor: colors.primary }]}
                >
                  <Image source={{ uri: x.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={x.key} />
                  {x.video && !on && (
                    <View style={styles.thumbBadge}>
                      <Icon name="Play" size={10} color="#fff" solid />
                    </View>
                  )}
                  {on && (
                    <View style={styles.thumbRemove}>
                      <Icon name="Trash2" size={16} color="#fff" />
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        )}
        <View style={styles.captionRow}>
          <TextInput
            value={caption}
            onChangeText={setCaption}
            placeholder="Add a caption…"
            placeholderTextColor="rgba(255,255,255,0.6)"
            selectionColor={colors.primary}
            style={styles.caption}
            multiline
          />
        </View>
        <View style={styles.sendRow}>
          <View style={styles.toPill}>
            <Text color="#fff" numberOfLines={1} style={{ fontFamily: fonts.sansMedium }}>
              {to}
            </Text>
          </View>
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="button"
            accessibilityLabel={`Send to ${to}`}
            onPress={send}
            style={[styles.send, { backgroundColor: colors.primary }]}
          >
            {busy ? <ActivityIndicator color="#fff" /> : <Icon name="Send" size={22} color="#fff" solid />}
          </PressableScale>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

// The player's length for trimming, read when sending.
let playerRef: { duration: number } | null = null;

function VideoStage({
  uri,
  range,
  onRange,
  bytes,
  topInset,
}: {
  uri: string;
  range: [number, number];
  onRange: (r: [number, number]) => void;
  bytes: number;
  topInset: number;
}) {
  const { width } = useWindowDimensions();
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.2;
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const time = useEvent(player, "timeUpdate");
  const [frames, setFrames] = useState<VideoThumbnail[]>([]);
  const duration = player.duration || 0;
  useEffect(() => {
    playerRef = player;
    return () => {
      playerRef = null;
    };
  }, [player]);
  useEffect(() => {
    if (status !== "readyToPlay" || !duration || frames.length) return;
    const times = Array.from({ length: 8 }, (_, i) => (duration * (i + 0.5)) / 8);
    player
      .generateThumbnailsAsync(times, { maxWidth: 120 })
      .then(setFrames)
      .catch(() => {});
  }, [status, duration, player, frames.length]);
  // Playback stays inside the trimmed part.
  useEffect(() => {
    if (!duration || !time) return;
    if (time.currentTime > range[1] * duration || time.currentTime < range[0] * duration - 0.3) player.currentTime = range[0] * duration;
  }, [time, range, duration, player]);

  const stripW = width - 32;
  const startX = range[0] * stripW;
  const endX = range[1] * stripW;
  const MIN = duration ? Math.min(1, 1 / duration) : 0.05;
  const left = usePanGesture({
    runOnJS: true,
    onUpdate: (e) => onRange([Math.min(Math.max(0, (startX + e.changeX) / stripW), range[1] - MIN), range[1]]),
  });
  const right = usePanGesture({
    runOnJS: true,
    onUpdate: (e) => onRange([range[0], Math.max(Math.min(1, (endX + e.changeX) / stripW), range[0] + MIN)]),
  });
  const kept = (range[1] - range[0]) * duration;

  return (
    <View style={{ flex: 1 }}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      <Pressable style={[StyleSheet.absoluteFill, styles.center]} onPress={() => (isPlaying ? player.pause() : player.play())} accessibilityLabel={isPlaying ? "Pause" : "Play"}>
        {!isPlaying && (
          <View style={styles.play}>
            <Icon name="Play" size={30} color="#fff" solid />
          </View>
        )}
      </Pressable>
      <View style={[styles.trimWrap, { top: topInset + 64 }]}>
        <View style={[styles.strip, { width: stripW }]}>
          {frames.map((f, i) => (
            <Image key={i} source={f} style={{ width: stripW / 8, height: 52 }} contentFit="cover" />
          ))}
          <View style={[styles.shade, { left: 0, width: startX }]} pointerEvents="none" />
          <View style={[styles.shade, { left: endX, right: 0 }]} pointerEvents="none" />
          <View style={[styles.window, { left: startX, width: Math.max(0, endX - startX) }]} pointerEvents="none" />
          <GestureDetector gesture={left}>
            <View style={[styles.handle, { left: startX - 14 }]} accessibilityLabel="Start of the video">
              <View style={styles.handleBar} />
            </View>
          </GestureDetector>
          <GestureDetector gesture={right}>
            <View style={[styles.handle, { left: endX - 14 }]} accessibilityLabel="End of the video">
              <View style={styles.handleBar} />
            </View>
          </GestureDetector>
        </View>
        <View style={styles.info}>
          <Text color="#fff" style={styles.infoText}>
            {clock(kept)}
            {bytes ? ` · ${sizeLabel(bytes * (range[1] - range[0]))}` : ""}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(20,18,15,0.45)" },
  hdText: { fontFamily: fonts.sansBold, fontSize: 13 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 12, gap: 10 },
  captionRow: { borderRadius: 26, backgroundColor: "rgba(20,18,15,0.75)", paddingHorizontal: 18, minHeight: 50, justifyContent: "center" },
  caption: { color: "#fff", fontFamily: fonts.sans, fontSize: 16, maxHeight: 110, paddingVertical: 10 },
  sendRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  toPill: { backgroundColor: "rgba(20,18,15,0.75)", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, maxWidth: "70%" },
  send: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  play: { width: 72, height: 72, borderRadius: 36, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  trimWrap: { position: "absolute", left: 16, right: 16, gap: 8 },
  strip: { height: 52, flexDirection: "row", borderRadius: 6, overflow: "visible", backgroundColor: "rgba(255,255,255,0.12)" },
  shade: { position: "absolute", top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  window: { position: "absolute", top: -2, bottom: -2, borderWidth: 2, borderColor: "#fff", borderRadius: 6 },
  handle: { position: "absolute", top: -6, width: 28, height: 64, alignItems: "center", justifyContent: "center" },
  handleBar: { width: 8, height: 30, borderRadius: 4, backgroundColor: "#fff" },
  info: { alignSelf: "flex-start", backgroundColor: "rgba(20,18,15,0.6)", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  infoText: { fontFamily: fonts.sansSemiBold, fontSize: 13 },
  thumbs: { gap: 8, paddingHorizontal: 2 },
  thumb: { width: 54, height: 54, borderRadius: 10, overflow: "hidden", borderWidth: 2, borderColor: "transparent", backgroundColor: "rgba(255,255,255,0.1)" },
  thumbBadge: { position: "absolute", left: 4, bottom: 4, width: 18, height: 18, borderRadius: 9, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  thumbRemove: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
});
