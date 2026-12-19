/**
 * Admin: the few verification requests held for a look (new reports while waiting, or a sudden
 * jump in friends), and the conditions. Everything else is decided by itself.
 */
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { decideVerification, saveVerifySettings, useVerificationQueue, useVerifySettings, type VerifySettings } from "@/lib/verification";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

export function VerifyAdmin() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const queue = useVerificationQueue();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const decide = async (id: string, approve: boolean) => {
    setBusy(id);
    try {
      await decideVerification(id, approve, reasons[id]);
      qc.invalidateQueries({ queryKey: ["verification-queue"] });
      toast.show(approve ? "Verified" : "Turned down");
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 16 }}>
      {queue.data?.length ? (
        queue.data.map((r) => (
          <View key={r.id} style={[styles.box, { borderColor: colors.border }]}>
            <PressableScale
              scaleTo={0.98}
              onPress={() => router.push({ pathname: "/admin-person/[id]", params: { id: r.user_id } })}
              style={styles.who}
            >
              <Avatar uri={r.profile?.avatar_url} name={r.profile?.full_name} size={40} />
              <View style={{ flex: 1 }}>
                <Text variant="name">{r.profile?.full_name ?? "Ember user"}</Text>
                <Text variant="second" tone="muted">
                  {r.checks.friends} friends · {r.checks.views} reel views · {r.checks.posts} posts in 90 days · {r.checks.account_days}{" "}
                  days old · {r.checks.reports} reports
                </Text>
              </View>
            </PressableScale>
            {!!r.note && <Text>“{r.note}”</Text>}
            <Text variant="second" tone="muted">
              Held because of new reports or a sudden jump in friends while waiting. When they asked: {r.checks.friends} friends,{" "}
              {r.checks.reports} reports.
            </Text>
            <Field
              label="Reason if you turn it down (they see it)"
              value={reasons[r.id] ?? ""}
              onChangeText={(t) => setReasons((cur) => ({ ...cur, [r.id]: t }))}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Button label="Approve" full loading={busy === r.id} onPress={() => decide(r.id, true)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Turn down" variant="outline" full disabled={busy === r.id} onPress={() => decide(r.id, false)} />
              </View>
            </View>
          </View>
        ))
      ) : (
        <EmptyState
          icon="BadgeCheck"
          title={queue.isLoading ? "Loading…" : "Nothing to look at"}
          body="Requests are decided by themselves after the waiting time. Only unusual ones show up here."
        />
      )}
      <Rules />
    </View>
  );
}

function Rules() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const s = useVerifySettings().data;
  const [v, setV] = useState<Record<keyof VerifySettings, string> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (s) setV(Object.fromEntries(Object.entries(s).map(([k, x]) => [k, String(x)])) as never);
  }, [s]);
  if (!s || !v) {
    return (
      <Text variant="second" tone="muted">
        Run update 32's SQL file to set up verification.
      </Text>
    );
  }
  const n = (x: string) => Number(x.replace(/[^0-9]/g, "") || 0);
  const save = async () => {
    setBusy(true);
    try {
      await saveVerifySettings({
        min_account_days: n(v.min_account_days),
        min_friends: n(v.min_friends),
        min_posts: n(v.min_posts),
        max_reports: n(v.max_reports),
        min_views: n(v.min_views ?? "0"),
        wait_days: n(v.wait_days),
      });
      qc.invalidateQueries({ queryKey: ["verify-settings"] });
      toast.show("Saved");
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const field = (k: keyof VerifySettings, label: string) => (
    <Field key={k} label={label} keyboardType="number-pad" value={v[k]} onChangeText={(t) => setV({ ...v, [k]: t })} />
  );
  return (
    <View style={[styles.box, { borderColor: colors.border }]}>
      <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }}>Who can ask</Text>
      {field("min_account_days", "Account at least this many days old")}
      {field("min_friends", "At least this many friends")}
      {field("min_posts", "Posts or reels in the last 90 days")}
      {field("min_views", "At least this many views on their reels")}
      {field("max_reports", "At most this many reports in 90 days")}
      {field("wait_days", "Days to wait before the tick is given")}
      <Text variant="second" tone="muted">
        To take a tick away, open the person from People and tap Remove badge.
      </Text>
      <Button label="Save" full loading={busy} onPress={save} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 12 },
  who: { flexDirection: "row", alignItems: "center", gap: 12 },
});
