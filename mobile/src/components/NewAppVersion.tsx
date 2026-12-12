/**
 * "A new version of Ember is ready": shown a few seconds after opening when a newer app (a new
 * install, not an over-the-air update) has been released. Download opens the APK in the browser,
 * which hands it to Android's installer. "Later" waits three days before asking again.
 */
import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { appVersion, findNewApp, type NewApp } from "@/lib/app-version";
import { getPrefs, prefsReady, setPref } from "@/lib/prefs";

const DAYS_3 = 3 * 24 * 60 * 60 * 1000;

export function NewAppVersion() {
  const [found, setFound] = useState<NewApp | null>(null);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      await prefsReady;
      const app = await findNewApp();
      if (!alive || !app) return;
      const later = getPrefs().laterApk;
      if (later && later.version === app.version && Date.now() - later.at < DAYS_3) return;
      setFound(app);
    }, 6000);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);
  if (!found) return null;
  const later = () => {
    setPref("laterApk", { version: found.version, at: Date.now() });
    setFound(null);
  };
  const mb = found.size ? ` · ${Math.round(found.size / 1_000_000)} MB` : "";
  const notes = found.notes
    .split("\n")
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter((l) => l && !l.startsWith("#"))
    .slice(0, 5);
  return (
    <Sheet open onClose={later} height="fit">
      <View style={{ paddingHorizontal: 20, gap: 8, paddingBottom: 12 }}>
        <Text variant="second" tone="primary" style={{ fontFamily: "Figtree-SemiBold" }}>
          New version {found.version}
          {mb}
        </Text>
        <Text variant="sectionTitle">A new Ember is ready to install</Text>
        <Text variant="second" tone="muted">
          You're on {appVersion()}. Install the new one over this app: your chats and settings stay.
        </Text>
        {notes.map((h) => (
          <View key={h} style={{ flexDirection: "row", gap: 8 }}>
            <Text variant="body" tone="muted">
              •
            </Text>
            <Text variant="second" style={{ flex: 1 }}>
              {h}
            </Text>
          </View>
        ))}
        <View style={{ gap: 8, marginTop: 8 }}>
          <Button
            label="Download"
            full
            onPress={() => {
              Linking.openURL(found.url).catch(() => {});
              setFound(null);
            }}
          />
          <Button label="Later" variant="soft" full onPress={later} />
        </View>
      </View>
    </Sheet>
  );
}
