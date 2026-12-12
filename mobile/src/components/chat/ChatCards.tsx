/**
 * Cards inside a chat bubble: the story a message replies to ("Ada • Story" with a picture of it,
 * as on WhatsApp), and an Ember post, reel or Watch video someone sent.
 */
import { Image } from "expo-image";
import { router } from "expo-router";
import { Linking, StyleSheet, View } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { smallPhoto } from "@shared/photo-sizes";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { VideoFrame } from "@/components/video/VideoFrame";
import { openShared, useSharedPreview, type SharedRef } from "@/lib/shared-links";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

/** Opens the story a reply was about, if it's still up. Its owner is who the reply was sent to. */
export async function openRepliedStory(ownerId: string, media: string, toast: ReturnType<typeof useToast>) {
  const { data } = await supabase
    .from("stories")
    .select("id, media_url")
    .eq("user_id", ownerId)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  const hit = (data ?? []).find((s) => s.media_url.split("#")[0] === media);
  if (!hit) return toast.show("Story no longer available");
  router.push({ pathname: "/story/[userId]", params: { userId: ownerId, storyId: hit.id } });
}

export function StoryQuote({
  who,
  image,
  video,
  mine,
  onPress,
  onHold,
}: {
  /** "You" or the story owner's name. */
  who: string;
  image: string | null;
  video: boolean;
  mine: boolean;
  onPress: () => void;
  /** Holding the card opens the message's hold menu, as holding the bubble does. */
  onHold?: () => void;
}) {
  const { colors } = useTheme();
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`${who}'s story. Open it`}
      onPress={onPress}
      onLongPress={onHold}
      delayLongPress={320}
      style={[styles.quote, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}
    >
      <View style={[styles.bar, { backgroundColor: mine ? "rgba(255,255,255,0.85)" : colors.primary }]} />
      <View style={styles.quoteText}>
        <Text style={styles.who} color={mine ? "#fff" : colors.primary} numberOfLines={1}>
          {who} · Story
        </Text>
        <View style={styles.kind}>
          <Icon name={video ? "Video" : "Image"} size={14} color={sub} />
          <Text variant="second" color={sub}>
            {video ? "Video" : "Photo"}
          </Text>
        </View>
      </View>
      {!!image && (
        <View style={styles.thumb}>
          {video ? (
            <VideoFrame url={image} />
          ) : (
            <Image source={{ uri: smallPhoto(image) }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
          )}
        </View>
      )}
    </PressableScale>
  );
}

/** A message's quote of the message it answers: who wrote it, then the words. */
export function MessageQuote({ who, text, mine }: { who: string; text: string; mine: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.quote, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}>
      <View style={[styles.bar, { backgroundColor: mine ? "rgba(255,255,255,0.85)" : colors.primary }]} />
      <View style={styles.quoteText}>
        <Text style={styles.who} color={mine ? "#fff" : colors.primary} numberOfLines={1}>
          {who}
        </Text>
        <Text variant="second" color={mine ? "rgba(255,255,255,0.75)" : colors.mutedForeground} numberOfLines={2}>
          {text}
        </Text>
      </View>
    </View>
  );
}

/** A document sent in a chat (messages.file, the same as the web sends). */
export type ChatFile = { url: string; name: string; size: number; type: string };
export function readFile(v: unknown): ChatFile | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.url !== "string" || !o.url) return null;
  return { url: o.url, name: String(o.name ?? "File").slice(0, 200), size: Number(o.size) || 0, type: String(o.type ?? "") };
}
const sizeOf = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const kindOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toUpperCase().slice(0, 5) : "FILE");

/** Downloads the file to the phone once, then opens it in an app that reads it (as WhatsApp does). */
async function openFile(f: ChatFile, toast: ReturnType<typeof useToast>) {
  try {
    let local = f.url;
    if (/^https?:/.test(f.url)) {
      const safe = f.name.replace(/[^\w.\- ]+/g, "_").slice(-80) || "file";
      const target = `${FS.cacheDirectory}files/${f.url.split("/").pop()?.split(/[?#]/)[0] ?? Date.now()}-${safe}`;
      await FS.makeDirectoryAsync(`${FS.cacheDirectory}files/`, { intermediates: true }).catch(() => {});
      const have = await FS.getInfoAsync(target);
      if (!have.exists) {
        toast.show("Opening…");
        await FS.downloadAsync(f.url, target);
      }
      local = target;
    }
    const uri = await FS.getContentUriAsync(local);
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: uri, flags: 1, type: f.type || undefined });
  } catch {
    // No app on the phone reads this kind of file: the browser can still download it.
    if (/^https?:/.test(f.url)) Linking.openURL(f.url).catch(() => toast.show("No app on your phone can open this file.", "error"));
    else toast.show("No app on your phone can open this file.", "error");
  }
}

export function FileCard({ file, mine, onHold }: { file: ChatFile; mine: boolean; onHold?: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`Open ${file.name}`}
      onPress={() => openFile(file, toast)}
      onLongPress={onHold}
      delayLongPress={320}
      style={[styles.file, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}
    >
      <View style={[styles.fileIcon, { backgroundColor: mine ? "rgba(255,255,255,0.16)" : colors.secondary }]}>
        <Icon name="FileText" size={22} color={fg} />
      </View>
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={styles.who} color={fg} numberOfLines={2}>
          {file.name}
        </Text>
        <Text variant="second" color={sub} style={{ fontSize: 12 }}>
          {[kindOf(file.name), file.size ? sizeOf(file.size) : null].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </PressableScale>
  );
}

const LABEL = { post: "Post", reel: "Reel", watch: "Watch video" } as const;

export function SharedCard({ item, mine, onHold }: { item: SharedRef; mine: boolean; onHold?: () => void }) {
  const { colors } = useTheme();
  const q = useSharedPreview(item);
  const p = q.data;
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel={`Open the ${LABEL[item.kind].toLowerCase()}`}
      onPress={() => openShared(item)}
      onLongPress={onHold}
      delayLongPress={320}
      style={[styles.shared, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}
    >
      {(p?.thumb || p?.videoUrl) && (
        <View style={styles.sharedPic}>
          {p.thumb ? (
            <Image source={{ uri: smallPhoto(p.thumb) }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
          ) : (
            <VideoFrame url={p.videoUrl} />
          )}
          {!p.thumb && (
            <View style={styles.play}>
              <Icon name="Play" size={18} color="#fff" solid />
            </View>
          )}
        </View>
      )}
      <View style={{ padding: 10, gap: 2 }}>
        <Text style={styles.who} color={fg} numberOfLines={1}>
          {q.isLoading ? " " : p ? p.author : "Not available"}
        </Text>
        {!!p?.text && (
          <Text variant="second" color={sub} numberOfLines={2}>
            {p.text}
          </Text>
        )}
        {!q.isLoading && !p && (
          <Text variant="second" color={sub}>
            It may have been deleted, or you can't see it.
          </Text>
        )}
        <Text style={styles.label} color={sub}>
          {LABEL[item.kind]} on Ember
        </Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  quote: { flexDirection: "row", alignSelf: "stretch", minWidth: 190, borderRadius: 12, overflow: "hidden", marginBottom: 6, minHeight: 52 },
  bar: { width: 4 },
  quoteText: { flexGrow: 1, flexShrink: 1, paddingHorizontal: 10, paddingVertical: 7, gap: 2, justifyContent: "center" },
  who: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
  kind: { flexDirection: "row", alignItems: "center", gap: 5 },
  thumb: { width: 52, backgroundColor: "rgba(0,0,0,0.3)" },
  shared: { borderRadius: 14, overflow: "hidden", marginBottom: 6, width: 240 },
  sharedPic: { width: "100%", height: 150, backgroundColor: "rgba(0,0,0,0.3)" },
  play: {
    position: "absolute",
    alignSelf: "center",
    top: 55,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontFamily: fonts.sansMedium, fontSize: 12, marginTop: 4 },
  file: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 14, marginBottom: 6, minWidth: 220, maxWidth: 280 },
  fileIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
