import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { WEB_URL } from "@/lib/links";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, space } from "@/theme/tokens";

/**
 * Forgot password: we email a reset link. The link opens Ember's website, where the new
 * password is chosen; then you log in here with it.
 */
export default function Forgot() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  useSystemBars();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    const to = email.trim();
    if (!to) return toast.show("Enter the email you signed up with.", "error");
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(to, { redirectTo: `${WEB_URL}/reset-password` });
      if (error) throw error;
      haptic.success();
      setSentTo(to);
      setWait(30);
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 32 }]}
      >
        <BackButton />
        {sentTo ? (
          <View style={{ marginTop: 40 }}>
            <Animated.View
              entering={ZoomIn.springify().stiffness(300).damping(22)}
              style={[styles.tile, { backgroundColor: colors.primary }]}
            >
              <Icon name="Mail" size={28} color={colors.primaryForeground} />
            </Animated.View>
            <Animated.View entering={FadeInDown.delay(80).duration(420).easing(ease.out)}>
              <Text variant="pageTitle" style={{ marginTop: 20 }}>
                Check your email
              </Text>
              <Text variant="body" tone="muted" style={{ marginTop: 6 }}>
                We sent a reset link to <Text variant="name">{sentTo}</Text>. Open it to choose a new password, then log in here.
              </Text>
              <View style={{ marginTop: 24 }}>
                <Button
                  label={wait > 0 ? `Send again in ${wait}s` : "Send again"}
                  variant="outline"
                  size="lg"
                  full
                  disabled={wait > 0}
                  loading={busy}
                  onPress={send}
                />
              </View>
            </Animated.View>
          </View>
        ) : (
          <Animated.View entering={FadeInDown.duration(420).easing(ease.out)} style={{ marginTop: 28, gap: 16 }}>
            <View>
              <Text variant="pageTitle">Forgot your password?</Text>
              <Text variant="body" tone="muted" style={{ marginTop: 4 }}>
                Enter your email and we'll send you a link to choose a new one.
              </Text>
            </View>
            <Field
              label="Email"
              icon="Mail"
              placeholder="you@example.com"
              keyboardType="email-address"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="send"
              value={email}
              onChangeText={setEmail}
              onSubmitEditing={send}
            />
            <Button label="Send reset link" size="lg" full loading={busy} onPress={send} />
          </Animated.View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: space.xl },
  tile: { width: 64, height: 64, borderRadius: radius.tile, alignItems: "center", justifyContent: "center" },
});
