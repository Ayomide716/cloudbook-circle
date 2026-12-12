/**
 * The link in Ember's "confirm your email" mail opens here when the app is installed. It
 * confirms the address, signs you in on this phone and starts the welcome.
 */
import type { EmailOtpType } from "@supabase/supabase-js";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

type Params = {
  token_hash?: string;
  type?: string;
  code?: string;
  access_token?: string;
  refresh_token?: string;
  error_description?: string;
};

const OTP_TYPES = ["email", "signup", "invite", "magiclink", "recovery", "email_change"];

export default function AuthConfirm() {
  const p = useLocalSearchParams<Params>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [why, setWhy] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (p.error_description) throw new Error(p.error_description);
        if (p.token_hash) {
          const type = (OTP_TYPES.includes(p.type ?? "") ? p.type : "email") as EmailOtpType;
          const { error } = await supabase.auth.verifyOtp({ token_hash: p.token_hash, type: type === "signup" ? "email" : type });
          if (error) throw error;
        } else if (p.access_token && p.refresh_token) {
          const { error } = await supabase.auth.setSession({ access_token: p.access_token, refresh_token: p.refresh_token });
          if (error) throw error;
        } else if (p.code) {
          const { error } = await supabase.auth.exchangeCodeForSession(p.code);
          if (error) throw error;
        } else {
          const { data } = await supabase.auth.getSession();
          if (!data.session) throw new Error("This link is missing its code.");
        }
        if (!alive) return;
        setState("done");
        setTimeout(() => alive && router.replace(p.type === "recovery" ? "/new-password" : "/welcome"), 900);
      } catch (e) {
        if (!alive) return;
        const msg = e instanceof Error ? e.message : "";
        setWhy(
          /expired|invalid/i.test(msg)
            ? "This link has expired or was already used. Sign in, and if your email still isn't confirmed, Ember can send a new link."
            : msg || "Ember couldn't confirm this link."
        );
        setState("failed");
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.body}>
        {state === "working" ? (
          <Animated.View entering={FadeIn} style={{ alignItems: "center", gap: 16 }}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text variant="body" tone="muted">
              Confirming your email…
            </Text>
          </Animated.View>
        ) : state === "done" ? (
          <Animated.View entering={ZoomIn.springify().damping(14)} style={{ alignItems: "center", gap: 16 }}>
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Icon name="Check" size={44} color={colors.primaryForeground} />
            </View>
            <Text style={styles.title}>{p.type === "recovery" ? "Link confirmed" : "You're in"}</Text>
            <Text variant="body" tone="muted" style={{ textAlign: "center" }}>
              {p.type === "recovery" ? "Now choose a new password." : "Your email is confirmed. Let's set up your profile."}
            </Text>
          </Animated.View>
        ) : (
          <Animated.View entering={FadeIn} style={{ alignItems: "center", gap: 12 }}>
            <Text style={styles.title}>Couldn't confirm</Text>
            <Text variant="body" tone="muted" style={{ textAlign: "center" }}>
              {why}
            </Text>
          </Animated.View>
        )}
      </View>
      {state === "failed" && (
        <View style={{ paddingHorizontal: space.page }}>
          <Button label="Go to sign in" full size="lg" onPress={() => router.replace("/")} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32 },
  badge: { width: 96, height: 96, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, textAlign: "center" },
});
