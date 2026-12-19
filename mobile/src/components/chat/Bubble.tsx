import { smallPhoto } from "@shared/photo-sizes";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { memo, useState, type ReactNode } from "react";
import { Dimensions, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { storyReplyOf } from "@shared/story-reply";
import { viewOnceKind, type Message } from "@/lib/chats";
import { faceEmoji, type Reaction } from "@/lib/message-actions";
import { sharedOf } from "@/lib/shared-links";
import { haptic } from "@/lib/haptics";
import { loadPhoto, useHoldPhoto } from "@/lib/data-saver";
import { isGiphyMedia } from "@/lib/gifs";
import { isGiphySticker, stickerName, stickerOf, stickerSource } from "@/lib/stickers";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";
import { useToast } from "../Toast";
import { ChatVideo } from "./ChatVideo";
import { contactOf, liveOf, locationOf, readPoll } from "@/lib/message-votes";
import { useUserId } from "@/lib/session";
import {
  ContactCard,
  FileCard,
  LiveLocationCard,
  LocationCard,
  MessageQuote,
  PollCard,
  openRepliedStory,
  readFile,
  SharedCard,
  StoryQuote,
} from "./ChatCards";
import { Ticks } from "./Ticks";
import { VoicePlayer } from "./VoicePlayer";

type Props = {
  m: Message;
  mine: boolean;
  /** Last of a run from the same person: it gets the tail and the time. */
  last: boolean;
  first: boolean;
  quoted?: Message | null;
  onLongPress: (m: Message) => void;
  onReply: (m: Message) => void;
  onRetry?: (m: Message) => void;
  /** A tap on a photo or video: open it full screen. */
  onOpenMedia?: (v: { uri: string; video: boolean }) => void;
  /** A tap on a view-once message you received. */
  onOpenOnce?: (m: Message) => void;
  /** Photos and videos sent together, oldest first; `m` is the last of them and carries the caption and time. */
  album?: Message[];
  /** The chat's theme colour, for your own bubbles. */
  tint?: string | null;
  /** The other person's name (or nickname), for quotes: "Ada · Story". */
  otherName?: string;
  /** Faces on this message; a tap on them ("") takes your own face off. */
  reactions?: Reaction[];
  onReact?: (m: Message, type: string) => void;
  starred?: boolean;
  pinned?: boolean;
  /** Choosing several messages: a tap picks this one. */
  selecting?: boolean;
  selected?: boolean;
  onSelect?: (m: Message) => void;
};

/** Chat photos are at most about two thirds of the screen wide, as on WhatsApp. */
const PHOTO_W = Math.round(Math.min(264, Dimensions.get("window").width * 0.68));
/** The thin frame of bubble colour around a photo. */
const FRAME = 3;

const isVideoMsg = (m: Message) => m.content.trim() === "🎥 Video" || /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(m.image_url ?? "");

/**
 * Whether a message can join an album: a plain photo or video (no view once, voice, sticker or
 * reply), with no words, or with a caption only when it ends the album.
 */
export function albumable(m: Message, last: boolean) {
  if (!m.image_url || m.deleted_at || viewOnceKind(m)) return false;
  if (m.content.startsWith("🎤") || /\.(webm|m4a|ogg|mp3|aac|mp4a)(\?|#|$)/i.test(m.image_url)) return false;
  if (stickerOf(m.content) || isGiphySticker(m.content)) return false;
  const words = PLACEHOLDERS.includes(m.content.trim()) ? "" : m.content.trim();
  return !words || last;
}

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/**
 * A chat bubble: yours in ink on the right, theirs on paper-grey on the left, grouped by sender
 * with a tail only on the last of a run. Swipe it right to reply (a tick at the threshold);
 * hold it for reactions and actions. A sent bubble grows out of the composer and settles.
 */
export const Bubble = memo(function Bubble({
  m,
  mine,
  last,
  first,
  quoted,
  onLongPress,
  onReply,
  onRetry,
  onOpenMedia,
  onOpenOnce,
  album,
  tint,
  otherName = "Them",
  reactions,
  onReact,
  starred,
  pinned,
  selecting,
  selected,
  onSelect,
}: Props) {
  const { colors } = useTheme();
  const toast = useToast();
  const x = useSharedValue(0);
  const crossed = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-1000, 14],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      "worklet";
      const t = Math.max(0, e.translationX);
      x.value = t < 64 ? t : 64 + (t - 64) * 0.25;
      if (t > 64 && !crossed.value) {
        crossed.value = 1;
      } else if (t <= 64) crossed.value = 0;
    },
    onDeactivate: () => {
      "worklet";
      if (crossed.value) scheduleOnRN(onReply, m);
      crossed.value = 0;
      x.value = withSpring(0, spring.snappy);
    },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const hint = useAnimatedStyle(() => ({
    opacity: Math.min(1, x.value / 64),
    transform: [{ scale: 0.6 + Math.min(1, x.value / 64) * 0.4 }],
  }));

  const bg = mine ? (tint ?? colors.chatSent) : colors.chatSurface;
  const fg = mine ? "hsl(39, 28%, 94%)" : colors.foreground;
  const once = m.deleted_at ? null : viewOnceKind(m);
  const isVoice = !once && !!m.image_url && (m.content.startsWith("🎤") || /\.(webm|m4a|ogg|mp3|aac|mp4a)(\?|#|$)/i.test(m.image_url));
  // A reply or face sent from a story, and an Ember post, reel or video shared here.
  const story = !m.deleted_at ? storyReplyOf(m) : null;
  const shared = !m.deleted_at && !story ? sharedOf(m.content) : null;
  const me = useUserId() ?? "";
  const doc = !m.deleted_at ? readFile(m.file) : null;
  const poll = !m.deleted_at ? readPoll(m.poll) : null;
  const live = !m.deleted_at ? liveOf(m.content) : null;
  const place = !m.deleted_at && !live ? locationOf(m.content) : null;
  const person = !m.deleted_at ? contactOf(m.content) : null;
  // Cards inside the bubble (a shared post, a story, a file) open the hold menu too.
  const hold = () => {
    haptic.hold();
    if (selecting) onSelect?.(m);
    else onLongPress(m);
  };
  const sticker = !m.deleted_at ? stickerOf(m.content) : null;
  const giphySticker = !m.deleted_at && isGiphySticker(m.content) && isGiphyMedia(m.image_url) ? m.image_url : null;
  const bare = !!(sticker || giphySticker);
  const grid = album && album.length > 1 && !m.deleted_at ? album : null;
  const media = m.image_url && !isVoice && !m.deleted_at && !bare && !story ? m.image_url : null;
  const video = !grid && !!media && isVideoMsg(m);
  const photo = media && !video && !grid ? media : null;
  // "GIF" and the other stand-ins for a picture aren't shown as words under it.
  const words =
    (doc && m.content.startsWith("📄")) || poll || place || live || person
      ? ""
      : story
        ? story.text
        : shared
          ? shared.note
          : media && PLACEHOLDERS.includes(m.content.trim())
            ? ""
            : m.content;
  // Who wrote the message this one quotes: you, or the other person.
  const quotedMine = quoted ? (quoted.sender_id === m.sender_id) === mine : false;
  const r = 20;
  const shape = mine
    ? { borderTopRightRadius: first ? r : 6, borderBottomRightRadius: last ? 6 : 6, borderTopLeftRadius: r, borderBottomLeftRadius: r }
    : { borderTopLeftRadius: first ? r : 6, borderBottomLeftRadius: last ? 6 : 6, borderTopRightRadius: r, borderBottomRightRadius: r };
  if (last) Object.assign(shape, mine ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 });
  const framed = !!(photo || grid);
  // Inside the frame the photo's corners follow the bubble's, a frame's width tighter.
  const inner = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, Math.max(3, v - FRAME)]));
  const bareMedia = !!media && !words.trim();
  const metaColor = mine || (framed && !words.trim() && !!media) ? "rgba(255,255,255,0.8)" : colors.mutedForeground;
  const meta =
    last || starred || pinned ? (
      <>
        {pinned && <Icon name="Pin" size={11} color={metaColor} />}
        {starred && <Icon name="Star" size={11} color={metaColor} solid />}
        {m.edited && !m.deleted_at && (
          <Text style={styles.metaText} color={mine || (framed && bareMedia) ? "rgba(255,255,255,0.75)" : colors.mutedForeground}>
            edited
          </Text>
        )}
        {last && (
          <Text style={styles.metaText} color={mine || (framed && bareMedia) ? "rgba(255,255,255,0.8)" : colors.mutedForeground}>
            {m._failed ? "Not sent · tap to retry" : m._queued ? "Waiting for connection" : m._local ? "Sending…" : time(m.created_at)}
          </Text>
        )}
        {last && mine && !m._local && !m.deleted_at && <Ticks read={!!m.read} delivered={!!m.delivered_at} light />}
      </>
    ) : null;
  // A photo with no words carries its time on the photo itself, over a soft dark fade.
  const metaOnPhoto =
    framed && bareMedia && meta ? (
      <>
        <LinearGradient colors={["transparent", "rgba(0,0,0,0.45)"]} style={styles.fade} pointerEvents="none" />
        <View style={styles.metaPhoto}>{meta}</View>
      </>
    ) : null;

  return (
    <View
      style={[
        styles.line,
        { justifyContent: mine ? "flex-end" : "flex-start", marginBottom: (last ? 8 : 2) + (reactions?.length ? 14 : 0) },
        selected && { backgroundColor: "hsla(15, 52%, 50%, 0.18)" },
      ]}
    >
      {selecting && (
        <PressableScale
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!selected }}
          onPress={() => onSelect?.(m)}
          style={[StyleSheet.absoluteFill, { zIndex: 2 }]}
        />
      )}
      <Animated.View style={[styles.hint, hint]}>
        <Icon name="Forward" size={18} color={colors.mutedForeground} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        {/* No entrance animation: a message you send shows the instant you tap Send, as on WhatsApp. */}
        <Animated.View style={[{ maxWidth: "80%" }, slide]}>
          <PressableScale
            scaleTo={0.97}
            delayLongPress={320}
            onLongPress={() => {
              haptic.hold();
              if (selecting) onSelect?.(m);
              else onLongPress(m);
            }}
            onPress={
              selecting
                ? () => onSelect?.(m)
                : m._failed && onRetry
                  ? () => onRetry(m)
                  : once && !mine && !m.view_once_opened_at && onOpenOnce
                    ? () => onOpenOnce(m)
                    : photo && onOpenMedia
                      ? () => onOpenMedia({ uri: photo, video: false })
                      : undefined
            }
            style={[
              styles.bubble,
              shape,
              {
                backgroundColor: m.deleted_at || bare ? "transparent" : bg,
                borderWidth: m.deleted_at ? 1 : 0,
                borderColor: colors.border,
                // paddingHorizontal/Vertical win over padding, so all are set: a thin frame round a photo.
                ...(bare
                  ? { paddingHorizontal: 0, paddingVertical: 0 }
                  : media
                    ? { paddingHorizontal: FRAME, paddingTop: FRAME, paddingBottom: words.trim() ? 6 : FRAME }
                    : null),
              },
            ]}
          >
            {m.forwarded && !m.deleted_at && (
              <View style={styles.forwarded}>
                <Icon name="Forward" size={13} color={mine ? "rgba(255,255,255,0.7)" : colors.mutedForeground} />
                <Text style={styles.forwardedText} color={mine ? "rgba(255,255,255,0.7)" : colors.mutedForeground}>
                  Forwarded
                </Text>
              </View>
            )}
            {quoted && !m.deleted_at && (
              <MessageQuote
                who={quotedMine ? "You" : otherName}
                text={
                  quoted.deleted_at
                    ? "Deleted message"
                    : storyReplyOf(quoted)?.text || sharedOf(quoted.content)?.note || quoted.content || "Photo"
                }
                mine={mine}
              />
            )}
            {story && (
              <StoryQuote
                who={mine ? otherName : "You"}
                image={story.image}
                video={story.video}
                mine={mine}
                onPress={() => story.image && openRepliedStory(m.receiver_id, story.image, toast)}
                onHold={hold}
              />
            )}
            {shared && <SharedCard item={shared} mine={mine} onHold={hold} />}
            {doc && <FileCard file={doc} mine={mine} onHold={hold} />}
            {poll && <PollCard messageId={m.id} poll={poll} me={me} mine={mine} onHold={hold} />}
            {place && <LocationCard lat={place.lat} lng={place.lng} mine={mine} onHold={hold} />}
            {live && <LiveLocationCard id={live.id} lat={live.lat} lng={live.lng} mine={mine} onHold={hold} />}
            {person && <ContactCard name={person.name} phone={person.phone} mine={mine} onHold={hold} />}
            {sticker && (
              <Image
                source={stickerSource(sticker)}
                style={styles.sticker}
                contentFit="contain"
                accessibilityLabel={stickerName(sticker)}
              />
            )}
            {giphySticker && <Image source={{ uri: giphySticker }} style={styles.sticker} contentFit="contain" autoplay />}
            {photo && (
              <ChatPhoto uri={photo} radius={inner} mine={mine}>
                {metaOnPhoto}
              </ChatPhoto>
            )}
            {grid && (
              <AlbumGrid items={grid} radius={inner} onOpen={onOpenMedia} onHold={onLongPress} mine={mine}>
                {metaOnPhoto}
              </AlbumGrid>
            )}
            {video && (
              <ChatVideo
                uri={media!}
                mine={mine}
                progressKey={m._local ? media : null}
                onHold={hold}
                onOpen={onOpenMedia ? () => onOpenMedia({ uri: media!, video: true }) : undefined}
              />
            )}
            {once ? (
              <OnceRow kind={once} mine={mine} opened={!!m.view_once_opened_at} fg={fg} />
            ) : m.deleted_at ? (
              <Text variant="body" tone="muted" style={{ fontStyle: "italic", fontSize: 14 }}>
                {mine ? "You deleted this message" : "This message was deleted"}
              </Text>
            ) : isVoice ? (
              <VoicePlayer
                uri={m.image_url!}
                content={m.content}
                fg={fg}
                owner={{ who: mine ? "You" : otherName, chat: mine ? m.receiver_id : m.sender_id }}
              />
            ) : bare ? null : words.trim() ? (
              <LongWords
                words={words}
                fg={fg}
                style={framed ? { paddingHorizontal: 9, paddingTop: 6, paddingBottom: 2 } : undefined}
              />
            ) : null}
            {meta && !metaOnPhoto && (
              <View
                style={[styles.meta, media && !words.trim() ? styles.metaOver : null, framed && words.trim() ? { paddingRight: 8 } : null]}
              >
                {meta}
              </View>
            )}
          </PressableScale>
          {!!reactions?.length && (
            <PressableScale
              scaleTo={0.9}
              accessibilityRole="button"
              accessibilityLabel={`Reactions: ${reactions.map((r) => faceEmoji(r.reaction_type)).join(" ")}`}
              onPress={() => onReact?.(m, "")}
              style={[
                styles.faces,
                { backgroundColor: colors.background, borderColor: colors.border },
                mine ? { right: 10 } : { left: 10 },
              ]}
            >
              <Text style={styles.facesText}>{[...new Set(reactions.map((r) => faceEmoji(r.reaction_type)))].join("")}</Text>
              {reactions.length > 1 && (
                <Text style={styles.facesCount} color={colors.mutedForeground}>
                  {reactions.length}
                </Text>
              )}
            </PressableScale>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

/** A photo in a chat at its own shape (between 4:5 tall and 16:10 wide), as on WhatsApp. */
const shapes = new Map<string, number>();
type Corners = Record<string, number>;
function ChatPhoto({ uri, radius, mine, children }: { uri: string; radius: Corners; mine: boolean; children?: ReactNode }) {
  const [ratio, setRatio] = useState(() => shapes.get(uri) ?? 0.88);
  const hold = useHoldPhoto(uri, mine);
  return (
    <View
      style={[{ width: PHOTO_W, height: Math.round(PHOTO_W / ratio), overflow: "hidden", backgroundColor: "rgba(0,0,0,0.25)" }, radius]}
    >
      {hold ? (
        <TapToLoad uri={uri} />
      ) : (
        <Image
          source={{ uri: smallPhoto(uri) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={160}
          cachePolicy="memory-disk"
          onLoad={(e) => {
            const { width, height } = e.source;
            if (!width || !height) return;
            const r = Math.min(1.6, Math.max(0.8, width / height));
            shapes.set(uri, r);
            setRatio(r);
          }}
        />
      )}
      {children}
    </View>
  );
}

/**
 * Photos and videos sent together, in one bubble: two side by side, three as one wide over two,
 * four or more as a square of four with "+3" on the last. Tap one to open it; hold one for its actions.
 */
function AlbumGrid({
  items,
  radius,
  onOpen,
  onHold,
  mine,
  children,
}: {
  items: Message[];
  radius: Corners;
  onOpen?: (v: { uri: string; video: boolean }) => void;
  onHold: (m: Message) => void;
  mine: boolean;
  children?: ReactNode;
}) {
  const hold = useHoldPhoto(items[0]?.image_url ?? null, mine);
  const half = (PHOTO_W - 2) / 2;
  const shown = items.slice(0, 4);
  const extra = items.length - shown.length;
  const tile = (m: Message, w: number, h: number, plus = 0) => {
    const video = isVideoMsg(m);
    return (
      <PressableScale
        key={m._key ?? m.id}
        scaleTo={0.97}
        delayLongPress={320}
        accessibilityLabel={video ? "Video" : "Photo"}
        onPress={
          hold
            ? () => items.forEach((x) => x.image_url && loadPhoto(x.image_url))
            : onOpen && m.image_url
              ? () => onOpen({ uri: m.image_url!, video })
              : undefined
        }
        onLongPress={() => {
          haptic.hold();
          onHold(m);
        }}
        style={{ width: w, height: h, backgroundColor: "rgba(0,0,0,0.3)" }}
      >
        {!!m.image_url && !hold && (
          <Image
            source={{ uri: video ? m.image_url : smallPhoto(m.image_url) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={160}
            cachePolicy="memory-disk"
          />
        )}
        {video && !plus && (
          <View style={styles.albumPlay}>
            <Icon name="Play" size={18} color="#fff" />
          </View>
        )}
        {m._local && !m._failed && <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.25)" }]} />}
        {plus > 0 && (
          <View style={[StyleSheet.absoluteFill, styles.albumMore]}>
            <Text style={styles.albumMoreText} color="#fff">
              +{plus}
            </Text>
          </View>
        )}
      </PressableScale>
    );
  };
  let body: ReactNode;
  if (shown.length === 2) {
    body = <View style={styles.albumRow}>{shown.map((m) => tile(m, half, Math.round(half * 1.3)))}</View>;
  } else if (shown.length === 3) {
    body = (
      <View style={{ gap: 2 }}>
        {tile(shown[0], PHOTO_W, Math.round(PHOTO_W * 0.6))}
        <View style={styles.albumRow}>{shown.slice(1).map((m) => tile(m, half, Math.round(half * 0.9)))}</View>
      </View>
    );
  } else {
    body = (
      <View style={{ gap: 2 }}>
        <View style={styles.albumRow}>{shown.slice(0, 2).map((m) => tile(m, half, half))}</View>
        <View style={styles.albumRow}>{shown.slice(2).map((m, i) => tile(m, half, half, i === 1 ? extra : 0))}</View>
      </View>
    );
  }
  return (
    <View style={[{ width: PHOTO_W, overflow: "hidden" }, radius]}>
      {body}
      {hold && (
        <View style={[StyleSheet.absoluteFill, styles.load]} pointerEvents="none">
          <View style={styles.loadPill}>
            <Icon name="Download" size={16} color="#fff" />
            <Text style={styles.loadText} color="#fff">
              {items.length} photos · tap to load
            </Text>
          </View>
        </View>
      )}
      {children}
    </View>
  );
}

/** On mobile data with "Photos on Wi-Fi only": a tap downloads it. */
function TapToLoad({ uri }: { uri: string }) {
  return (
    <PressableScale
      scaleTo={0.97}
      accessibilityRole="button"
      accessibilityLabel="Load photo"
      onPress={() => loadPhoto(uri)}
      style={[StyleSheet.absoluteFill, styles.load]}
    >
      <View style={styles.loadPill}>
        <Icon name="Download" size={16} color="#fff" />
        <Text style={styles.loadText} color="#fff">
          Tap to load
        </Text>
      </View>
    </PressableScale>
  );
}

const ONCE_LABEL = { photo: "Photo", video: "Video", voice: "Voice message", text: "Message" } as const;

/** A view-once message, as on WhatsApp: the round "1", what it is, then "Opened" once it has been. */
function OnceRow({ kind, mine, opened, fg }: { kind: keyof typeof ONCE_LABEL; mine: boolean; opened: boolean; fg: string }) {
  return (
    <View style={styles.once}>
      <View style={[styles.onceMark, { borderColor: fg, borderStyle: opened ? "dashed" : "solid", opacity: opened ? 0.7 : 1 }]}>
        <Text style={styles.onceNum} color={fg}>
          1
        </Text>
      </View>
      <View>
        <Text variant="body" color={fg} style={opened ? { fontStyle: "italic", opacity: 0.8 } : { fontFamily: "Figtree-SemiBold" }}>
          {opened ? "Opened" : ONCE_LABEL[kind]}
        </Text>
        {!mine && !opened && (
          <Text style={{ fontSize: 12 }} color={fg}>
            Tap to view once
          </Text>
        )}
      </View>
    </View>
  );
}

const PLACEHOLDERS = ["GIF", "📷 Photo", "🎥 Video", "Sent an image"];

const styles = StyleSheet.create({
  forwarded: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 3, paddingHorizontal: 2 },
  forwardedText: { fontSize: 12, fontFamily: "Figtree-Medium", fontStyle: "italic" },
  faces: {
    position: "absolute",
    bottom: -16,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    height: 24,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  facesText: { fontSize: 13, lineHeight: 17 },
  facesCount: { fontSize: 11, fontFamily: "Figtree-SemiBold" },
  sticker: { width: 132, height: 132 },
  line: { flexDirection: "row", paddingHorizontal: 12 },
  hint: { position: "absolute", left: 18, top: "30%" },
  bubble: { paddingHorizontal: 13, paddingVertical: 8, overflow: "hidden" },
  quote: { borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, marginBottom: 6 },
  photo: { width: 230, height: 260 },
  voice: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 },
  meta: { flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 4, marginTop: 2 },
  metaOver: {
    position: "absolute",
    right: 10,
    bottom: 8,
    backgroundColor: "rgba(0,0,0,0.35)",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  once: { flexDirection: "row", alignItems: "center", gap: 10, minWidth: 150, paddingVertical: 2 },
  onceMark: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceNum: { fontSize: 12, fontFamily: "Figtree-Bold", lineHeight: 14 },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0, height: 44 },
  metaPhoto: { position: "absolute", right: 9, bottom: 6, flexDirection: "row", alignItems: "center", gap: 4 },
  albumRow: { flexDirection: "row", gap: 2 },
  load: { alignItems: "center", justifyContent: "center" },
  loadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  loadText: { fontFamily: "Figtree-SemiBold", fontSize: 13 },
  albumPlay: {
    position: "absolute",
    alignSelf: "center",
    top: "50%",
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  albumMore: { backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  albumMoreText: { fontFamily: "Figtree-SemiBold", fontSize: 24 },
  metaText: { fontFamily: "Figtree-Medium", fontSize: 11, lineHeight: 14 },
});

const LONG = 700;

/** A message's words; a long one shows its start with "Show more", as on WhatsApp. */
function LongWords({ words, fg, style }: { words: string; fg: string; style?: object }) {
  const [open, setOpen] = useState(false);
  const long = words.length > LONG && !open;
  return (
    <Text variant="body" color={fg} selectable style={style}>
      {long ? `${words.slice(0, 600).trimEnd()}… ` : words}
      {long && (
        <Text variant="body" color={fg} style={{ fontWeight: "700" }} onPress={() => setOpen(true)}>
          Show more
        </Text>
      )}
    </Text>
  );
}
