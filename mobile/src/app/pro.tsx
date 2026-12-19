/**
 * Ember Pro: no ads in the feed or Reels, for a month or a year. Shows when your Pro ends, or the
 * prices with a button for each (paid by card through Flutterwave).
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { naira, useAdSettings } from "@/lib/ads";
import { buyPro, usePro, useRefreshPro, type ProPlan } from "@/lib/pro";
import { useMyProfile } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { ACCENTS, useTheme, type Accent } from "@/theme/ThemeProvider";
import { PressableScale } from "@/components/PressableScale";
import { fonts, radius } from "@/theme/tokens";

const PERKS = [
  "No ads in your feed or Reels",
  "A soft glow around your profile photo, seen by everyone",
  "A Pro crown by your name",
  "Your own colour for Ember's buttons and highlights",
  "20% off boosting your posts and reels",
];

export default function Pro() {
  const { colors, scheme, accent, setAccent } = useTheme();
  const toast = useToast();
  const me = useMyProfile().data?.id ?? null;
  const pro = usePro(me);
  const settings = useAdSettings();
  const refresh = useRefreshPro();
  const [busy, setBusy] = useState<ProPlan | null>(null);
  const month = settings.data?.pro_month_price ?? null;
  const year = settings.data?.pro_year_price ?? null;
  const until = pro.data ?? null;

  const buy = async (plan: ProPlan) => {
    if (busy) return;
    setBusy(plan);
    try {
      const paid = await buyPro(plan);
      refresh();
      toast.show(paid ? "You have Ember Pro. Enjoy Ember with no ads." : "The payment hasn't gone through yet. If you paid, it shows here in a minute.");
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen title="Ember Pro" back padded>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.badge, { backgroundColor: colors.primary }]}>
          <Icon name="Crown" size={26} color="#fff" solid />
        </View>
        <Text variant="sectionTitle">Ember with no ads</Text>
        <View style={{ gap: 10, alignSelf: "stretch" }}>
          {PERKS.map((p) => (
            <View key={p} style={styles.perk}>
              <Icon name="Check" size={18} color={colors.primary} />
              <Text>{p}</Text>
            </View>
          ))}
        </View>
      </View>

      {until ? (
        <View style={[styles.state, { backgroundColor: colors.secondary }]}>
          <Text style={{ fontFamily: fonts.sansSemiBold }}>You have Ember Pro</Text>
          <Text variant="second" tone="muted">
            Until {until.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}. Buying again adds to the time you have.
          </Text>
        </View>
      ) : null}

      {until ? (
        <View style={{ gap: 10, marginBottom: 16 }}>
          <Text style={{ fontFamily: fonts.sansSemiBold }}>Your colour</Text>
          <View style={styles.swatches}>
            {(Object.keys(ACCENTS) as Accent[]).map((k) => {
              const on = accent === k;
              return (
                <PressableScale
                  key={k}
                  scaleTo={0.9}
                  onPress={() => setAccent(k)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={ACCENTS[k].label}
                  style={styles.swatchWrap}
                >
                  <View style={[styles.swatch, { backgroundColor: ACCENTS[k][scheme], borderColor: on ? colors.foreground : "transparent" }]}>
                    {on && <Icon name="Check" size={18} color="#fff" />}
                  </View>
                  <Text variant="second" tone={on ? undefined : "muted"}>
                    {ACCENTS[k].label}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
      ) : null}

      {month || year ? (
        <View style={{ gap: 10 }}>
          {month ? (
            <Button label={`${naira(month)} for a month`} size="lg" full loading={busy === "month"} onPress={() => buy("month")} />
          ) : null}
          {year ? (
            <Button
              label={`${naira(year)} for a year${month && month * 12 - year > 0 ? `, saves ${naira(month * 12 - year)}` : ""}`}
              size="lg"
              full
              variant={month ? "outline" : "ink"}
              loading={busy === "year"}
              onPress={() => buy("year")}
            />
          ) : null}
          <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
            Paid once by card or bank transfer through Flutterwave. It doesn't renew by itself.
          </Text>
        </View>
      ) : (
        <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
          Ember Pro is coming soon.
        </Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: 20, alignItems: "center", gap: 14, marginBottom: 16 },
  badge: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  perk: { flexDirection: "row", alignItems: "center", gap: 10 },
  swatches: { flexDirection: "row", justifyContent: "space-between" },
  swatchWrap: { alignItems: "center", gap: 6 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  state: { borderRadius: radius.field, padding: 14, gap: 4, marginBottom: 16 },
});
