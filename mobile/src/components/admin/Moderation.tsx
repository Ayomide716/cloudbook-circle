/**
 * Admin > moderation: posts held for a banned word, the admin log, finding a person, and (for
 * admins) announcements, the banned words list and the team. Nobody's private messages appear
 * anywhere here.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { useConfirm } from "@/components/Confirm";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import {
  announce,
  endAnnouncement,
  fetchAnnouncements,
  fetchBannedWords,
  fetchHeld,
  fetchLog,
  fetchTeam,
  releaseHeld,
  setBannedWord,
} from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

export const openPerson = (id: string) => router.push({ pathname: "/admin-person/[id]", params: { id } });

const WHERE: Record<string, string> = {
  posts: "Post",
  comments: "Comment",
  reel_comments: "Reel comment",
  reels: "Reel caption",
  group_posts: "Group post",
};

/** Held for a banned word: let it through as written, or delete it. */
export function HeldList() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const held = useQuery({ queryKey: ["admin-held"], queryFn: fetchHeld });
  const ids = [...new Set((held.data ?? []).map((h) => h.user_id).filter(Boolean) as string[])];
  const people = useQuery({
    queryKey: ["admin-held-people", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => (await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)).data ?? [],
  }).data;
  const act = async (id: string, approve: boolean) => {
    try {
      await releaseHeld(id, approve);
      haptic.success();
      qc.setQueryData(["admin-held"], (l: typeof held.data) => l?.filter((h) => h.id !== id));
      toast.show(approve ? "Shared as it was written" : "Deleted");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  if (held.isError) return <Text tone="muted">{friendlyError(held.error)}</Text>;
  if (held.data && !held.data.length)
    return <EmptyState icon="ShieldCheck" title="Nothing waiting" body="Posts and comments with a banned word wait here for you." />;
  return (
    <>
      {(held.data ?? []).map((h) => {
        const who = people?.find((p) => p.id === h.user_id);
        return (
          <View key={h.id} style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <PressableScale style={styles.row} onPress={() => h.user_id && openPerson(h.user_id)}>
              <Avatar uri={who?.avatar_url} name={who?.full_name} size={28} />
              <Text variant="name" style={{ flex: 1 }} numberOfLines={1}>
                {who?.full_name ?? "Ember user"}
              </Text>
              <Text variant="second" tone="muted">
                {WHERE[h.table_name] ?? h.table_name} · {shortTime(h.created_at)}
              </Text>
            </PressableScale>
            <Text variant="body">{h.text_preview}</Text>
            {!!h.matched && (
              <Text variant="second" tone="muted">
                Held for the word "{h.matched}"
              </Text>
            )}
            <View style={styles.actions}>
              <Button label="Let it through" variant="soft" onPress={() => act(h.id, true)} />
              <Button label="Delete" variant="outline" onPress={() => act(h.id, false)} />
            </View>
          </View>
        );
      })}
    </>
  );
}

/** Everything admins and moderators did, newest first. */
export function AdminLogList() {
  const { colors } = useTheme();
  const log = useQuery({ queryKey: ["admin-log"], queryFn: () => fetchLog(60) });
  if (log.isError) return <Text tone="muted">{friendlyError(log.error)}</Text>;
  if (log.data && !log.data.length)
    return <EmptyState icon="History" title="Nothing yet" body="Every admin and moderator action shows here." />;
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card, gap: 12 }]}>
      {(log.data ?? []).map((a) => (
        <PressableScale key={a.id} disabled={!a.target_id} onPress={() => a.target_id && openPerson(a.target_id)} style={{ gap: 2 }}>
          <Text variant="body">
            <Text variant="name">{a.actor_name ?? "Someone"}</Text> {a.action}
            {a.target_name ? ` ${a.target_name}` : ""}
          </Text>
          <Text variant="second" tone="muted" numberOfLines={2}>
            {shortTime(a.created_at)}
            {a.detail ? ` · ${a.detail}` : ""}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Find anyone by name, then open what staff can see about them. */
export function PeopleSearch() {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const term = q.trim();
  const found = useQuery({
    queryKey: ["admin-search", term],
    enabled: term.length >= 2,
    queryFn: async () =>
      (
        await supabase
          .from("profiles")
          .select("id, full_name, avatar_url, created_at")
          .ilike("full_name", `%${term.replace(/[%_]/g, "")}%`)
          .limit(20)
      ).data ?? [],
  });
  return (
    <>
      <View style={[styles.search, { backgroundColor: colors.secondary }]}>
        <Icon name="Search" size={18} color={colors.mutedForeground} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Look up someone by name"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
          autoCorrect={false}
        />
      </View>
      {term.length >= 2 &&
        (found.data ?? []).map((p) => (
          <PersonRow
            key={p.id}
            name={p.full_name ?? "Ember user"}
            second={`Joined ${shortTime(p.created_at)}`}
            avatar={p.avatar_url}
            onPress={() => openPerson(p.id)}
          />
        ))}
      {term.length >= 2 && found.data && !found.data.length && (
        <Text tone="muted" style={{ marginVertical: 8 }}>
          Nobody by that name.
        </Text>
      )}
    </>
  );
}

const DAYS = [
  { value: "1", label: "1 day" },
  { value: "3", label: "3 days" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
] as const;

/** Write an announcement for everyone (admins). */
export function AnnouncementsSection() {
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [days, setDays] = useState<(typeof DAYS)[number]["value"]>("3");
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = useQuery({ queryKey: ["announcements", "all"], queryFn: () => fetchAnnouncements(false) });
  const send = async () => {
    if (!title.trim()) return toast.show("Give it a title first.", "error");
    const yes = await confirm({
      title: notify ? "Announce and notify everyone?" : "Post this announcement?",
      body: notify
        ? "It shows on everyone's Home, and everyone also gets a notification on their phone."
        : `It shows at the top of everyone's Home for ${days} ${days === "1" ? "day" : "days"}.`,
      confirm: "Announce",
    });
    if (!yes) return;
    setBusy(true);
    try {
      await announce(title, body, Number(days), notify);
      setTitle("");
      setBody("");
      setNotify(false);
      qc.invalidateQueries({ queryKey: ["announcements"] });
      toast.show("Announced");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
    setBusy(false);
  };
  const live = (list.data ?? []).filter((a) => Date.parse(a.ends_at) > Date.now());
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="Title, like: New in Ember"
        placeholderTextColor={colors.mutedForeground}
        maxLength={80}
        style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary }]}
      />
      <TextInput
        value={body}
        onChangeText={setBody}
        placeholder="A line or two (optional)"
        placeholderTextColor={colors.mutedForeground}
        maxLength={600}
        multiline
        style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary, minHeight: 70 }]}
      />
      <Chips value={days} onChange={setDays} options={DAYS.map((d) => ({ ...d }))} scroll={false} flush />
      <Switch value={notify} onChange={setNotify} label="Also send everyone a notification" />
      <Button label="Announce" loading={busy} onPress={send} />
      {live.map((a) => (
        <View key={a.id} style={[styles.row, { marginTop: 4 }]}>
          <Icon name="Megaphone" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text variant="name" numberOfLines={1}>
              {a.title}
            </Text>
            <Text variant="second" tone="muted">
              Showing until {new Date(a.ends_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </Text>
          </View>
          <Button
            label="End"
            variant="soft"
            onPress={async () => {
              try {
                await endAnnouncement(a.id);
                qc.invalidateQueries({ queryKey: ["announcements"] });
              } catch (e) {
                toast.show(friendlyError(e), "error");
              }
            }}
          />
        </View>
      ))}
    </View>
  );
}

/** Words that hold a post or comment for review (admins change it, moderators see it). */
export function BannedWordsSection({ canEdit }: { canEdit: boolean }) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [word, setWord] = useState("");
  const words = useQuery({ queryKey: ["banned-words"], queryFn: fetchBannedWords });
  const change = async (w: string, on: boolean) => {
    const clean = w.trim().toLowerCase();
    if (clean.length < 2) return toast.show("Use at least 2 letters.", "error");
    try {
      await setBannedWord(clean, on);
      if (on) setWord("");
      qc.invalidateQueries({ queryKey: ["banned-words"] });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <Text variant="second" tone="muted">
        A post, comment, reel caption or group post with one of these words waits for review instead of being shared. Whole words only, so a
        word inside another word doesn't count. Private chats aren't checked.
      </Text>
      {canEdit && (
        <View style={styles.row}>
          <TextInput
            value={word}
            onChangeText={setWord}
            placeholder="Add a word"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => change(word, true)}
            style={[styles.input, { flex: 1, color: colors.foreground, backgroundColor: colors.secondary }]}
          />
          <Button label="Add" variant="soft" onPress={() => change(word, true)} />
        </View>
      )}
      <View style={styles.chips}>
        {(words.data ?? []).map((w) => (
          <PressableScale
            key={w}
            disabled={!canEdit}
            onPress={() => change(w, false)}
            accessibilityLabel={`Remove ${w}`}
            style={[styles.word, { backgroundColor: colors.secondary }]}
          >
            <Text variant="second">{w}</Text>
            {canEdit && <Icon name="X" size={12} color={colors.mutedForeground} />}
          </PressableScale>
        ))}
        {words.data && !words.data.length && (
          <Text variant="second" tone="muted">
            No banned words yet.
          </Text>
        )}
      </View>
    </View>
  );
}

/** Admins and moderators. Make someone a moderator from their page in Admin. */
export function TeamSection() {
  const { colors } = useTheme();
  const team = useQuery({ queryKey: ["admin-team"], queryFn: fetchTeam });
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      {(team.data ?? []).map((t) => (
        <PressableScale key={`${t.id}-${t.role}`} style={styles.row} onPress={() => openPerson(t.id)}>
          <Avatar uri={t.avatar_url} name={t.full_name} size={32} />
          <Text variant="name" style={{ flex: 1 }} numberOfLines={1}>
            {t.full_name ?? "Ember user"}
          </Text>
          <Text variant="second" tone={t.role === "admin" ? "primary" : "muted"}>
            {t.role === "admin" ? "Admin" : "Moderator"}
          </Text>
        </PressableScale>
      ))}
      <Text variant="second" tone="muted">
        To add a moderator, look them up and tap Make moderator. Moderators handle reports, held posts, warnings and spam limits; they can't
        ban, suspend or announce.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 14, gap: 10, marginBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: radius.field,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 8,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  input: { borderRadius: radius.field, paddingHorizontal: 12, paddingVertical: 10, fontFamily: fonts.sans, fontSize: 15 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  word: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
});
