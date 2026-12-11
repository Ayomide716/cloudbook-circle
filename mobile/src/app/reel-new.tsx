import { useQueryClient } from "@tanstack/react-query";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useVideoPlayer, VideoView, type VideoThumbnail } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compressVideo, trimVideo } from "../../modules/ember-media";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { uploadMedia } from "@/lib/media";
import { formatSeconds, initialTrim, moveEnd, moveStart, REEL_PICK_MAX_SECONDS, shiftTrim, type TrimRange } from "@/lib/reel-trim";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { fonts, radius } from "@/theme/tokens";

type Tool = "trim" | "cover";
type Picked = { uri: string; mime: string; duration: number };
const FRAMES = 8;
const HANDLE = 14;

/**
 * Making a reel, the way TikTok does it: the phone's picker opens at once; then the video big
 * with a trim bar and a cover picker under it; then a caption and Post. A long video starts
 * with its first minute. The cut is made on the phone without re-encoding, so it's quick.
 */
export default function NewReel() {
  const me = useUserId()!;
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  useSystemBars({ icons: "light" });
  const [video, setVideo] = useState<Picked | null>(null);
  const [step, setStep] = useState<"edit" | "details">("edit");
  const [tool, setTool] = useState<Tool>("trim");
  const [trim, setTrim] = useState<TrimRange>({ start: 0, end: 0 });
  const [coverAt, setCoverAt] = useState(0);
  const [cover, setCover] = useState<VideoThumbnail | null>(null);
  const [frames, setFrames] = useState<VideoThumbnail[]>([]);
  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  const [playing, setPlaying] = useState(true);
  const progress = useSharedValue(0);
  const player = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
  });
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const stripW = width - 32;
  const duration = video?.duration ?? 0;
  const px = (t: number) => (duration > 0 ? (t / duration) * stripW : 0);
  const toSeconds = (dx: number) => (stripW > 0 ? (dx / stripW) * duration : 0);

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) {
      if (!video) router.back();
      return;
    }
    const secs = (a.duration ?? 0) / 1000 || 60;
    if (secs > REEL_PICK_MAX_SECONDS + 1) {
      toast.show("Pick a video under 10 minutes. You can trim it to a minute here.", "error");
      if (!video) router.back();
      return;
    }
    setVideo({ uri: a.uri, mime: a.mimeType ?? "video/mp4", duration: secs });
    setTrim(initialTrim(secs));
    setCoverAt(0);
    setCover(null);
    setFrames([]);
    setStep("edit");
    setTool("trim");
    setPlaying(true);
  };

  useEffect(() => {
    pick();
    // Opens the picker once, straight away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stills along the video for the strip, once it has loaded.
  useEffect(() => {
    if (!video) return;
    const sub = player.addListener("sourceLoad", ({ duration: d }) => {
      const real = d || video.duration;
      if (Math.abs(real - video.duration) > 0.5) {
        setVideo((v) => (v ? { ...v, duration: real } : v));
        setTrim(initialTrim(real));
      }
      const times = Array.from({ length: FRAMES }, (_, i) => (real * (i + 0.5)) / FRAMES);
      player
        .generateThumbnailsAsync(times, { maxWidth: 160 })
        .then(setFrames)
        .catch(() => {});
    });
    return () => sub.remove();
  }, [video?.uri, player]); // eslint-disable-line react-hooks/exhaustive-deps

  // The preview loops inside the kept part; while picking the cover it holds that frame.
  useEffect(() => {
    if (!video) return;
    if (step === "edit" && tool === "trim" && playing) player.play();
    else player.pause();
  }, [video, step, tool, playing, player]);
  useEffect(() => {
    if (tool !== "trim" || step !== "edit" || !video) return;
    if (currentTime >= trim.end || currentTime < trim.start - 0.25) player.currentTime = trim.start;
  }, [currentTime, trim, tool, step, video, player]);
  useEffect(() => {
    if (tool === "cover" && video) player.currentTime = coverAt;
  }, [tool, coverAt, video, player]);

  // Dragging on the strip: a handle, the kept window, or the cover frame.
  const trimRef = useRef(trim);
  trimRef.current = trim;
  const from = useRef<{ trim: TrimRange; cover: number }>({ trim, cover: 0 });
  const begin = () => {
    from.current = { trim: trimRef.current, cover: from.current.cover };
  };
  const settle = () => {
    haptic.tick();
    setCoverAt((c) => Math.min(trimRef.current.end - 0.05, Math.max(trimRef.current.start, c)));
  };
  const startPan = usePanGesture({
    runOnJS: true,
    onBegin: begin,
    onUpdate: (e) => {
      const next = moveStart(from.current.trim, from.current.trim.start + toSeconds(e.translationX));
      setTrim(next);
      player.currentTime = next.start;
    },
    onDeactivate: settle,
  });
  const endPan = usePanGesture({
    runOnJS: true,
    onBegin: begin,
    onUpdate: (e) => {
      const next = moveEnd(from.current.trim, from.current.trim.end + toSeconds(e.translationX), duration);
      setTrim(next);
      player.currentTime = Math.max(next.start, next.end - 0.05);
    },
    onDeactivate: settle,
  });
  const windowPan = usePanGesture({
    runOnJS: true,
    onBegin: begin,
    onUpdate: (e) => {
      const next = shiftTrim(from.current.trim, toSeconds(e.translationX), duration);
      setTrim(next);
      player.currentTime = next.start;
    },
    onDeactivate: settle,
  });
  const clampCover = (t: number) => Math.min(trimRef.current.end - 0.05, Math.max(trimRef.current.start, t));
  const coverPan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onBegin: (e) => {
      const t = clampCover(toSeconds(e.x));
      from.current = { trim: trimRef.current, cover: t };
      setCoverAt(t);
    },
    onUpdate: (e) => setCoverAt(clampCover(from.current.cover + toSeconds(e.translationX))),
    onDeactivate: () => haptic.tick(),
  });

  const next = async () => {
    haptic.light();
    setStep("details");
    try {
      const [still] = await player.generateThumbnailsAsync([Math.max(0, coverAt)], { maxWidth: 1080 });
      setCover(still ?? null);
    } catch {
      setCover(null);
    }
  };

  const post = async () => {
    if (!video || posting) return;
    setPosting(true);
    haptic.light();
    player.pause();
    progress.value = withTiming(0.05, { duration: 200 });
    try {
      // Cut first (only if something was trimmed), then upload the reel and its cover.
      const cut = trim.start > 0.05 || trim.end < duration - 0.05;
      const cutFile = cut ? await trimVideo(video.uri, trim.start * 1000, trim.end * 1000) : video.uri;
      // Then shrink it to 720p on the phone, so it uploads and plays fast.
      const file = await compressVideo(cutFile);
      const url = await uploadMedia("post-videos", file, file !== video.uri ? "video/mp4" : video.mime, (p) => {
        progress.value = withTiming(0.05 + p * 0.85, { duration: 200 });
      });
      let thumbnail: string | null = null;
      if (cover) {
        try {
          const img = await ImageManipulator.manipulate(cover).renderAsync();
          const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 });
          thumbnail = await uploadMedia("post-images", out.uri, "image/webp");
        } catch {
          // The reel still goes up; it shows its first frame until it plays.
        }
      }
      progress.value = withTiming(1, { duration: 200 });
      const { error } = await supabase
        .from("reels")
        .insert({ user_id: me, video_url: url, caption: caption.trim() || null, thumbnail_url: thumbnail });
      if (error) throw error;
      haptic.success();
      playSound("posted");
      qc.invalidateQueries({ queryKey: ["reels"] });
      toast.show("Your reel is up");
      router.back();
    } catch (e) {
      setPosting(false);
      progress.value = 0;
      toast.show(friendlyError(e), "error");
    }
  };

  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));
  const length = trim.end - trim.start;
  const playhead = Math.min(stripW, Math.max(0, px(tool === "cover" ? coverAt : currentTime)));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.root}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <BackButton glass onPress={step === "details" ? () => setStep("edit") : undefined} />
        <Text variant="name" color="#fff">
          {step === "details" ? "New reel" : tool === "trim" ? "Trim" : "Cover"}
        </Text>
        {step === "edit" && video ? (
          <PressableScale accessibilityRole="button" onPress={next} style={styles.nextBtn} scaleTo={0.94}>
            <Text variant="button" color="#000">
              Next
            </Text>
          </PressableScale>
        ) : (
          <View style={{ width: 64 }} />
        )}
      </View>

      {video && step === "edit" && (
        <View style={{ flex: 1, paddingTop: insets.top + 60, paddingBottom: insets.bottom + 12 }}>
          <PressableScale
            scaleTo={0.995}
            onPress={() => tool === "trim" && setPlaying((p) => !p)}
            accessibilityLabel={playing ? "Pause" : "Play"}
            style={styles.preview}
          >
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} pointerEvents="none" />
          </PressableScale>

          <Text variant="second" color="rgba(255,255,255,0.75)" style={styles.hint}>
            {tool === "trim" ? `${formatSeconds(length)} selected` : "Pick the frame people see first"}
          </Text>

          <View style={[styles.strip, { width: stripW }]}>
            <View style={styles.frames}>
              {frames.map((f, i) => (
                <Image key={i} source={f} style={{ flex: 1, height: "100%" }} contentFit="cover" />
              ))}
            </View>
            {/* Outside the kept part is dimmed. */}
            <View pointerEvents="none" style={[styles.dim, { left: 0, width: px(trim.start) }]} />
            <View pointerEvents="none" style={[styles.dim, { left: px(trim.end), right: 0 }]} />
            {tool === "trim" ? (
              <>
                <GestureDetector gesture={windowPan}>
                  <View style={[styles.window, { left: px(trim.start), width: Math.max(2, px(trim.end) - px(trim.start)) }]} />
                </GestureDetector>
                <GestureDetector gesture={startPan}>
                  <View hitSlop={14} style={[styles.handle, { left: px(trim.start) - HANDLE / 2 }]}>
                    <View style={styles.grip} />
                  </View>
                </GestureDetector>
                <GestureDetector gesture={endPan}>
                  <View hitSlop={14} style={[styles.handle, { left: px(trim.end) - HANDLE / 2 }]}>
                    <View style={styles.grip} />
                  </View>
                </GestureDetector>
              </>
            ) : (
              <GestureDetector gesture={coverPan}>
                <View style={StyleSheet.absoluteFill} />
              </GestureDetector>
            )}
            <View pointerEvents="none" style={[styles.playhead, { left: playhead - 1 }, tool === "cover" && styles.coverMark]} />
          </View>

          <View style={styles.tools}>
            {(["trim", "cover"] as Tool[]).map((t) => (
              <PressableScale
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected: tool === t }}
                scaleTo={0.95}
                onPress={() => {
                  if (tool === t) return;
                  haptic.tick();
                  setTool(t);
                }}
                style={[styles.toolBtn, tool === t && { backgroundColor: "rgba(255,255,255,0.16)" }]}
              >
                <Text style={{ fontFamily: tool === t ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 14 }} color="#fff">
                  {t === "trim" ? "Trim" : "Cover"}
                </Text>
              </PressableScale>
            ))}
            <PressableScale accessibilityRole="button" scaleTo={0.95} onPress={pick} style={styles.toolBtn}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14 }} color="rgba(255,255,255,0.75)">
                Change video
              </Text>
            </PressableScale>
          </View>
        </View>
      )}

      {video && step === "details" && (
        <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1, paddingTop: insets.top + 64, paddingHorizontal: 16 }}>
          <View style={styles.detailsRow}>
            <View style={styles.coverThumb}>
              {cover ? <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
            </View>
            <TextInput
              value={caption}
              onChangeText={(t) => setCaption(t.slice(0, 300))}
              placeholder="Add a caption"
              placeholderTextColor="rgba(255,255,255,0.6)"
              selectionColor="#fff"
              multiline
              autoFocus
              style={styles.caption}
            />
          </View>
          <Text variant="second" color="rgba(255,255,255,0.6)" style={{ marginTop: 10 }}>
            {formatSeconds(length)} reel
          </Text>
          <View style={{ flex: 1 }} />
          <View style={{ paddingBottom: insets.bottom + 14, gap: 12 }}>
            {posting && (
              <View style={styles.track}>
                <Animated.View style={[styles.fill, bar]} />
              </View>
            )}
            <Button label={posting ? "Posting…" : "Post reel"} full loading={posting} onPress={post} />
          </View>
        </Animated.View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  nextBtn: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  preview: { flex: 1, marginHorizontal: 12, borderRadius: 22, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.04)" },
  hint: { textAlign: "center", marginTop: 14, marginBottom: 10 },
  strip: { alignSelf: "center", height: 54 },
  frames: { flexDirection: "row", height: "100%", borderRadius: 10, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.08)" },
  dim: { position: "absolute", top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  window: { position: "absolute", top: -2, bottom: -2, borderTopWidth: 2, borderBottomWidth: 2, borderColor: "#fff" },
  handle: {
    position: "absolute",
    top: -2,
    bottom: -2,
    width: HANDLE,
    borderRadius: 4,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  grip: { width: 2, height: 16, borderRadius: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  playhead: { position: "absolute", top: -6, bottom: -6, width: 2, borderRadius: 1, backgroundColor: "#fff" },
  coverMark: { width: 4, top: -8, bottom: -8, borderRadius: 2 },
  tools: { flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 18 },
  toolBtn: { height: 36, paddingHorizontal: 16, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  detailsRow: { flexDirection: "row", gap: 12 },
  coverThumb: { width: 84, height: 150, borderRadius: 12, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.08)" },
  caption: {
    flex: 1,
    minHeight: 150,
    color: "#fff",
    fontFamily: fonts.sans,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: "top",
    borderRadius: radius.field,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  track: { height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.25)" },
  fill: { flex: 1, backgroundColor: "#fff", transformOrigin: "left" },
});
