/**
 * Fingerprint lock: with it on in Settings, Ember asks for your fingerprint (or face, or the
 * phone's PIN) when it opens and when you come back after a while. A plain cover hides the
 * screen until then, including in the recent-apps view.
 */
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { unlock } from "@/lib/biometrics";
import { getPrefs, prefsReady, usePrefs } from "@/lib/prefs";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

export function AppLock({ signedIn }: { signedIn: boolean }) {
  const { colors } = useTheme();
  const prefs = usePrefs();
  const path = usePathname();
  const [locked, setLocked] = useState(false);
  const away = useRef<number | null>(null);
  const asking = useRef(false);

  const ask = async () => {
    if (asking.current) return;
    asking.current = true;
    const ok = await unlock("Unlock Ember");
    asking.current = false;
    if (ok) setLocked(false);
  };

  // Locked when Ember opens.
  useEffect(() => {
    prefsReady.then(() => {
      if (signedIn && getPrefs().appLock) {
        setLocked(true);
        ask();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (!signedIn || !getPrefs().appLock) return;
      if (s === "background") away.current = Date.now();
      if (s === "active" && away.current !== null) {
        const gone = (Date.now() - away.current) / 1000;
        away.current = null;
        // The fingerprint prompt itself sends Ember to the background for a moment: not a leave.
        if (!asking.current && gone >= getPrefs().appLockAfter) {
          setLocked(true);
          ask();
        }
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

  // A call that rings or is going on is never hidden behind the lock.
  if (!locked || !prefs.appLock || !signedIn || path === "/call" || path === "/group-call") return null;
  return (
    <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(220)} style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.background }]}>
      <Text style={styles.word}>ember.</Text>
      <Text variant="body" tone="muted">
        Ember is locked
      </Text>
      <View style={{ marginTop: 24, width: 220 }}>
        <Button label="Unlock" icon="Lock" full size="lg" onPress={ask} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 100, elevation: 100, alignItems: "center", justifyContent: "center", gap: 6 },
  word: { fontFamily: fonts.serif, fontSize: 44, marginBottom: 6 },
});
