import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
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
import { POST_BACKGROUNDS } from "@shared/post-backgrounds";
import { compressVideo, trimVideo } from "../../modules/ember-media";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { gradientOf } from "@/lib/gradients";
import { haptic } from "@/lib/haptics";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { useFriends } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { addStory, storiesKey, type StoryOverlay } from "@/lib/stories";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

type Kind = "text" | "emoji" | "mention" | "time";
type Item = { id: string; kind: Kind; text: string; color: string; pill: boolean; x: number; y: number; scale: number; userId?: string };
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

  // Opens on a fresh line of text, like the big apps' "Create" mode.
  useEffect(() => {
    newText();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function newText() {
    setEditing({ id: `t${Date.now()}`, kind: "text", text: "", color: "#FFFFFF", pill: false, x: 0.5, y: 0.42, scale: 1 });
  }
  const add = (it: Omit<Item, "id" | "x" | "y" | "scale">) => {
    haptic.light();
    setItems((cur) => [...cur, { ...it, id: `i${Date.now()}`, x: 0.5, y: 0.4 + (cur.length % 4) * 0.06, scale: 1 }]);
  };
  const update = (id: string, patch: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const pickMedia = async (kind: "images" | "videos") => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: [kind], quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    haptic.light();
    setMedia({
      type: kind === "videos" ? "video" : "image",
      uri: a.uri,
      mime: a.mimeType ?? (kind === "videos" ? "video/mp4" : "image/jpeg"),
      width: a.width,
      height: a.height,
      duration: (a.duration ?? 0) / 1000,
    });
    // A video can't carry drawn text; its words go in the caption instead.
    if (kind === "videos") {
      const words = items.filter((i) => i.kind === "text").map((i) => i.text);
      if (words.length && !caption) setCaption(words.join(" "));
      setItems([]);
    }
  };

  const share = async () => {
    if (posting) return;
    const hasSomething = media || items.length > 0 || poll;
    if (!hasSomething) return toast.show("Add some words, a photo or a video first.");
    setPosting(true);
    haptic.light();
    try {
      const overlay: StoryOverlay = {};
      if (poll) overlay.poll = { question: poll.question, options: poll.options, x: poll.x, y: poll.y };
      const mentions = items.filter((i) => i.kind === "mention" && i.userId);
      if (mentions.length) overlay.mentions = mentions.map((m) => ({ id: m.userId!, name: m.text.replace(/^@/, ""), x: m.x, y: m.y }));
      const hasOverlay = !!(overlay.poll || overlay.mentions?.length);

      if (video && media) {
        const tooLong = media.duration > STORY_VIDEO_MAX + 0.5;
        const cut = tooLong ? await trimVideo(media.uri, 0, STORY_VIDEO_MAX * 1000) : media.uri;
        const file = await compressVideo(cut);
        const url = await uploadMedia("post-videos", file, file !== media.uri ? "video/mp4" : media.mime);
        await addStory(me, url, "video", { caption, overlay: hasOverlay ? overlay : null });
      } else {
        // The picture as you see it (the poll stays live on top, so it's left out of the picture).
        setCapturing(true);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const shot = await captureRef(canvas as never, { format: "jpg", quality: 0.9, width: 1080, height: 1920, result: "tmpfile" });
        setCapturing(false);
        const p = await preparePhoto(shot, 1080, 1920, 1920);
        const url = await uploadMedia("post-images", p.uri, "image/webp");
        await addStory(me, url, "image", { caption, overlay: hasOverlay ? overlay : null });
      }
      haptic.success();
      playSound("posted");
      qc.invalidateQueries({ queryKey: storiesKey(me) });
      toast.show("Your story is up for 24 hours");
      router.back();
    } catch (e) {
      setCapturing(false);
      setPosting(false);
      toast.show(friendlyError(e), "error");
    }
  };

  const binHit = (absY: number) => absY > insets.top + canvasH - 110;

  return (
    <View style={styles.root}>
      <View style={{ paddingTop: insets.top, alignItems: "center" }}>
        <View ref={canvas} collapsable={false} style={[styles.canvas, { width: canvasW, height: canvasH }]}>
          {media?.type === "image" ? (
            <>
              <Image source={{ uri: media.uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]} />
              <Image source={{ uri: media.uri }} style={StyleSheet.absoluteFill} contentFit="contain" />
            </>
          ) : video ? (
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />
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

          {/* Tap the empty canvas to write. */}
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
                  if (over) haptic.tick();
                }
              }}
              onDrop={(absY) => {
                setDragging(false);
                setOverBin(false);
                if (binHit(absY)) {
                  haptic.light();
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
            <BackButton glass />
          </View>
          <View style={[styles.side, { top: insets.top + 8 }]}>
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
            <PressableScale accessibilityRole="button" scaleTo={0.94} onPress={() => pickMedia("images")} style={styles.mediaBtn}>
              <Icon name="Images" size={20} color="#fff" />
              <Text style={styles.mediaLabel} color="#fff">
                Photo
              </Text>
            </PressableScale>
            <PressableScale accessibilityRole="button" scaleTo={0.94} onPress={() => pickMedia("videos")} style={styles.mediaBtn}>
              <Icon name="Video" size={20} color="#fff" />
              <Text style={styles.mediaLabel} color="#fff">
                Video
              </Text>
            </PressableScale>
            <View style={{ flex: 1 }} />
            <PressableScale accessibilityRole="button" scaleTo={0.94} onPress={share} disabled={posting} style={styles.shareBtn}>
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
        style={[item.kind === "text" ? styles.storyText : styles.chipText, !item.pill && item.kind === "text" && styles.shadow]}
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
                haptic.tick();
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
        haptic.tick();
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
  side: { position: "absolute", right: 12, gap: 10, alignItems: "center" },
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
