/**
 * "What's new in update N", once, the first time Ember opens on a new update. Close it and it
 * doesn't come back until the next update. The full list is in Settings > About Ember.
 */
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { getPrefs, prefsReady, setPref } from "@/lib/prefs";
import { CURRENT_UPDATE, RELEASES } from "@/lib/releases";

export function WhatsNew() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    prefsReady.then(() => {
      // A moment after opening, so it doesn't land on top of the splash.
      setTimeout(() => alive && getPrefs().seenUpdate < CURRENT_UPDATE && setOpen(true), 2500);
    });
    return () => {
      alive = false;
    };
  }, []);
  const release = RELEASES.find((r) => r.update === CURRENT_UPDATE);
  const close = () => {
    setOpen(false);
    setPref("seenUpdate", CURRENT_UPDATE);
  };
  if (!release) return null;
  return (
    <Sheet open={open} onClose={close} height="fit">
      <View style={{ paddingHorizontal: 20, gap: 8, paddingBottom: 12 }}>
        <Text variant="second" tone="primary" style={{ fontFamily: "Figtree-SemiBold" }}>
          What's new in update {release.update}
        </Text>
        <Text variant="sectionTitle">{release.title}</Text>
        {release.highlights.slice(0, 6).map((h) => (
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
          <Button label="Got it" full onPress={close} />
          <Button
            label="See everything new"
            variant="soft"
            full
            onPress={() => {
              close();
              router.push("/settings/about");
            }}
          />
        </View>
      </View>
    </Sheet>
  );
}
