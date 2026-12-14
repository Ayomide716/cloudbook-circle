/**
 * About Ember: which version and update you're on, a button to check for a newer one, what each
 * update brought (newest first) and what Ember does.
 */
import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { Wordmark } from "@/components/Wordmark";
import { CURRENT_UPDATE, FEATURES, RELEASES } from "@/lib/releases";
import { checkNow, restartOnUpdate, type CheckResult } from "@/lib/updates";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

const SAID: Record<CheckResult, string> = {
  ready: "A new update is ready. Restart Ember to start using it.",
  latest: "You're on the latest update.",
  offline: "You're offline. Connect and try again.",
  failed: "Couldn't check just now. Please try again in a moment.",
};

export default function About() {
  const { colors } = useTheme();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  // The installed app's own version: an over-the-air update carries the newest app.json, which can
  // name an APK that isn't installed yet.
  const version = Application.nativeApplicationVersion ?? "1.0.0";
  const build = Application.nativeBuildVersion;
  const running = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.updateId ? Updates.updateId.slice(0, 7) : null;
  const when = Updates.createdAt ? Updates.createdAt.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;

  const check = async () => {
    setChecking(true);
    setResult(await checkNow());
    setChecking(false);
  };

  return (
    <Screen title="About Ember" back padded>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Wordmark />
        <Text variant="sectionTitle" style={{ marginTop: 6 }}>
          Update {CURRENT_UPDATE}
        </Text>
        <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
          Version {version}
          {build ? ` (build ${build})` : ""}
          {running ? ` · ${running}` : ""}
          {when ? ` · ${when}` : ""}
        </Text>
        <View style={{ alignSelf: "stretch", marginTop: 12, gap: 8 }}>
          {result === "ready" ? (
            <Button label="Restart to update" icon="RefreshCw" full onPress={restartOnUpdate} />
          ) : (
            <Button label="Check for updates" icon="Download" variant="soft" full loading={checking} onPress={check} />
          )}
          {result && (
            <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
              {SAID[result]}
            </Text>
          )}
        </View>
      </View>

      <Text variant="sectionTitle" style={styles.heading}>
        What's new
      </Text>
      {RELEASES.map((r) => (
        <View key={r.update} style={[styles.release, { borderColor: colors.border }]}>
          <View style={styles.releaseTop}>
            <Text variant="name">Update {r.update}</Text>
            {r.update === CURRENT_UPDATE && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={styles.badgeText} color={colors.primaryForeground}>
                  You're on this one
                </Text>
              </View>
            )}
            <Text variant="second" tone="muted" style={{ marginLeft: "auto" }}>
              {r.date}
            </Text>
          </View>
          <Text variant="body" style={{ fontFamily: fonts.sansSemiBold }}>
            {r.title}
          </Text>
          {r.highlights.map((h) => (
            <View key={h} style={styles.point}>
              <Text variant="body" tone="muted">
                •
              </Text>
              <Text variant="second" style={{ flex: 1 }}>
                {h}
              </Text>
            </View>
          ))}
        </View>
      ))}

      <Text variant="sectionTitle" style={styles.heading}>
        What you can do on Ember
      </Text>
      {FEATURES.map((f) => (
        <View key={f.title} style={styles.feature}>
          <View style={[styles.featureIcon, { backgroundColor: colors.secondary }]}>
            <Icon name={f.icon as IconName} size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="name">{f.title}</Text>
            <Text variant="second" tone="muted">
              {f.body}
            </Text>
          </View>
        </View>
      ))}
      <View style={{ height: 30 }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", padding: 18, borderRadius: radius.card, borderWidth: 1, gap: 2, marginTop: 6 },
  heading: { marginTop: 26, marginBottom: 6 },
  release: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 6 },
  releaseTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeText: { fontFamily: fonts.sansSemiBold, fontSize: 11 },
  point: { flexDirection: "row", gap: 8 },
  feature: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  featureIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
});
