/**
 * Where a "reset your password" link lands when Ember is installed: you're signed in from the
 * link, and choose a new password here.
 */
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { supabase } from "@/lib/supabase";

export default function NewPassword() {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (password.length < 8) return toast.show("Use at least 8 characters for your password.", "error");
    if (password !== again) return toast.show("The two passwords don't match.", "error");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.show("Password changed");
      router.replace("/");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen title="New password" padded>
      <Animated.View entering={FadeInDown.duration(300)} style={{ gap: 14, marginTop: 12 }}>
        <Text variant="body" tone="muted">
          Choose a new password for your Ember account.
        </Text>
        <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        <Field label="Type it again" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        <View style={{ marginTop: 6 }}>
          <Button label="Save password" full size="lg" loading={busy} onPress={save} />
        </View>
      </Animated.View>
    </Screen>
  );
}
