/**
 * Cards inside a chat bubble: the story a message replies to ("Ada • Story" with a picture of it,
 * as on WhatsApp), and an Ember post, reel or Watch video someone sent.
 */
import { Image } from "expo-image";
import { router } from "expo-router";
import { Linking, StyleSheet, View } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { backFromOtherApp, noteLeavingForOtherApp } from "@/lib/resume";
import { smallPhoto } from "@shared/photo-sizes";
import { PressableScale } from "@/components/PressableScale";
import { MapView } from "@/components/MapView";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { VideoFrame } from "@/components/video/VideoFrame";
import { openShared, useSharedPreview, type SharedRef } from "@/lib/shared-links";
import { useMessageVotes, type ChatPoll } from "@/lib/message-votes";
import { supabase } from "@/lib/supabase";
import { openType, safeFileName } from "@/lib/documents";
import { useUploadStage } from "@/lib/upload-progress";
import { stopLive, useLiveRow, useLiveShare } from "@/lib/live-location";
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
  const type = openType(f.name, f.type);
  let local = f.url;
  try {
    if (/^https?:/.test(f.url)) {
      const dir = `${FS.cacheDirectory}files/`;
      const id = (f.url.split("/").pop()?.split(/[?#]/)[0] ?? String(Date.now())).replace(/[^\w.-]/g, "").slice(0, 60);
      const target = `${dir}${id}-${safeFileName(f.name)}`;
      await FS.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const have = await FS.getInfoAsync(target);
      if (!have.exists || !have.size) {
        toast.show("Downloading…");
        // Into a temporary file first, so a download cut off halfway is never opened as the file.
        const part = `${target}.part`;
        const got = await FS.downloadAsync(f.url, part);
        if (got.status >= 400) {
          await FS.deleteAsync(part, { idempotent: true }).catch(() => {});
          toast.show(got.status === 404 ? "This file isn't available any more." : "Couldn't download this file. Try again.", "error");
          return;
        }
        await FS.moveAsync({ from: part, to: target });
      }
      local = target;
    }
  } catch {
    toast.show("Couldn't download this file. Check your connection and try again.", "error");
    return;
  }
  // If Android closes Ember while the other app is open, Ember comes back to this chat.
  await noteLeavingForOtherApp();
  try {
    const uri = await FS.getContentUriAsync(local);
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: uri, flags: 1, type });
    backFromOtherApp();
  } catch {
    try {
      // No app for this exact kind: let Android offer any app that opens files.
      const uri = await FS.getContentUriAsync(local);
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: uri, flags: 1, type: "*/*" });
      backFromOtherApp();
    } catch {
      backFromOtherApp();
      const kind = kindOf(f.name);
      toast.show(
        `No app on your phone opens ${kind === "FILE" ? "this kind of file" : `${kind} files`}. Install one from the Play Store, then try again.`,
        "error"
      );
    }
  }
}

export function FileCard({ file, mine, onHold }: { file: ChatFile; mine: boolean; onHold?: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  // While it's still uploading (the address is the file on this phone): how far along.
  const stage = useUploadStage(/^https?:/.test(file.url) ? null : file.url);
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
          {stage
            ? `Sending… ${Math.round((stage.pct > 1 ? stage.pct / 100 : stage.pct) * 100)}%`
            : [kindOf(file.name), file.size ? sizeOf(file.size) : null].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </PressableScale>
  );
}

/** A poll: tap an option to vote (again to take it back); counts and bars update live. */
export function PollCard({
  messageId,
  poll,
  me,
  mine,
  onHold,
}: {
  messageId: string;
  poll: ChatPoll;
  me: string;
  mine: boolean;
  onHold?: () => void;
}) {
  const { colors } = useTheme();
  const { votes, mine: picked, vote } = useMessageVotes(messageId, me);
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  const people = new Set(votes.map((v) => v.user_id)).size;
  const max = Math.max(1, ...poll.options.map((_, i) => votes.filter((v) => v.option === i).length));
  return (
    <View style={styles.poll}>
      <Text style={styles.who} color={fg}>
        {poll.question}
      </Text>
      <Text variant="second" color={sub} style={{ fontSize: 12 }}>
        {poll.multiple ? "Choose one or more" : "Choose one"}
      </Text>
      {poll.options.map((o, i) => {
        const n = votes.filter((v) => v.option === i).length;
        const on = picked.includes(i);
        return (
          <PressableScale
            key={i}
            scaleTo={0.98}
            accessibilityRole={poll.multiple ? "checkbox" : "radio"}
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${o}, ${n} ${n === 1 ? "vote" : "votes"}`}
            onPress={() => vote(i, !poll.multiple)}
            onLongPress={onHold}
            delayLongPress={320}
            style={styles.pollRow}
          >
            <View style={[styles.pollMark, { borderColor: fg }, on && { backgroundColor: fg }, poll.multiple && { borderRadius: 5 }]}>
              {on && <Icon name="Check" size={12} color={mine ? colors.chatSent : colors.background} />}
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text variant="body" color={fg} style={{ flexShrink: 1 }}>
                  {o}
                </Text>
                <Text variant="second" color={sub}>
                  {n}
                </Text>
              </View>
              <View style={[styles.pollTrack, { backgroundColor: mine ? "rgba(255,255,255,0.2)" : colors.secondary }]}>
                <View style={[styles.pollFill, { width: `${(n / max) * 100}%`, backgroundColor: mine ? "#fff" : colors.primary }]} />
              </View>
            </View>
          </PressableScale>
        );
      })}
      <Text variant="second" color={sub} style={{ fontSize: 12, textAlign: "center" }}>
        {people === 0 ? "No votes yet" : `${people} ${people === 1 ? "person" : "people"} voted`}
      </Text>
    </View>
  );
}

/** A shared location: tap to open it in Maps. */
export function LocationCard({ lat, lng, mine, onHold }: { lat: number; lng: number; mine: boolean; onHold?: () => void }) {
  const { colors } = useTheme();
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  const open = () => router.push({ pathname: "/live-map", params: { lat: String(lat), lng: String(lng) } });
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityRole="button"
      accessibilityLabel="Location. Open the map"
      onPress={open}
      onLongPress={onHold}
      delayLongPress={320}
      style={[styles.file, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}
    >
      <View style={{ gap: 8 }}>
        <MapView lat={lat} lng={lng} width={232} height={120} zoom={15} radius={10} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="MapPin" size={18} color={mine ? "#fff" : "#34A853"} solid />
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.who} color={fg}>
              Location
            </Text>
            <Text variant="second" color={sub} style={{ fontSize: 12 }}>
              Tap to see the map
            </Text>
          </View>
        </View>
      </View>
    </PressableScale>
  );
}

/** A phone contact someone shared: call them, or message them by text. */
export function ContactCard({ name, phone, mine, onHold }: { name: string; phone: string; mine: boolean; onHold?: () => void }) {
  const { colors } = useTheme();
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  const digits = phone.replace(/[^\d+]/g, "");
  return (
    <View style={[styles.contact, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}>
      <PressableScale
        scaleTo={0.98}
        onLongPress={onHold}
        delayLongPress={320}
        style={styles.contactTop}
        accessibilityLabel={`Contact ${name}`}
      >
        <View style={[styles.fileIcon, { backgroundColor: mine ? "rgba(255,255,255,0.16)" : colors.secondary, borderRadius: 22 }]}>
          <Icon name="User" size={22} color={fg} />
        </View>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text style={styles.who} color={fg} numberOfLines={1}>
            {name}
          </Text>
          <Text variant="second" color={sub} style={{ fontSize: 12 }}>
            {phone}
          </Text>
        </View>
      </PressableScale>
      <View style={[styles.contactActions, { borderColor: mine ? "rgba(255,255,255,0.2)" : colors.border }]}>
        <Text style={styles.contactAction} color={fg} onPress={() => Linking.openURL(`tel:${digits}`)} accessibilityRole="button">
          Call
        </Text>
        <Text style={styles.contactAction} color={fg} onPress={() => Linking.openURL(`sms:${digits}`)} accessibilityRole="button">
          Message
        </Text>
      </View>
    </View>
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
  quote: {
    flexDirection: "row",
    alignSelf: "stretch",
    minWidth: 190,
    borderRadius: 12,
    overflow: "hidden",
    marginBottom: 6,
    minHeight: 52,
  },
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
  file: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 14,
    marginBottom: 6,
    minWidth: 220,
    maxWidth: 280,
  },
  fileIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  poll: { gap: 8, minWidth: 240, maxWidth: 290, paddingVertical: 4, marginBottom: 4 },
  pollRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  pollMark: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  pollTrack: { height: 5, borderRadius: 3, overflow: "hidden" },
  pollFill: { height: "100%", borderRadius: 3 },
  contact: { borderRadius: 14, marginBottom: 6, minWidth: 230, overflow: "hidden" },
  contactTop: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10 },
  contactActions: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  contactAction: { flex: 1, textAlign: "center", paddingVertical: 10, fontFamily: fonts.sansSemiBold, fontSize: 14 },
  contactBtn: {
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
});

/** Live location: moves as the person does, until it ends; a tap opens the latest place in Maps. */
export function LiveLocationCard({
  id,
  lat,
  lng,
  mine,
  onHold,
}: {
  id: string;
  lat: number;
  lng: number;
  mine: boolean;
  onHold?: () => void;
}) {
  const { colors } = useTheme();
  const { row, live } = useLiveRow(id);
  const sharing = useLiveShare();
  const fg = mine ? "#fff" : colors.foreground;
  const sub = mine ? "rgba(255,255,255,0.72)" : colors.mutedForeground;
  const at = row ? { lat: row.lat, lng: row.lng } : { lat, lng };
  const open = () => router.push({ pathname: "/live-map", params: { lat: String(at.lat), lng: String(at.lng), id } });
  const until = row ? new Date(row.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const ago = row ? Math.max(0, Math.round((Date.now() - Date.parse(row.updated_at)) / 60_000)) : 0;
  return (
    <View style={[styles.contact, { backgroundColor: mine ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)" }]}>
      <PressableScale
        scaleTo={0.98}
        onPress={open}
        onLongPress={onHold}
        delayLongPress={320}
        style={{ padding: 6, paddingBottom: 0 }}
        accessibilityLabel="Live location. Open the map"
      >
        <MapView lat={at.lat} lng={at.lng} width={238} height={120} zoom={15} live={live} radius={10} />
      </PressableScale>
      <PressableScale
        scaleTo={0.98}
        onPress={open}
        onLongPress={onHold}
        delayLongPress={320}
        style={styles.contactTop}
        accessibilityLabel="Live location details"
      >
        <View style={[styles.fileIcon, { backgroundColor: live ? "#34A853" : mine ? "rgba(255,255,255,0.16)" : colors.secondary }]}>
          <Icon name="MapPin" size={22} color={live ? "#fff" : sub} solid={live} />
        </View>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text style={styles.who} color={fg}>
            {live ? "Live location" : "Live location ended"}
          </Text>
          <Text variant="second" color={sub} style={{ fontSize: 12 }}>
            {live ? `Until ${until} · ${ago < 1 ? "updated just now" : `updated ${ago} min ago`}` : "Tap to see the last place"}
          </Text>
        </View>
      </PressableScale>
      {mine && live && sharing?.id === id && (
        <PressableScale scaleTo={0.97} onPress={() => stopLive()} style={styles.contactBtn}>
          <Text variant="second" color="#FFB4A8" style={{ fontFamily: "Figtree-SemiBold" }}>
            Stop sharing
          </Text>
        </PressableScale>
      )}
    </View>
  );
}
