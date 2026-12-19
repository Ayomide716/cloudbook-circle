/**
 * Get verified: where you stand against each condition, a button to ask once you meet them all,
 * and how your request is going.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useMyProfile } from "@/lib/session";
import { requestVerification, useMyVerification } from "@/lib/verification";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

const num = (n: number) => Number(n ?? 0).toLocaleString("en-NG");
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long" });

export default function Verify() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const profile = useMyProfile().data;
  const me = profile?.id ?? null;
  const v = useMyVerification(me);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const c = v.data?.checks;
  const req = v.data?.request ?? null;

  const ask = async () => {
    setBusy(true);
    try {
      await requestVerification(note.trim());
      qc.invalidateQueries({ queryKey: ["my-verification"] });
      toast.show("Sent. We'll look at it in the next few days.");
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const rows = c
    ? [
        {
          ok: c.account_days >= c.need_account_days,
          text: `Account at least ${c.need_account_days} days old`,
          now: `${c.account_days} days`,
        },
        { ok: c.friends >= c.need_friends, text: `At least ${num(c.need_friends)} friends`, now: num(c.friends) },
        { ok: c.posts >= c.need_posts, text: `At least ${num(c.need_posts)} posts or reels in the last 90 days`, now: num(c.posts) },
        { ok: c.views >= c.need_views, text: `At least ${num(c.need_views)} views on your reels`, now: num(c.views) },
        { ok: c.profile_done, text: "A profile photo and a bio", now: c.profile_done ? "Done" : "Missing" },
        {
          ok: c.reports <= c.max_reports && c.good_standing,
          text: c.max_reports === 0 ? "No reports in the last 90 days" : `No more than ${c.max_reports} reports in the last 90 days`,
          now: c.good_standing ? `${c.reports}` : "Limited",
        },
      ]
    : [];

  return (
    <Screen title="Get verified" back padded>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Icon name="BadgeCheck" size={40} color={colors.primary} solid />
        <Text variant="sectionTitle">The verified tick</Text>
        <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
          Shows people it's really you. It's free, and it's separate from Ember Pro.
        </Text>
      </View>

      {profile?.is_verified ? (
        <Text style={{ textAlign: "center", fontFamily: fonts.sansSemiBold }}>You're verified.</Text>
      ) : !c ? (
        <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
          {v.isLoading ? "Checking…" : "Verification isn't open yet."}
        </Text>
      ) : (
        <View style={{ gap: 14 }}>
          <View style={{ gap: 10 }}>
            {rows.map((r) => (
              <View key={r.text} style={styles.row}>
                <Icon
                  name={r.ok ? "CheckCircle" : "CircleDashed"}
                  size={20}
                  color={r.ok ? colors.primary : colors.mutedForeground}
                  solid={r.ok}
                />
                <Text style={{ flex: 1 }}>{r.text}</Text>
                <Text variant="second" tone="muted">
                  {r.now}
                </Text>
              </View>
            ))}
          </View>

          {req?.status === "pending" || req?.status === "held" ? (
            <View style={[styles.state, { backgroundColor: colors.secondary }]}>
              <Text style={{ fontFamily: fonts.sansSemiBold }}>Your request is in</Text>
              <Text variant="second" tone="muted">
                {req.status === "pending"
                  ? `Sent ${day(req.created_at)}. If you still meet everything, you'll get the tick on ${day(req.decide_after)}.`
                  : `Sent ${day(req.created_at)}. We're taking a closer look, which can take a little longer.`}
              </Text>
            </View>
          ) : (
            <>
              {req?.status === "rejected" && (
                <View style={[styles.state, { backgroundColor: colors.secondary }]}>
                  <Text style={{ fontFamily: fonts.sansSemiBold }}>Your last request wasn't approved</Text>
                  <Text variant="second" tone="muted">
                    {req.reject_reason ?? "You can ask again 30 days after the answer."}
                  </Text>
                </View>
              )}
              <Field label="Anything we should know? (optional)" value={note} onChangeText={setNote} maxLength={300} multiline />
              <Button label="Ask to be verified" size="lg" full loading={busy} disabled={!c.all_met} onPress={ask} />
              {!c.all_met && (
                <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
                  You can ask once every line has a tick.
                </Text>
              )}
            </>
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 20, alignItems: "center", gap: 10, marginBottom: 18 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  state: { borderRadius: radius.field, padding: 14, gap: 4 },
});
