/**
 * Admin > a person: what staff need to decide (their account, public activity, reports about
 * them, warnings and what's been done before) and the actions. Never their messages.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { useConfirm } from "@/components/Confirm";
import { LoadError } from "@/components/LoadError";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import {
  fetchPerson,
  setBanned,
  setLimited,
  setModerator,
  setVerified,
  suspendPerson,
  useStaff,
  warnPerson,
  type Person,
} from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { openProfile } from "@/lib/nav";
import { useUserId } from "@/lib/session";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

const DAYS = [
  { value: "1", label: "1 day" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
] as const;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export default function AdminPerson() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const me = useUserId();
  const { admin, staff } = useStaff();
  const q = useQuery({ queryKey: ["admin-person", id], enabled: !!id && staff, queryFn: () => fetchPerson(id!) });
  const [sheet, setSheet] = useState<"warn" | "suspend" | null>(null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState<(typeof DAYS)[number]["value"]>("7");
  const [busy, setBusy] = useState(false);

  const p = q.data as Person | null | undefined;
  const first = p?.full_name?.split(" ")[0] ?? "this person";
  const self = id === me;

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      haptic.success();
      toast.show(done);
      await q.refetch();
      qc.invalidateQueries({ queryKey: ["admin-log"] });
      qc.invalidateQueries({ queryKey: ["admin-team"] });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
    setBusy(false);
  };

  if (!staff)
    return (
      <Screen title="Admin" back padded>
        <Text tone="muted">Only Ember's admins and moderators can see this.</Text>
      </Screen>
    );

  const suspended = !!p?.suspended_until;
  const moderator = !!p?.roles.includes("moderator");
  const isAdminToo = !!p?.roles.includes("admin");

  return (
    <Screen title={p?.full_name ?? "Person"} back padded>
      {q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : !p ? (
        <View style={{ gap: 12 }}>
          <Skeleton w="60%" h={20} />
          <Skeleton w="100%" h={90} />
        </View>
      ) : (
        <>
          <View style={styles.head}>
            <Avatar uri={p.avatar_url} name={p.full_name} size={64} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text variant="second" tone="muted">
                Joined {day(p.created_at)}
              </Text>
              <View style={styles.tags}>
                {p.banned_at && <Tag text="Banned" danger />}
                {suspended && <Tag text={`Suspended until ${day(p.suspended_until!)}`} danger />}
                {p.limited_at && <Tag text="Reach limited" />}
                {isAdminToo && <Tag text="Admin" />}
                {moderator && <Tag text="Moderator" />}
                {p.is_verified && <Tag text="Verified" />}
              </View>
              <Button label="View profile" variant="soft" onPress={() => openProfile(p.id)} />
            </View>
          </View>

          <View style={styles.stats}>
            {[
              ["Posts", p.posts],
              ["Reels", p.reels],
              ["Comments", p.comments],
              ["Friends", p.friends],
              ["Reported", p.reports_against],
              ["Reports made", p.reports_made],
            ].map(([label, n]) => (
              <View key={label as string} style={[styles.stat, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <Text style={[styles.num, { color: label === "Reported" && Number(n) > 0 ? colors.destructive : colors.foreground }]}>
                  {n}
                </Text>
                <Text variant="second" tone="muted">
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {suspended && !!p.suspend_reason && (
            <Text variant="second" tone="muted" style={{ marginBottom: 8 }}>
              Suspended because: {p.suspend_reason}
            </Text>
          )}

          {!self && (
            <View style={styles.actions}>
              <Button label="Warn" variant="soft" onPress={() => (setReason(""), setSheet("warn"))} />
              <Button
                label={p.limited_at ? "Lift reach limit" : "Limit reach"}
                variant="soft"
                loading={busy}
                onPress={async () => {
                  if (!p.limited_at) {
                    const yes = await confirm({
                      title: `Limit ${first}'s reach?`,
                      body: "Their posts, reels and videos stay up and friends still see them, but they stop showing in everyone else's For You. They aren't told.",
                      confirm: "Limit",
                    });
                    if (!yes) return;
                  }
                  run(() => setLimited(p.id, !p.limited_at), p.limited_at ? "Reach is back to normal" : "Reach limited");
                }}
              />
              {admin && !isAdminToo && (
                <>
                  {suspended ? (
                    <Button
                      label="Lift suspension"
                      variant="soft"
                      loading={busy}
                      onPress={() => run(() => suspendPerson(p.id, 0, ""), `${first} can use Ember again`)}
                    />
                  ) : (
                    <Button label="Suspend" variant="soft" onPress={() => (setReason(""), setSheet("suspend"))} />
                  )}
                  <Button
                    label={p.banned_at ? "Unban" : "Ban"}
                    variant={p.banned_at ? "soft" : "destructive"}
                    loading={busy}
                    onPress={async () => {
                      if (!p.banned_at) {
                        const yes = await confirm({
                          title: `Ban ${first}?`,
                          body: "They're signed out everywhere and can't sign in or post until you unban them.",
                          confirm: "Ban",
                          danger: true,
                        });
                        if (!yes) return;
                      }
                      run(() => setBanned(p.id, !p.banned_at), p.banned_at ? `${first} can use Ember again` : `${first} is banned`);
                    }}
                  />
                  <Button
                    label={moderator ? "Remove as moderator" : "Make moderator"}
                    variant="soft"
                    loading={busy}
                    onPress={async () => {
                      if (!moderator) {
                        const yes = await confirm({
                          title: `Make ${first} a moderator?`,
                          body: "They can see reports and held posts, remove posts and comments, warn people and limit spam. They can't ban, suspend or announce.",
                          confirm: "Make moderator",
                        });
                        if (!yes) return;
                      }
                      run(() => setModerator(p.id, !moderator), moderator ? `${first} isn't a moderator now` : `${first} is a moderator`);
                    }}
                  />
                  <Button
                    label={p.is_verified ? "Remove badge" : "Give badge"}
                    variant="soft"
                    loading={busy}
                    onPress={() => run(() => setVerified(p.id, !p.is_verified), p.is_verified ? "Badge removed" : "Badge given")}
                  />
                </>
              )}
            </View>
          )}

          <Text style={styles.section}>Warnings</Text>
          {p.warnings.length ? (
            p.warnings.map((w, i) => (
              <View key={i} style={[styles.line, { borderColor: colors.border }]}>
                <Text variant="body">{w.reason}</Text>
                <Text variant="second" tone="muted">
                  {shortTime(w.at)}
                </Text>
              </View>
            ))
          ) : (
            <Text tone="muted">None.</Text>
          )}

          <Text style={styles.section}>What's been done</Text>
          {p.history.length ? (
            p.history.map((h, i) => (
              <View key={i} style={[styles.line, { borderColor: colors.border }]}>
                <Text variant="body">
                  {h.by ?? "Someone"} {h.action}
                </Text>
                <Text variant="second" tone="muted" numberOfLines={2}>
                  {shortTime(h.at)}
                  {h.detail ? ` · ${h.detail}` : ""}
                </Text>
              </View>
            ))
          ) : (
            <Text tone="muted">Nothing yet.</Text>
          )}
          <Text variant="second" tone="muted" style={{ marginTop: 18 }}>
            Private chats stay private: nobody on the team can read them.
          </Text>
        </>
      )}

      <Sheet open={!!sheet} onClose={() => setSheet(null)} height="fit">
        <View style={{ gap: 12, padding: 20 }}>
          <Text variant="name" style={{ fontSize: 18 }}>
            {sheet === "warn" ? `Warn ${first}` : `Suspend ${first}`}
          </Text>
          <Text variant="second" tone="muted">
            {sheet === "warn"
              ? "They get a notification with your reason, and it stays on their record here."
              : "They're signed out and can't sign in or post until it ends. They see the reason and the end date."}
          </Text>
          {sheet === "suspend" && <Chips value={days} onChange={setDays} options={DAYS.map((d) => ({ ...d }))} scroll={false} flush />}
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder={sheet === "warn" ? "Why, in a sentence they'll understand" : "Reason they'll see"}
            placeholderTextColor={colors.mutedForeground}
            maxLength={300}
            multiline
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.secondary }]}
          />
          <Button
            label={sheet === "warn" ? "Send warning" : `Suspend for ${DAYS.find((d) => d.value === days)?.label}`}
            variant={sheet === "warn" ? "ink" : "destructive"}
            loading={busy}
            onPress={() => {
              if (!reason.trim()) return toast.show("Add a reason first.", "error");
              const kind = sheet;
              setSheet(null);
              if (kind === "warn") run(() => warnPerson(id!, reason), "Warning sent");
              else run(() => suspendPerson(id!, Number(days), reason), `${first} is suspended`);
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function Tag({ text, danger }: { text: string; danger?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: danger ? colors.destructive : colors.secondary }]}>
      <Text style={[styles.tagText, { color: danger ? "#fff" : colors.foreground }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", gap: 14, alignItems: "flex-start", marginBottom: 16 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { fontFamily: fonts.sansSemiBold, fontSize: 11 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  stat: { width: "31%", flexGrow: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 10 },
  num: { fontFamily: fonts.serif, fontSize: 22, lineHeight: 28 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  section: { fontFamily: fonts.serif, fontSize: 20, lineHeight: 26, marginTop: 22, marginBottom: 8 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, gap: 2 },
  input: { borderRadius: radius.field, paddingHorizontal: 12, paddingVertical: 10, minHeight: 70, fontFamily: fonts.sans, fontSize: 15 },
});
