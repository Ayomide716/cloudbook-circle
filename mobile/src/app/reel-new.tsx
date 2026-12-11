import { useQueryClient } from "@tanstack/react-query";
import { useEvent } from "expo";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useVideoPlayer, VideoView, type VideoThumbnail } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { getPrefs, setPref } from "@/lib/prefs";
import { formatSeconds, initialTrim, moveEnd, moveStart, REEL_PICK_MAX_SECONDS, shiftTrim, type TrimRange } from "@/lib/reel-trim";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { announceReel } from "@/lib/reels";
import { cancelUpload, postUpload, startUpload } from "@/lib/uploads";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

type Tool = "trim" | "cover";
type Picked = { uri: string; mime: string; duration: number };
const FRAMES = 8;
const HANDLE = 20;

/**
 * Making a reel, as on the web: a first-timer sees a short intro with "Choose a video" (after a
 * first reel the phone's picker opens at once); then the video big with a trim bar and a cover
 * picker; then a last screen for the caption. The upload starts when you reach the caption, so
 * Post is quick, and it carries on in the background after you post.
 */
export default function NewReel() {
  const me = useUserId()!;
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { width } = useWindowDimensions();
  const { colors, scheme } = useTheme();
  const [video, setVideo] = useState<Picked | null>(null);
  const [step, setStep] = useState<"pick" | "edit" | "details">("pick");
  useSystemBars({ icons: step === "details" ? (scheme === "dark" ? "light" : "dark") : "light" });
  const skipIntro = useRef(getPrefs().postedReel).current;
  const [job, setJob] = useState<string | null>(null);
  const posted = useRef(false);
  const [tool, setTool] = useState<Tool>("trim");
  const [trim, setTrim] = useState<TrimRange>({ start: 0, end: 0 });
  const [coverAt, setCoverAt] = useState(0);
  const [cover, setCover] = useState<string | null>(null);
  const [frames, setFrames] = useState<VideoThumbnail[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(true);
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
      // Backing out of the picker closes it for someone who skipped the intro.
      if (!video && skipIntro) router.back();
      return;
    }
    const secs = (a.duration ?? 0) / 1000 || 60;
    if (secs > REEL_PICK_MAX_SECONDS + 1) {
      toast.show("That video is too long. Pick one under 10 minutes; you can trim it to a minute here.", "error");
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
    // Posted before: the picker opens straight away.
    if (skipIntro) pick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // An upload nobody posted is dropped when you leave.
  useEffect(() => () => void (job && !posted.current && cancelUpload(job)), [job]);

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
    if (!video || busy) return;
    haptic.light();
    setBusy(true);
    player.pause();
    let still: string | null = null;
    try {
      const at = Math.min(trim.end - 0.05, Math.max(trim.start, coverAt));
      const [frame] = await player.generateThumbnailsAsync([at], { maxWidth: 720 });
      if (frame) {
        const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
        still = (await (await ImageManipulator.manipulate(frame).renderAsync()).saveAsync({ format: SaveFormat.WEBP, compress: 0.82 })).uri;
      }
    } catch {
      still = null;
    }
    // The whole video is kept as it is when nothing was trimmed.
    const cut = trim.start > 0.05 || trim.end < duration - 0.05 ? trim : undefined;
    if (job) cancelUpload(job);
    setJob(startUpload({ uri: video.uri, mime: video.mime, folder: "post-videos", cover: still, uploadCover: true, trim: cut }));
    setCover(still);
    setBusy(false);
    setStep("details");
  };

  const backToEdit = (to: Tool = tool) => {
    if (job) cancelUpload(job);
    setJob(null);
    setTool(to);
    setStep("edit");
    setPlaying(true);
  };

  const post = () => {
    if (!job || posted.current) return;
    posted.current = true;
    haptic.light();
    const words = caption.trim() || null;
    postUpload(job, async (url, thumbnail) => {
      const { data, error } = await supabase
        .from("reels")
        .insert({ user_id: me, video_url: url, caption: words, thumbnail_url: thumbnail })
        .select("id")
        .single();
      if (error) throw error;
      playSound("posted");
      await qc.invalidateQueries({ queryKey: ["reels"] });
      announceReel(data.id);
      // Opening it from the "Posted" corner lands on this reel, not on whoever is at the top.
      return `/(tabs)/reels?reel=${data.id}`;
    });
    setPref("postedReel", true);
    // Straight to Reels, as on TikTok: the corner shows it uploading, then Reels goes to it.
    router.dismissTo("/(tabs)/reels");
  };

  const length = trim.end - trim.start;
  const playhead = Math.min(stripW, Math.max(0, px(tool === "cover" ? coverAt : currentTime)));

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.root, step === "details" && { backgroundColor: colors.background }]}
    >
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        {step === "pick" ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={() => router.back()}
            style={styles.close}
            scaleTo={0.9}
          >
            <Icon name="X" size={24} color="#fff" />
          </PressableScale>
        ) : (
          <BackButton glass={step === "edit"} onPress={step === "edit" ? () => setStep("pick") : () => backToEdit()} />
        )}
        <Text variant="name" color={step === "details" ? colors.foreground : "#fff"}>
          {step === "details" ? "New reel" : step === "edit" ? (tool === "trim" ? "Trim" : "Cover") : ""}
        </Text>
        {step === "edit" && video ? (
          <PressableScale
            accessibilityRole="button"
            onPress={next}
            disabled={busy}
            style={[styles.nextBtn, { backgroundColor: colors.primary }]}
            scaleTo={0.94}
          >
            <Text variant="button" color={colors.primaryForeground}>
              {busy ? "…" : "Next"}
            </Text>
          </PressableScale>
        ) : (
          <View style={{ width: 44 }} />
        )}
      </View>

      {step === "pick" && !skipIntro && (
        <Animated.View entering={FadeIn.duration(300)} style={styles.intro}>
          <View style={styles.introIcon}>
            <Icon name="Film" size={36} color="#fff" />
          </View>
          <Text style={styles.introTitle} color="#fff">
            Make a reel
          </Text>
          <Text variant="body" color="rgba(255,255,255,0.6)" style={{ textAlign: "center", maxWidth: 290 }}>
            Pick a video from your phone. Reels are up to 60 seconds, and you can trim longer ones next.
          </Text>
          <View style={{ marginTop: 28 }}>
            <Button label="Choose a video" onPress={pick} />
          </View>
        </Animated.View>
      )}

      {video && step === "edit" && (
        <View style={{ flex: 1, paddingTop: insets.top + 60, paddingBottom: insets.bottom + 12 }}>
          <PressableScale
            scaleTo={0.995}
            onPress={() => tool === "trim" && setPlaying((p) => !p)}
            accessibilityLabel={playing ? "Pause" : "Play"}
            style={styles.preview}
          >
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} pointerEvents="none" />
            {tool === "trim" && !playing && (
              <View style={styles.playOverlay} pointerEvents="none">
                <View style={styles.playBubble}>
                  <Icon name="Play" size={30} color="#fff" solid />
                </View>
              </View>
            )}
          </PressableScale>

          <View style={[styles.hintRow, { width: stripW }]}>
            <Text style={styles.hintText} color="#fff">
              {tool === "trim" ? `${formatSeconds(length)} selected` : "Pick the frame people see first"}
            </Text>
            {tool === "trim" && (
              <PressableScale
                accessibilityLabel={playing ? "Pause" : "Play"}
                hitSlop={10}
                onPress={() => setPlaying((p) => !p)}
                scaleTo={0.9}
              >
                <Icon name={playing ? "Pause" : "Play"} size={17} color="rgba(255,255,255,0.6)" />
              </PressableScale>
            )}
          </View>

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
                  <View hitSlop={14} style={[styles.handle, styles.handleStart, { left: px(trim.start) }]}>
                    <View style={styles.grip} />
                  </View>
                </GestureDetector>
                <GestureDetector gesture={endPan}>
                  <View hitSlop={14} style={[styles.handle, styles.handleEnd, { left: px(trim.end) - HANDLE }]}>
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
          <View style={[styles.times, { width: stripW }]}>
            <Text style={styles.time}>{formatSeconds(trim.start)}</Text>
            <Text style={styles.time}>Up to 60s</Text>
            <Text style={styles.time}>{formatSeconds(trim.end)}</Text>
          </View>

          {/* Trim or cover */}
          <View style={styles.segment}>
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
                  if (t === "trim") setPlaying(true);
                }}
                style={[styles.segBtn, tool === t && { backgroundColor: "#fff" }]}
              >
                <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14 }} color={tool === t ? "#000" : "rgba(255,255,255,0.7)"}>
                  {t === "trim" ? "Trim" : "Cover"}
                </Text>
              </PressableScale>
            ))}
          </View>
        </View>
      )}

      {video && step === "details" && (
        <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1, paddingTop: insets.top + 60 }}>
          <View style={[styles.detailsRow, { borderColor: colors.border }]}>
            <TextInput
              value={caption}
              onChangeText={(t) => setCaption(t.slice(0, 300))}
              placeholder="Describe your reel"
              placeholderTextColor={colors.mutedForeground}
              selectionColor={colors.primary}
              multiline
              autoFocus
              style={[styles.caption, { color: colors.foreground }]}
            />
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Change cover"
              onPress={() => backToEdit("cover")}
              style={[styles.coverThumb, { backgroundColor: colors.secondary }]}
              scaleTo={0.96}
            >
              {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              <View style={styles.coverLabel}>
                <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 11 }} color="#fff">
                  Cover
                </Text>
              </View>
            </PressableScale>
          </View>
          <View style={styles.lengthRow}>
            <Text variant="body" tone="muted">
              Length
            </Text>
            <Text variant="body" style={{ fontFamily: fonts.sansMedium, fontVariant: ["tabular-nums"] }}>
              {formatSeconds(length)}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <View style={{ paddingHorizontal: space.page, paddingBottom: insets.bottom + 14, gap: 8 }}>
            <Button label="Post" full onPress={post} disabled={!job} />
            <Text variant="second" tone="muted" style={{ textAlign: "center", fontSize: 12 }}>
              It keeps uploading after you post, so you can carry on.
            </Text>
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
  nextBtn: { height: 36, minWidth: 64, paddingHorizontal: 16, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  intro: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 8 },
  introIcon: {
    width: 80,
    height: 80,
    borderRadius: 28,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  introTitle: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34 },
  playOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  playBubble: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(0,0,0,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  hintRow: {
    alignSelf: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
    marginBottom: 12,
  },
  hintText: { fontFamily: fonts.sansSemiBold, fontSize: 13, fontVariant: ["tabular-nums"] },
  times: { alignSelf: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  time: { color: "rgba(255,255,255,0.45)", fontSize: 11, fontFamily: fonts.sans, fontVariant: ["tabular-nums"] },
  segment: {
    alignSelf: "center",
    flexDirection: "row",
    marginTop: 16,
    padding: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  segBtn: { height: 36, paddingHorizontal: 20, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  handleStart: { borderTopLeftRadius: 12, borderBottomLeftRadius: 12, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  handleEnd: { borderTopRightRadius: 12, borderBottomRightRadius: 12, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  lengthRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space.page, paddingVertical: 14 },
  coverLabel: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 4,
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  preview: { flex: 1, marginHorizontal: 12, borderRadius: 22, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.04)" },
  hint: { textAlign: "center", marginTop: 14, marginBottom: 10 },
  strip: { alignSelf: "center", height: 64 },
  frames: { flexDirection: "row", height: "100%", borderRadius: 12, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.06)" },
  dim: { position: "absolute", top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  window: { position: "absolute", top: 0, bottom: 0, borderTopWidth: 3, borderBottomWidth: 3, borderColor: "#fff" },
  handle: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: HANDLE,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  grip: { width: 2, height: 16, borderRadius: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  playhead: { position: "absolute", top: -6, bottom: -6, width: 2, borderRadius: 1, backgroundColor: "#fff" },
  coverMark: { width: 4, top: -8, bottom: -8, borderRadius: 2 },
  tools: { flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 18 },
  toolBtn: { height: 36, paddingHorizontal: 16, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  detailsRow: { flexDirection: "row", gap: 16, padding: space.page, borderBottomWidth: StyleSheet.hairlineWidth },
  coverThumb: { width: 72, height: 128, borderRadius: 12, overflow: "hidden" },
  caption: { flex: 1, minHeight: 128, fontFamily: fonts.sans, fontSize: 16, lineHeight: 24, textAlignVertical: "top", padding: 0 },
});
