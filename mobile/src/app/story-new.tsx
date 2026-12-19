import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Image as RNImage, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSpring, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { takeSharedForStory } from "@/lib/share-in";
import { POST_BACKGROUNDS } from "@shared/post-backgrounds";
import { Avatar } from "@/components/Avatar";
import { StoryGallery } from "@/components/stories/StoryGallery";
import { BackButton } from "@/components/BackButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { gradientOf } from "@/lib/gradients";
import { preparePhoto, rememberLocal, uploadMedia, uploadPhoto } from "@/lib/media";
import { useFriends } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { addStory, CLOSE_GREEN, storiesKey, useCloseFriends, type StoryOverlay } from "@/lib/stories";
import { useSystemBars } from "@/lib/system-bars";
import { coverOf, postUpload, startUpload } from "@/lib/uploads";
import { Icon, type IconName } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

type Kind = "text" | "emoji" | "mention" | "time";
type Item = {
  id: string;
  kind: Kind;
  text: string;
  color: string;
  pill: boolean;
  x: number;
  y: number;
  scale: number;
  userId?: string;
  font?: number;
};

/** The looks a text story can take: tap Aa for the next, as on Facebook. */
const TEXT_FONTS = [fonts.serif, fonts.sansBold, fonts.serifItalic, "monospace"];
type Media = { type: "image" | "video"; uri: string; mime: string; width: number; height: number; duration: number };
type Poll = { question: string; options: string[]; x: number; y: number };

const COLOURS = ["#FFFFFF", "#171512", "#C2410C", "#F59E0B", "#0EA5E9", "#E11D48", "#16A34A"];
const EMOJI = "😂 😍 🥹 🔥 ❤️ 👏 🎉 😎 🤩 😭 🙏 💯 ✨ 🥳 😴 🤔 😅 💪 🌞 🌙 🍕 ☕ 🎶 📍 ⚽ 🏖️ 🌸 🐶 🚀 💼 📚 🎂".split(" ");
const STORY_VIDEO_MAX = 60;

const isDark = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 140;
};

/**
 * Making a story: words on a colour, or a photo or video. Add text (tap to edit, drag to move,
 * pinch to size, drag onto the bin to remove), emoji, the time, a friend's name, or a poll
 * people can vote on. Photos and text stories are saved as one picture, as on the web; a video
 * keeps its caption and poll on top.
 */
export default function NewStory() {
  const me = useUserId()!;
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { width, height } = useWindowDimensions();
  useSystemBars({ icons: "light", hideStatusBar: true });
  const canvasW = Math.min(width, ((height - insets.bottom - 76) * 9) / 16);
  const canvasH = (canvasW * 16) / 9;
  const canvas = useRef<ComponentRef<typeof View>>(null);

  const [bg, setBg] = useState<string | null>(POST_BACKGROUNDS[0]?.key ?? null);
  const [media, setMedia] = useState<Media | null>(null);
  // Facebook's order: your gallery first (with a Text tile), then the story itself.
  const [mode, setMode] = useState<"gallery" | "text" | "edit">("gallery");
  const [items, setItems] = useState<Item[]>([]);
  const [poll, setPoll] = useState<Poll | null>(null);
  const [caption, setCaption] = useState("");
  const [editing, setEditing] = useState<Item | null>(null);
  const [stickers, setStickers] = useState(false);
  const [mentioning, setMentioning] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [overBin, setOverBin] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [posting, setPosting] = useState(false);
  const player = useVideoPlayer(media?.type === "video" ? media.uri : null, (p) => {
    p.loop = true;
  });
  useEffect(() => {
    if (media?.type === "video") player.play();
  }, [media, player]);

  const video = media?.type === "video";
  const gradient = gradientOf(bg);

  function newText() {
    setEditing({ id: `t${Date.now()}`, kind: "text", text: "", color: "#FFFFFF", pill: false, x: 0.5, y: 0.42, scale: 1 });
  }
  const add = (it: Omit<Item, "id" | "x" | "y" | "scale">) => {
    setItems((cur) => [...cur, { ...it, id: `i${Date.now()}`, x: 0.5, y: 0.4 + (cur.length % 4) * 0.06, scale: 1 }]);
  };
  const update = (id: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const startWith = (m: Media) => {
    setMedia(m);
    setItems([]);
    setPoll(null);
    setCaption("");
    setMode("edit");
  };
  // A photo or video shared into Ember from another app opens straight in the editor.
  useEffect(() => {
    const shared = takeSharedForStory();
    if (!shared) return;
    if (shared.video) startWith({ type: "video", uri: shared.uri, mime: shared.mime, width: 1080, height: 1920, duration: 0 });
    else
      RNImage.getSize(
        shared.uri,
        (width, height) => startWith({ type: "image", uri: shared.uri, mime: shared.mime, width, height, duration: 0 }),
        () => startWith({ type: "image", uri: shared.uri, mime: shared.mime, width: 1080, height: 1920, duration: 0 })
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const startOver = () => {
    setMedia(null);
    setItems([]);
    setPoll(null);
    setCaption("");
    setEditing(null);
    setMode("gallery");
  };

  const closeFriends = useCloseFriends(me);
  const share = async (toClose = false) => {
    if (posting) return;
    if (toClose && !closeFriends.data?.size) {
      toast.show("Pick your close friends first");
      router.push("/close-friends");
      return;
    }
    const hasSomething = media || items.length > 0 || poll;
    if (!hasSomething) return toast.show("Add some words, a photo or a video first.");
    setPosting(true);
    try {
      const overlay: StoryOverlay = {};
      if (poll) overlay.poll = { question: poll.question, options: poll.options, x: poll.x, y: poll.y };
      const mentions = items.filter((i) => i.kind === "mention" && i.userId);
      if (mentions.length) overlay.mentions = mentions.map((m) => ({ id: m.userId!, name: m.text.replace(/^@/, ""), x: m.x, y: m.y }));
      const hasOverlay = !!(overlay.poll || overlay.mentions?.length);

      if (video && media) {
        // Like a reel: it carries on in the background (the cover in the corner shows how far it
        // has got), so you're back where you were straight away.
        const tooLong = media.duration > STORY_VIDEO_MAX + 0.5;
        const cover = await coverOf(player);
        const job = startUpload({
          uri: media.uri,
          mime: media.mime,
          folder: "post-videos",
          cover,
          trim: tooLong ? { start: 0, end: STORY_VIDEO_MAX } : undefined,
          bitrate: 1_500_000,
        });
        const words = caption;
        const over = hasOverlay ? overlay : null;
        const localVideo = tooLong ? null : media.uri;
        postUpload(job, async (url) => {
          if (localVideo) rememberLocal(url, localVideo);
          await addStory(me, url, "video", { caption: words, overlay: over, closeFriends: toClose });
          qc.invalidateQueries({ queryKey: storiesKey(me) });
          return `/story/${me}`;
        });
        router.back();
        return;
      } else {
        // The picture as you see it (the poll stays live on top, so it's left out of the picture).
        setCapturing(true);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const shot = await captureRef(canvas as never, { format: "jpg", quality: 0.9, width: 1080, height: 1920, result: "tmpfile" });
        setCapturing(false);
        const p = await preparePhoto(shot, 1080, 1920, 1920);
        const url = await uploadPhoto("post-images", p);
        rememberLocal(url, p.uri);
        await addStory(me, url, "image", { caption, overlay: hasOverlay ? overlay : null, closeFriends: toClose });
      }
      playSound("posted");
      qc.invalidateQueries({ queryKey: storiesKey(me) });
      toast.show(toClose ? "Shared with your close friends for 24 hours" : "Your story is up for 24 hours");
      router.back();
    } catch (e) {
      setCapturing(false);
      setPosting(false);
      toast.show(friendlyError(e), "error");
    }
  };

  const binHit = (absY: number) => absY > insets.top + canvasH - 110;

  if (mode === "gallery") return <StoryGallery onText={() => setMode("text")} onPick={startWith} onClose={() => router.back()} />;
  if (mode === "text")
    return (
      <TextStart
        bg={bg}
        onBg={setBg}
        onBack={() => setMode("gallery")}
        onDone={(text, font) => {
          setItems([{ id: `t${Date.now()}`, kind: "text", text, color: "#FFFFFF", pill: false, x: 0.5, y: 0.45, scale: 1.25, font }]);
          setMode("edit");
        }}
      />
    );

  return (
    <View style={styles.root}>
      <View style={{ paddingTop: insets.top, alignItems: "center" }}>
        <View
          ref={canvas}
          collapsable={false}
          // Square corners while the picture is taken, so the saved story has no black corners.
          style={[styles.canvas, { width: canvasW, height: canvasH }, capturing && { borderRadius: 0 }]}
        >
          {media?.type === "image" ? (
            <>
              <Image source={{ uri: media.uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]} />
              <Image source={{ uri: media.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
            </>
          ) : video ? (
            // Shown whole, as the posted story plays it (cover zoomed into the middle of the video).
            <VideoView
              player={player}
              style={[StyleSheet.absoluteFill, { backgroundColor: "#000" }]}
              contentFit="contain"
              nativeControls={false}
              pointerEvents="none"
            />
          ) : gradient ? (
            <LinearGradient
              colors={gradient.colors}
              locations={gradient.locations}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "#2b2723" }]} />
          )}

          {/* Tap the empty canvas to write. It opens quietly, with a hint, not straight into typing. */}
          {!media && items.length === 0 && !poll && !editing && (
            <Animated.View entering={FadeIn.delay(150).duration(300)} style={styles.hint} pointerEvents="none">
              <Text style={styles.hintText} color="rgba(255,255,255,0.78)">
                Tap to write
              </Text>
            </Animated.View>
          )}
          {!video && <PressableScale scaleTo={1} style={StyleSheet.absoluteFill} onPress={newText} accessibilityLabel="Add text" />}

          {items.map((it) => (
            <Draggable
              key={it.id}
              item={it}
              frame={{ w: canvasW, h: canvasH }}
              hidden={editing?.id === it.id}
              onTap={() => it.kind === "text" && setEditing(it)}
              onMove={(x, y, scale) => update(it.id, { x, y, scale })}
              onDrag={(on, absY) => {
                setDragging(on);
                const over = on && binHit(absY);
                if (over !== overBin) {
                  setOverBin(over);
                }
              }}
              onDrop={(absY) => {
                setDragging(false);
                setOverBin(false);
                if (binHit(absY)) {
                  setItems((cur) => cur.filter((x) => x.id !== it.id));
                }
              }}
            />
          ))}

          {poll && !capturing && (
            <PollSticker
              poll={poll}
              frame={{ w: canvasW, h: canvasH }}
              onMove={(x, y) => setPoll((p) => (p ? { ...p, x, y } : p))}
              onTap={() => setPollOpen(true)}
            />
          )}

          {dragging && (
            <Animated.View
              entering={ZoomIn.duration(140)}
              exiting={FadeOut.duration(120)}
              style={[styles.bin, overBin && styles.binOn]}
              pointerEvents="none"
            >
              <Icon name="Trash2" size={22} color={overBin ? "#171512" : "#fff"} />
            </Animated.View>
          )}
        </View>
      </View>

      {/* Top: close; right: the tools. */}
      {!editing && (
        <>
          <View style={[styles.topBar, { top: insets.top + 8 }]}>
            <BackButton glass onPress={startOver} />
          </View>
          <View style={[styles.side, { top: insets.top, height: canvasH }]} pointerEvents="box-none">
            {!video && <Tool icon="Type" fallback="Edit" label="Text" onPress={newText} />}
            {!video && <Tool icon="Smile" label="Stickers" onPress={() => setStickers(true)} />}
            {!video && <Tool icon="Users" label="Mention" onPress={() => setMentioning(true)} />}
            <Tool icon="BarChart3" label="Poll" onPress={() => setPollOpen(true)} />
            {!media && (
              <Tool
                icon="Palette"
                label="Colour"
                onPress={() => {
                  const i = POST_BACKGROUNDS.findIndex((b) => b.key === bg);
                  setBg(POST_BACKGROUNDS[(i + 1) % POST_BACKGROUNDS.length]?.key ?? null);
                }}
              />
            )}
            {media && <Tool icon="X" label="Remove" onPress={() => setMedia(null)} />}
          </View>
        </>
      )}

      {/* Bottom: add a photo or video, a caption for a video, and Share. */}
      {!editing && (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={[styles.bottom, { paddingBottom: insets.bottom + 10 }]}
        >
          {video && (
            <TextInput
              value={caption}
              onChangeText={(t) => setCaption(t.slice(0, 200))}
              placeholder="Add a caption"
              placeholderTextColor="rgba(255,255,255,0.6)"
              selectionColor="#fff"
              style={styles.caption}
            />
          )}
          <View style={styles.bottomRow}>
            <View style={{ flex: 1 }} />
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Share to close friends. Hold to edit your list"
              scaleTo={0.94}
              onPress={() => share(true)}
              onLongPress={() => router.push("/close-friends")}
              disabled={posting}
              style={[styles.shareBtn, { backgroundColor: CLOSE_GREEN, marginRight: 8 }]}
            >
              <Icon name="Star" size={16} color="#fff" solid />
              <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }} color="#fff">
                Close friends
              </Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" scaleTo={0.94} onPress={() => share()} disabled={posting} style={styles.shareBtn}>
              <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }} color="#171512">
                {posting ? "Sharing…" : "Your story"}
              </Text>
              <Icon name="ChevronRight" size={18} color="#171512" />
            </PressableScale>
          </View>
        </KeyboardAvoidingView>
      )}

      {editing && (
        <TextEditor
          item={editing}
          onDone={(it) => {
            setEditing(null);
            if (!it.text.trim()) {
              setItems((cur) => cur.filter((x) => x.id !== it.id));
              return;
            }
            setItems((cur) => (cur.some((x) => x.id === it.id) ? cur.map((x) => (x.id === it.id ? it : x)) : [...cur, it]));
          }}
        />
      )}

      <Sheet open={stickers} onClose={() => setStickers(false)} height={0.5}>
        <ScrollView contentContainerStyle={styles.stickerGrid}>
          <PressableScale
            scaleTo={0.94}
            style={styles.timeChip}
            onPress={() => {
              setStickers(false);
              add({
                kind: "time",
                text: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
                color: "#171512",
                pill: true,
              });
            }}
          >
            <Icon name="Clock" size={16} color="#171512" />
            <Text style={{ fontFamily: fonts.sansSemiBold }} color="#171512">
              Time
            </Text>
          </PressableScale>
          {EMOJI.map((e) => (
            <PressableScale
              key={e}
              scaleTo={0.85}
              style={styles.emojiCell}
              onPress={() => {
                setStickers(false);
                add({ kind: "emoji", text: e, color: "#fff", pill: false });
              }}
            >
              <Text style={{ fontSize: 34, lineHeight: 42 }}>{e}</Text>
            </PressableScale>
          ))}
        </ScrollView>
      </Sheet>

      <MentionSheet
        open={mentioning}
        me={me}
        onClose={() => setMentioning(false)}
        onPick={(f) => {
          setMentioning(false);
          add({ kind: "mention", text: `@${f.full_name ?? "friend"}`, color: "#171512", pill: true, userId: f.id });
        }}
      />

      <PollSheet
        open={pollOpen}
        poll={poll}
        onClose={() => setPollOpen(false)}
        onSave={(p) => {
          setPollOpen(false);
          setPoll(p);
        }}
      />
    </View>
  );
}

/**
 * A text story, as on Facebook: the whole screen a colour, "Start typing" with the keyboard up,
 * Aa at the top for the next look, and one small circle at the bottom for the next colour.
 */
function TextStart({
  bg,
  onBg,
  onBack,
  onDone,
}: {
  bg: string | null;
  onBg: (key: string | null) => void;
  onBack: () => void;
  onDone: (text: string, font: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("");
  const [font, setFont] = useState(0);
  const g = gradientOf(bg);
  const nextBg = () => {
    const i = POST_BACKGROUNDS.findIndex((b) => b.key === bg);
    onBg(POST_BACKGROUNDS[(i + 1) % POST_BACKGROUNDS.length]?.key ?? null);
  };
  const size = text.length < 40 ? 34 : text.length < 120 ? 27 : 21;
  return (
    <View style={styles.root}>
      {g ? (
        <LinearGradient
          colors={g.colors}
          locations={g.locations}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "#2b2723" }]} />
      )}
      <View style={[styles.textTop, { paddingTop: insets.top + 8 }]}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.roundBtn} scaleTo={0.9}>
          <Icon name="X" size={22} color="#fff" />
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Change the text style"
          onPress={() => {
            setFont((f) => (f + 1) % TEXT_FONTS.length);
          }}
          style={styles.roundBtn}
          scaleTo={0.9}
        >
          <Text style={{ fontFamily: TEXT_FONTS[font], fontSize: 18 }} color="#fff">
            Aa
          </Text>
        </PressableScale>
        <View style={{ flex: 1 }} />
        <PressableScale
          accessibilityRole="button"
          onPress={() => (text.trim() ? onDone(text.trim(), font) : onBack())}
          style={[styles.doneBtn, !text.trim() && { opacity: 0.5 }]}
          scaleTo={0.94}
        >
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }} color="#171512">
            Done
          </Text>
        </PressableScale>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <View style={styles.textBody}>
          <TextInput
            value={text}
            onChangeText={(t) => setText(t.slice(0, 500))}
            autoFocus
            multiline
            placeholder="Start typing"
            placeholderTextColor="rgba(255,255,255,0.6)"
            selectionColor="#fff"
            style={[styles.textStartInput, { fontFamily: TEXT_FONTS[font], fontSize: size, lineHeight: size * 1.22 }]}
          />
        </View>
        <View style={[styles.textBottom, { paddingBottom: 14 }]}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Next background"
            onPress={nextBg}
            scaleTo={0.88}
            style={styles.bgDot}
          >
            {g ? (
              <LinearGradient
                colors={g.colors}
                locations={g.locations}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** One thing on the story you can move, size and remove. */
function Draggable({
  item,
  frame,
  hidden,
  onTap,
  onMove,
  onDrag,
  onDrop,
}: {
  item: Item;
  frame: { w: number; h: number };
  hidden: boolean;
  onTap: () => void;
  onMove: (x: number, y: number, scale: number) => void;
  onDrag: (on: boolean, absY: number) => void;
  onDrop: (absY: number) => void;
}) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const sc = useSharedValue(item.scale);
  const base = useRef(item.scale);
  useEffect(() => {
    sc.value = item.scale;
    base.current = item.scale;
  }, [item.scale, sc]);

  const pan = usePanGesture({
    runOnJS: true,
    onActivate: (e) => onDrag(true, e.absoluteY),
    onUpdate: (e) => {
      tx.value = e.translationX;
      ty.value = e.translationY;
      onDrag(true, e.absoluteY);
    },
    onDeactivate: (e) => {
      const x = Math.min(0.98, Math.max(0.02, item.x + e.translationX / frame.w));
      const y = Math.min(0.98, Math.max(0.02, item.y + e.translationY / frame.h));
      tx.value = 0;
      ty.value = 0;
      onMove(x, y, sc.value);
      onDrop(e.absoluteY);
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onUpdate: (e) => {
      sc.value = Math.min(4, Math.max(0.4, base.current * e.scale));
    },
    onDeactivate: () => {
      base.current = sc.value;
      onMove(item.x, item.y, sc.value);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: onTap });
  const gesture = useExclusiveGestures(useSimultaneousGestures(pan, pinch), tap);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: "-50%" }, { translateY: "-50%" }, { translateX: tx.value }, { translateY: ty.value }, { scale: sc.value }],
  }));

  if (hidden) return null;
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.item, { left: item.x * frame.w, top: item.y * frame.h, maxWidth: frame.w * 0.9 }, style]}>
        <ItemBody item={item} />
      </Animated.View>
    </GestureDetector>
  );
}

function ItemBody({ item }: { item: Item }) {
  if (item.kind === "emoji") return <Text style={{ fontSize: 64, lineHeight: 76 }}>{item.text}</Text>;
  const pillBg = item.kind === "text" ? (isDark(item.color) ? "#FFFFFF" : "rgba(23,21,18,0.82)") : "#FFFFFF";
  return (
    <View style={item.pill ? [styles.pill, { backgroundColor: pillBg }] : undefined}>
      <Text
        style={[
          item.kind === "text" ? styles.storyText : styles.chipText,
          item.kind === "text" && item.font !== undefined && { fontFamily: TEXT_FONTS[item.font] },
          !item.pill && item.kind === "text" && styles.shadow,
        ]}
        color={item.color}
      >
        {item.text}
      </Text>
    </View>
  );
}

/** Writing on the story: big text in the middle, colours along the top, and a pill switch. */
function TextEditor({ item, onDone }: { item: Item; onDone: (it: Item) => void }) {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(item.text);
  const [color, setColor] = useState(item.color);
  const [pill, setPill] = useState(item.pill);
  const done = () => onDone({ ...item, text, color, pill });
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, styles.editor]}>
      <View style={[styles.editorBar, { paddingTop: insets.top + 10 }]}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Text background"
          onPress={() => setPill((p) => !p)}
          style={[styles.aa, pill && { backgroundColor: "#fff" }]}
        >
          <Text style={{ fontFamily: fonts.serif, fontSize: 18 }} color={pill ? "#171512" : "#fff"}>
            Aa
          </Text>
        </PressableScale>
        <View style={{ flex: 1 }} />
        <PressableScale accessibilityRole="button" onPress={done} hitSlop={10}>
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 16 }} color="#fff">
            Done
          </Text>
        </PressableScale>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.editorBody}>
        <View style={pill ? [styles.pill, { backgroundColor: isDark(color) ? "#FFFFFF" : "rgba(23,21,18,0.82)" }] : undefined}>
          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            multiline
            placeholder="Type something"
            placeholderTextColor="rgba(255,255,255,0.55)"
            selectionColor={color}
            style={[styles.storyText, styles.editorInput, { color }]}
          />
        </View>
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.colours}
        >
          {COLOURS.map((c) => (
            <PressableScale
              key={c}
              accessibilityRole="radio"
              accessibilityState={{ selected: c === color }}
              scaleTo={0.85}
              onPress={() => {
                setColor(c);
              }}
              style={[
                styles.colourDot,
                { backgroundColor: c, borderColor: c === color ? "#fff" : "rgba(255,255,255,0.4)", borderWidth: c === color ? 3 : 1.5 },
              ]}
            />
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </Animated.View>
  );
}

/** The poll on the story, as people will see it; drag to place it, tap to change it. */
function PollSticker({
  poll,
  frame,
  onMove,
  onTap,
}: {
  poll: Poll;
  frame: { w: number; h: number };
  onMove: (x: number, y: number) => void;
  onTap: () => void;
}) {
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const pan = usePanGesture({
    runOnJS: true,
    onUpdate: (e) => {
      tx.value = e.translationX;
      ty.value = e.translationY;
    },
    onDeactivate: (e) => {
      onMove(
        Math.min(0.85, Math.max(0.15, poll.x + e.translationX / frame.w)),
        Math.min(0.9, Math.max(0.1, poll.y + e.translationY / frame.h))
      );
      tx.value = withSpring(0, spring.snappy);
      ty.value = withSpring(0, spring.snappy);
    },
  });
  const tap = useTapGesture({ runOnJS: true, onActivate: onTap });
  const gesture = useExclusiveGestures(pan, tap);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: "-50%" }, { translateY: "-50%" }, { translateX: tx.value }, { translateY: ty.value }],
  }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.pollCard, { left: poll.x * frame.w, top: poll.y * frame.h, width: frame.w * 0.68 }, style]}>
        <Text style={styles.pollQ} color="#171512">
          {poll.question}
        </Text>
        {poll.options.map((o, i) => (
          <View key={i} style={styles.pollOpt}>
            <Text style={{ fontFamily: fonts.sansMedium, fontSize: 14 }} color="#171512" numberOfLines={1}>
              {o}
            </Text>
          </View>
        ))}
      </Animated.View>
    </GestureDetector>
  );
}

function MentionSheet({
  open,
  me,
  onClose,
  onPick,
}: {
  open: boolean;
  me: string;
  onClose: () => void;
  onPick: (f: { id: string; full_name: string | null }) => void;
}) {
  const friends = useFriends(me, open);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (friends.data ?? []).filter((f) => !t || f.full_name?.toLowerCase().includes(t));
  }, [friends.data, q]);
  return (
    <Sheet open={open} onClose={onClose} height={0.6}>
      <View style={{ paddingHorizontal: 18, gap: 10, flex: 1 }}>
        <Text variant="sectionTitle">Mention a friend</Text>
        <TextInput value={q} onChangeText={setQ} placeholder="Search friends" placeholderTextColor="#8a8580" style={styles.search} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          {shown.length === 0 ? (
            <Text variant="second" tone="muted" style={{ paddingVertical: 14 }}>
              {friends.isLoading ? "Loading your friends…" : "No friends to show."}
            </Text>
          ) : (
            shown.map((f) => (
              <PressableScale key={f.id} scaleTo={0.98} onPress={() => onPick(f)} style={styles.friendRow}>
                <Avatar uri={f.avatar_url} name={f.full_name} size={38} />
                <Text variant="name" numberOfLines={1} style={{ flex: 1 }}>
                  {f.full_name ?? "Ember user"}
                </Text>
              </PressableScale>
            ))
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

function PollSheet({
  open,
  poll,
  onClose,
  onSave,
}: {
  open: boolean;
  poll: Poll | null;
  onClose: () => void;
  onSave: (p: Poll | null) => void;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["Yes", "No"]);
  useEffect(() => {
    if (!open) return;
    setQuestion(poll?.question ?? "");
    setOptions(poll?.options ?? ["Yes", "No"]);
  }, [open, poll]);
  const valid = question.trim() && options.filter((o) => o.trim()).length >= 2;
  return (
    <Sheet open={open} onClose={onClose} height={0.62}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 18, gap: 10, paddingBottom: 30 }}>
        <Text variant="sectionTitle">Poll</Text>
        <TextInput
          value={question}
          onChangeText={setQuestion}
          placeholder="Ask a question"
          placeholderTextColor="#8a8580"
          maxLength={120}
          style={styles.search}
        />
        {options.map((o, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TextInput
              value={o}
              onChangeText={(v) => setOptions((cur) => cur.map((x, j) => (j === i ? v : x)))}
              placeholder={`Choice ${i + 1}`}
              placeholderTextColor="#8a8580"
              maxLength={40}
              style={[styles.search, { flex: 1 }]}
            />
            {options.length > 2 && (
              <PressableScale
                hitSlop={8}
                accessibilityLabel="Remove choice"
                onPress={() => setOptions((cur) => cur.filter((_, j) => j !== i))}
              >
                <Icon name="X" size={16} color="#8a8580" />
              </PressableScale>
            )}
          </View>
        ))}
        {options.length < 4 && (
          <PressableScale onPress={() => setOptions((cur) => [...cur, ""])} style={{ paddingVertical: 6 }}>
            <Text variant="chip" tone="primary">
              Add a choice
            </Text>
          </PressableScale>
        )}
        <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
          {poll && (
            <PressableScale onPress={() => onSave(null)} style={[styles.sheetBtn, { backgroundColor: "rgba(127,127,127,0.15)" }]}>
              <Text variant="button">Remove poll</Text>
            </PressableScale>
          )}
          <PressableScale
            disabled={!valid}
            onPress={() =>
              onSave({
                question: question.trim(),
                options: options
                  .map((o) => o.trim())
                  .filter(Boolean)
                  .slice(0, 4),
                x: poll?.x ?? 0.5,
                y: poll?.y ?? 0.62,
              })
            }
            style={[styles.sheetBtn, { flex: 1, backgroundColor: valid ? "#171512" : "rgba(127,127,127,0.25)" }]}
          >
            <Text variant="button" color="#fff">
              {poll ? "Update poll" : "Add poll"}
            </Text>
          </PressableScale>
        </View>
      </ScrollView>
    </Sheet>
  );
}

function Tool({ icon, label, onPress, fallback }: { icon: IconName | "Type"; label: string; onPress: () => void; fallback?: IconName }) {
  const name = (icon === "Type" ? (fallback ?? "Edit") : icon) as IconName;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={0.88}
      onPress={() => {
        onPress();
      }}
      style={styles.tool}
    >
      {icon === "Type" ? (
        <Text style={{ fontFamily: fonts.serif, fontSize: 20 }} color="#fff">
          Aa
        </Text>
      ) : (
        <Icon name={name} size={22} color="#fff" />
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  canvas: { borderRadius: 18, overflow: "hidden", backgroundColor: "#111" },
  topBar: { position: "absolute", left: 12 },
  side: { position: "absolute", right: 12, gap: 10, alignItems: "center", justifyContent: "center" },
  textTop: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  doneBtn: {
    height: 38,
    paddingHorizontal: 18,
    borderRadius: 999,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  textBody: { flex: 1, justifyContent: "center", paddingHorizontal: 28 },
  textStartInput: { color: "#fff", textAlign: "center", padding: 0 },
  textBottom: { flexDirection: "row", paddingHorizontal: 18 },
  bgDot: { width: 34, height: 34, borderRadius: 17, borderWidth: 2.5, borderColor: "#fff", overflow: "hidden" },
  hint: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 4 },
  hintText: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 34 },
  tool: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, gap: 10 },
  bottomRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  mediaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  mediaLabel: { fontFamily: fonts.sansMedium, fontSize: 14 },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 42,
    paddingLeft: 16,
    paddingRight: 10,
    borderRadius: 999,
    backgroundColor: "#fff",
  },
  caption: {
    height: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    backgroundColor: "rgba(255,255,255,0.12)",
    color: "#fff",
    fontFamily: fonts.sans,
    fontSize: 15,
  },
  item: { position: "absolute", alignItems: "center" },
  pill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 },
  storyText: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 37, textAlign: "center" },
  chipText: { fontFamily: fonts.sansSemiBold, fontSize: 18, lineHeight: 23 },
  shadow: { textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 8 },
  bin: {
    position: "absolute",
    bottom: 24,
    alignSelf: "center",
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.7)",
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  binOn: { backgroundColor: "#fff", transform: [{ scale: 1.15 }] },
  editor: { backgroundColor: "rgba(0,0,0,0.55)" },
  editorBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  aa: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  editorBody: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  editorInput: { minWidth: 120, maxWidth: "100%" },
  colours: { gap: 12, paddingVertical: 18, paddingHorizontal: 4 },
  colourDot: { width: 30, height: 30, borderRadius: 15 },
  stickerGrid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, paddingBottom: 24, gap: 4 },
  emojiCell: { width: "15.5%", aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  timeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingHorizontal: 14,
    margin: 6,
    borderRadius: 12,
    backgroundColor: "#fff",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.15)",
  },
  pollCard: { position: "absolute", backgroundColor: "#fff", borderRadius: 18, padding: 12, gap: 6 },
  pollQ: { fontFamily: fonts.sansSemiBold, fontSize: 16, textAlign: "center", marginBottom: 2 },
  pollOpt: { height: 38, borderRadius: 12, backgroundColor: "rgba(23,21,18,0.06)", justifyContent: "center", paddingHorizontal: 12 },
  search: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: "rgba(127,127,127,0.12)",
    fontFamily: fonts.sans,
    fontSize: 15,
    color: "#888",
  },
  friendRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  sheetBtn: { height: 46, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
});
