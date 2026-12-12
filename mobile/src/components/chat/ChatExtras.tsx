/**
 * The sheets behind a chat's ⋯ menu: theme, mute, search, media and links, and a nickname.
 * (Wallpaper is in Wallpaper.tsx.)
 */
import { smallPhoto } from "@shared/photo-sizes";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { FlatList, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { CHAT_THEMES, saveChatTheme, setChatMute, type Mute } from "@/lib/chat-look";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { getPrefs, setPref } from "@/lib/prefs";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

const pairFilter = (me: string, other: string) => `and(sender_id.eq.${me},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${me})`;

/** The chat's colour, the same for both of you. */
export function ThemeSheet({
  open,
  onClose,
  me,
  other,
  current,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  other: string;
  current: string;
  onSaved: (v: { theme: string; updated_by: string; updated_at: string }) => void;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  const pick = async (id: string) => {
    haptic.tick();
    try {
      onSaved(await saveChatTheme(me, other, id));
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 16, gap: 6, paddingBottom: 10 }}>
        <Text variant="sectionTitle">Theme</Text>
        <Text variant="second" tone="muted">
          The colour of your messages here. You both see it.
        </Text>
        <View style={styles.themes}>
          {CHAT_THEMES.map((t) => {
            const on = (current || "default") === t.id;
            return (
              <PressableScale
                key={t.id}
                scaleTo={0.92}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={t.label}
                onPress={() => pick(t.id)}
                style={styles.themeWrap}
              >
                <View style={[styles.themeDot, { backgroundColor: t.color ?? colors.chatSent, borderColor: on ? colors.foreground : "transparent" }]}>
                  {on && <Icon name="Check" size={16} color="#fff" />}
                </View>
                <Text variant="second" style={{ fontSize: 12 }}>
                  {t.label}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      </View>
    </Sheet>
  );
}

const MUTES: { label: string; hours: number | null }[] = [
  { label: "8 hours", hours: 8 },
  { label: "1 week", hours: 24 * 7 },
  { label: "Always", hours: null },
];

/** Mute this chat's notifications. */
export function MuteSheet({
  open,
  onClose,
  me,
  other,
  mute,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  other: string;
  mute: Mute;
  onChanged: (m: Mute) => void;
}) {
  const toast = useToast();
  const set = async (hours: number | null) => {
    try {
      onChanged(await setChatMute(me, other, hours));
      onClose();
      toast.show(hours === 0 ? "Notifications on" : hours === null ? "Muted" : `Muted for ${MUTES.find((m) => m.hours === hours)?.label}`);
    } catch (e) {
      // Before update 7's SQL is run, the table isn't there yet.
      toast.show(/chat_mutes|relation|schema cache/i.test(String((e as Error).message)) ? "Muting needs this update's database change first." : friendlyError(e), "error");
    }
  };
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 16, gap: 4, paddingBottom: 8 }}>
        <Text variant="sectionTitle" style={{ paddingBottom: 4 }}>
          Mute notifications
        </Text>
        <Text variant="second" tone="muted" style={{ paddingBottom: 6 }}>
          {mute
            ? mute.until
              ? `Muted until ${new Date(mute.until).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`
              : "Muted. Messages still arrive, without a sound or a notification."
            : "Messages still arrive, without a sound or a notification."}
        </Text>
        {MUTES.map((m) => (
          <PressableScale key={m.label} scaleTo={0.98} onPress={() => set(m.hours)} style={styles.row} accessibilityRole="button">
            <Text variant="body">{m.label}</Text>
          </PressableScale>
        ))}
        {mute && (
          <PressableScale scaleTo={0.98} onPress={() => set(0)} style={styles.row} accessibilityRole="button">
            <Text variant="body" tone="primary">
              Turn notifications back on
            </Text>
          </PressableScale>
        )}
      </View>
    </Sheet>
  );
}

/** Find words in this chat. */
export function SearchSheet({ open, onClose, me, other }: { open: boolean; onClose: () => void; me: string; other: string }) {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!open) setQ("");
  }, [open]);
  const results = useQuery({
    queryKey: ["chat-search", me, other, term],
    enabled: open && term.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, content, created_at, sender_id")
        .or(pairFilter(me, other))
        .is("deleted_at", null)
        .eq("view_once", false)
        .ilike("content", `%${term.replace(/[%_]/g, "")}%`)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <Sheet open={open} onClose={onClose} height={0.85}>
      <View style={{ flex: 1, paddingHorizontal: 16, gap: 10 }}>
        <View style={[styles.search, { backgroundColor: colors.secondary }]}>
          <Icon name="Search" size={16} color={colors.mutedForeground} />
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus
            placeholder="Search this chat"
            placeholderTextColor={colors.mutedForeground}
            style={{ flex: 1, color: colors.foreground, fontFamily: fonts.sans, fontSize: 16, paddingVertical: 10 }}
          />
        </View>
        <FlatList
          data={results.data ?? []}
          keyExtractor={(m) => m.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 30 }}>
              {term.length < 2 ? "Type at least two letters." : results.isLoading ? "Searching…" : "Nothing in this chat matches."}
            </Text>
          }
          renderItem={({ item }) => (
            <View style={[styles.hit, { borderColor: colors.border }]}>
              <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                {item.sender_id === me ? "You" : "Them"} ·{" "}
                {new Date(item.created_at ?? Date.now()).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}
              </Text>
              <Text variant="body" numberOfLines={4}>
                {item.content}
              </Text>
            </View>
          )}
        />
      </View>
    </Sheet>
  );
}

const LINK = /https?:\/\/[^\s]+/i;

/** Photos, videos and links shared in this chat. */
export function MediaSheet({
  open,
  onClose,
  me,
  other,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  me: string;
  other: string;
  onOpen: (v: { uri: string; video: boolean }) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<"media" | "links">("media");
  const cell = (width - 32 - 6) / 3;
  const media = useQuery({
    queryKey: ["chat-media", me, other],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, content, image_url, created_at")
        .or(pairFilter(me, other))
        .is("deleted_at", null)
        .eq("view_once", false)
        .not("image_url", "is", null)
        .order("created_at", { ascending: false })
        .limit(150);
      if (error) throw error;
      // Voice messages and stickers aren't photos.
      return (data ?? []).filter(
        (m) => !m.content.startsWith("🎤") && !m.content.startsWith("[sticker") && !/\.(webm|m4a|ogg|mp3|aac)(\?|#|$)/i.test(m.image_url ?? "")
      );
    },
  });
  const links = useQuery({
    queryKey: ["chat-links", me, other],
    enabled: open && tab === "links",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, content, created_at")
        .or(pairFilter(me, other))
        .is("deleted_at", null)
        .eq("view_once", false)
        .ilike("content", "%http%")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []).map((m) => ({ ...m, url: m.content.match(LINK)?.[0] ?? null })).filter((m) => m.url);
    },
  });
  const isVideo = (m: { content: string; image_url: string | null }) =>
    m.content.trim() === "🎥 Video" || /\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(m.image_url ?? "");
  return (
    <Sheet open={open} onClose={onClose} height={0.85}>
      <View style={{ flex: 1, paddingHorizontal: 16, gap: 12 }}>
        <Chips
          scroll={false}
          value={tab}
          onChange={(v: "media" | "links") => setTab(v)}
          options={[
            { value: "media", label: "Photos & videos" },
            { value: "links", label: "Links" },
          ]}
        />
        {tab === "media" ? (
          <FlatList
            data={media.data ?? []}
            keyExtractor={(m) => m.id}
            numColumns={3}
            columnWrapperStyle={{ gap: 3 }}
            contentContainerStyle={{ gap: 3, paddingBottom: 20 }}
            ListEmptyComponent={
              <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 30 }}>
                {media.isLoading ? "Loading…" : "Photos and videos you share here show up here."}
              </Text>
            }
            renderItem={({ item }) => {
              const video = isVideo(item);
              return (
                <PressableScale
                  scaleTo={0.96}
                  onPress={() => {
                    onClose();
                    setTimeout(() => onOpen({ uri: item.image_url!, video }), 250);
                  }}
                  style={{ width: cell, height: cell, borderRadius: 6, overflow: "hidden", backgroundColor: colors.secondary }}
                >
                  <Image
                    source={{ uri: video ? item.image_url! : smallPhoto(item.image_url!) }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                  />
                  {video && (
                    <View style={styles.play}>
                      <Icon name="Play" size={14} color="#fff" />
                    </View>
                  )}
                </PressableScale>
              );
            }}
          />
        ) : (
          <FlatList
            data={links.data ?? []}
            keyExtractor={(m) => m.id}
            ListEmptyComponent={
              <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 30 }}>
                {links.isLoading ? "Loading…" : "Links you share here show up here."}
              </Text>
            }
            renderItem={({ item }) => (
              <PressableScale scaleTo={0.98} onPress={() => WebBrowser.openBrowserAsync(item.url!)} style={[styles.hit, { borderColor: colors.border }]}>
                <Text variant="body" tone="primary" numberOfLines={1}>
                  {item.url!.replace(/^https?:\/\//, "")}
                </Text>
                <Text variant="second" tone="muted" numberOfLines={2}>
                  {item.content}
                </Text>
              </PressableScale>
            )}
          />
        )}
      </View>
    </Sheet>
  );
}

/** Your own name for this person, shown only to you. */
export function NicknameSheet({ open, onClose, other, name }: { open: boolean; onClose: () => void; other: string; name: string }) {
  const { colors } = useTheme();
  const [v, setV] = useState("");
  useEffect(() => {
    if (open) setV(getPrefs().nicknames[other] ?? "");
  }, [open, other]);
  const save = (value: string) => {
    const all = { ...getPrefs().nicknames };
    if (value.trim()) all[other] = value.trim().slice(0, 40);
    else delete all[other];
    setPref("nicknames", all);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 10 }}>
        <Text variant="sectionTitle">Nickname</Text>
        <Text variant="second" tone="muted">
          Only you see it, here and in your chats. {name} won't be told.
        </Text>
        <TextInput
          value={v}
          onChangeText={setV}
          autoFocus
          maxLength={40}
          placeholder={name}
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { borderColor: colors.input, color: colors.foreground }]}
        />
        <Button label="Save" full onPress={() => save(v)} />
        {!!getPrefs().nicknames[other] && <Button label="Use their name" variant="soft" full onPress={() => save("")} />}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  themes: { flexDirection: "row", flexWrap: "wrap", gap: 14, paddingTop: 10 },
  themeWrap: { alignItems: "center", gap: 6, width: 64 },
  themeDot: { width: 48, height: 48, borderRadius: 24, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  row: { paddingVertical: 14, paddingHorizontal: 4 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, borderRadius: radius.field },
  hit: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 3 },
  play: {
    position: "absolute",
    right: 5,
    bottom: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  input: { height: 46, borderRadius: radius.field, borderWidth: 1, paddingHorizontal: 14, fontFamily: fonts.sans, fontSize: 16 },
});
