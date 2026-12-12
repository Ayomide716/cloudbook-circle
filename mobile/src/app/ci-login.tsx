/**
 * For the automatic emulator check only (builds made with EXPO_PUBLIC_REVIEW=1): signs in the
 * test account whose email and password the check passes in, so it can photograph the screens
 * behind sign-in. It's the same as typing them into Log in; elsewhere it just goes Home.
 */
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/Text";
import { supabase } from "@/lib/supabase";

const ON = process.env.EXPO_PUBLIC_REVIEW === "1";

export default function CiLogin() {
  const { email, password } = useLocalSearchParams<{ email?: string; password?: string }>();
  const [msg, setMsg] = useState("Signing in…");
  useEffect(() => {
    if (!ON || !email || !password) return;
    supabase.auth.signInWithPassword({ email, password }).then(({ error }) => {
      if (error) setMsg(`Sign-in failed: ${error.message}`);
      else setTimeout(() => router.replace("/"), 500);
    });
  }, [email, password]);
  if (!ON) return <Redirect href="/" />;
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Text variant="body">{msg}</Text>
    </View>
  );
}
