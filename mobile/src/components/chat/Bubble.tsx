import { smallPhoto } from "@shared/photo-sizes";
import { Image } from "expo-image";
import { memo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { viewOnceKind, type Message } from "@/lib/chats";
import { haptic } from "@/lib/haptics";
import { isGiphyMedia } from "@/lib/gifs";
import { isGiphySticker, stickerName, stickerOf, stickerSource } from "@/lib/stickers";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { spring } from "@/theme/tokens";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";
import { ChatVideo } from "./ChatVideo";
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
};

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");

/**
 * A chat bubble: yours in ink on the right, theirs on paper-grey on the left, grouped by sender
 * with a tail only on the last of a run. Swipe it right to reply (a tick at the threshold);
 * hold it for reactions and actions. A sent bubble grows out of the composer and settles.
 */
export const Bubble = memo(function Bubble({ m, mine, last, first, quoted, onLongPress, onReply, onRetry, onOpenMedia, onOpenOnce }: Props) {
  const { colors } = useTheme();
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

  const bg = mine ? colors.chatSent : colors.chatSurface;
  const fg = mine ? "hsl(39, 28%, 94%)" : colors.foreground;
  const once = m.deleted_at ? null : viewOnceKind(m);
  const isVoice = !once && !!m.image_url && (m.content.startsWith("🎤") || /\.(webm|m4a|ogg|mp3|aac|mp4a)(\?|#|$)/i.test(m.image_url));
  const sticker = !m.deleted_at ? stickerOf(m.content) : null;
  const giphySticker = !m.deleted_at && isGiphySticker(m.content) && isGiphyMedia(m.image_url) ? m.image_url : null;
  const bare = !!(sticker || giphySticker);
  const media = m.image_url && !isVoice && !m.deleted_at && !bare ? m.image_url : null;
  const video = !!media && (m.content.trim() === "🎥 Video" || /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(media));
  const photo = media && !video ? media : null;
  // "GIF" and the other stand-ins for a picture aren't shown as words under it.
  const words = media && PLACEHOLDERS.includes(m.content.trim()) ? "" : m.content;
  const r = 20;
  const shape = mine
    ? { borderTopRightRadius: first ? r : 6, borderBottomRightRadius: last ? 6 : 6, borderTopLeftRadius: r, borderBottomLeftRadius: r }
    : { borderTopLeftRadius: first ? r : 6, borderBottomLeftRadius: last ? 6 : 6, borderTopRightRadius: r, borderBottomRightRadius: r };
  if (last) Object.assign(shape, mine ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 });

  return (
    <View style={[styles.line, { justifyContent: mine ? "flex-end" : "flex-start", marginBottom: last ? 8 : 2 }]}>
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
              onLongPress(m);
            }}
            onPress={
              m._failed && onRetry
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
                padding: bare ? 0 : media && !words.trim() ? 3 : undefined,
              },
            ]}
          >
            {quoted && !m.deleted_at && (
              <View
                style={[
                  styles.quote,
                  { borderColor: colors.primary, backgroundColor: mine ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.04)" },
                ]}
              >
                <Text variant="second" color={mine ? "rgba(255,255,255,0.75)" : colors.mutedForeground} numberOfLines={2}>
                  {quoted.deleted_at ? "Deleted message" : quoted.content || "Photo"}
                </Text>
              </View>
            )}
            {sticker && (
              <Image
                source={stickerSource(sticker)}
                style={styles.sticker}
                contentFit="contain"
                accessibilityLabel={stickerName(sticker)}
              />
            )}
            {giphySticker && <Image source={{ uri: giphySticker }} style={styles.sticker} contentFit="contain" autoplay />}
            {photo && <ChatPhoto uri={photo} />}
            {video && <ChatVideo uri={media!} onOpen={onOpenMedia ? () => onOpenMedia({ uri: media!, video: true }) : undefined} />}
            {once ? (
              <OnceRow kind={once} mine={mine} opened={!!m.view_once_opened_at} fg={fg} />
            ) : m.deleted_at ? (
              <Text variant="body" tone="muted" style={{ fontStyle: "italic", fontSize: 14 }}>
                {mine ? "You deleted this message" : "This message was deleted"}
              </Text>
            ) : isVoice ? (
              <VoicePlayer uri={m.image_url!} content={m.content} fg={fg} />
            ) : bare ? null : words.trim() ? (
              <Text
                variant="body"
                color={fg}
                selectable
                style={photo ? { paddingHorizontal: 9, paddingTop: 6, paddingBottom: 2 } : undefined}
              >
                {words}
              </Text>
            ) : null}
            {last && (
              <View style={[styles.meta, media && !words.trim() ? styles.metaOver : null]}>
                {m.edited && !m.deleted_at && (
                  <Text style={styles.metaText} color={mine ? "rgba(255,255,255,0.6)" : colors.mutedForeground}>
                    edited
                  </Text>
                )}
                <Text
                  style={styles.metaText}
                  color={mine || (photo && !m.content.trim()) ? "rgba(255,255,255,0.7)" : colors.mutedForeground}
                >
                  {m._failed ? "Not sent · tap to retry" : m._local ? "Sending…" : time(m.created_at)}
                </Text>
                {mine && !m._local && !m.deleted_at && <Ticks read={!!m.read} delivered={!!m.delivered_at} light />}
              </View>
            )}
          </PressableScale>
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

/** A photo in a chat at its own shape (between 3:5 tall and 16:10 wide), as on WhatsApp. */
const shapes = new Map<string, number>();
function ChatPhoto({ uri }: { uri: string }) {
  const [ratio, setRatio] = useState(() => shapes.get(uri) ?? 0.88);
  return (
    <Image
      source={{ uri: smallPhoto(uri) }}
      style={{ width: 230, height: Math.round(230 / ratio), borderRadius: 16 }}
      contentFit="cover"
      transition={160}
      cachePolicy="memory-disk"
      onLoad={(e) => {
        const { width, height } = e.source;
        if (!width || !height) return;
        const r = Math.min(1.6, Math.max(0.6, width / height));
        shapes.set(uri, r);
        setRatio(r);
      }}
    />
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
  metaText: { fontFamily: "Figtree-Medium", fontSize: 11, lineHeight: 14 },
});
