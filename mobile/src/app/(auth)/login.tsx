import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { nameProblem, tidyName } from "@shared/name-check";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Wordmark } from "@/components/Wordmark";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { WEB_URL } from "@/lib/links";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { ease, space, spring } from "@/theme/tokens";

/** Log in, or create an account (the name field folds open). */
export default function Login() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  useSystemBars();
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passRef = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (busy) return;
    if (signup) {
      const problem = nameProblem(name);
      if (problem) return toast.show(problem, "error");
      if (password.length < 8) return toast.show("Use at least 8 characters for your password.", "error");
    }
    if (!email.trim() || !password) return toast.show("Enter your email and password.", "error");
    setBusy(true);
    try {
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: tidyName(name) }, emailRedirectTo: `${WEB_URL}/` },
        });
        if (error) throw error;
        if (!data.session) toast.show(`Check ${email.trim()} for a link to finish signing up.`, "success");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
      haptic.success();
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
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 32 }]}
      >
        <Animated.View entering={FadeInDown.duration(460).easing(ease.out)}>
          <Wordmark size={34} />
          <Text variant="second" tone="muted" style={{ marginTop: 6 }}>
            Your people, closer.
          </Text>
        </Animated.View>

        <Animated.View
          layout={LinearTransition.springify().stiffness(spring.soft.stiffness).damping(spring.soft.damping)}
          style={{ marginTop: 40 }}
        >
          <Text variant="pageTitle">{signup ? "Create your account" : "Welcome back"}</Text>
          <Text variant="body" tone="muted" style={{ marginTop: 4 }}>
            {signup ? "It takes a minute, and it's free." : "Log in to see what your people are up to."}
          </Text>
        </Animated.View>

        <Animated.View
          layout={LinearTransition.springify().stiffness(spring.soft.stiffness).damping(spring.soft.damping)}
          style={styles.form}
        >
          {signup && (
            <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(160)}>
              <Field
                label="Your name"
                icon="User"
                placeholder="First name and surname"
                autoComplete="name"
                textContentType="name"
                autoCapitalize="words"
                returnKeyType="next"
                value={name}
                onChangeText={setName}
                onSubmitEditing={() => emailRef.current?.focus()}
                editable={!busy}
              />
            </Animated.View>
          )}
          <Animated.View
            layout={LinearTransition.springify().stiffness(spring.soft.stiffness).damping(spring.soft.damping)}
            style={{ gap: 16 }}
          >
            <Field
              ref={emailRef}
              label="Email"
              icon="Mail"
              placeholder="you@example.com"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              value={email}
              onChangeText={setEmail}
              onSubmitEditing={() => passRef.current?.focus()}
              editable={!busy}
            />
            <View>
              <Field
                ref={passRef}
                label="Password"
                icon="Lock"
                secret
                placeholder={signup ? "At least 8 characters" : "Your password"}
                autoComplete={signup ? "new-password" : "current-password"}
                textContentType={signup ? "newPassword" : "password"}
                autoCapitalize="none"
                returnKeyType="go"
                value={password}
                onChangeText={setPassword}
                onSubmitEditing={submit}
                editable={!busy}
              />
              {!signup && (
                <PressableScale
                  style={styles.forgot}
                  hitSlop={8}
                  onPress={() => router.push({ pathname: "/forgot", params: { email: email.trim() } })}
                >
                  <Text variant="chip" tone="primary">
                    Forgot password?
                  </Text>
                </PressableScale>
              )}
            </View>
            <Button label={signup ? "Create account" : "Log in"} size="lg" full loading={busy} onPress={submit} />
            {signup ? (
              <PressableScale style={styles.switchRow} onPress={() => setSignup(false)}>
                <Text variant="body" tone="muted">
                  Already have an account?{" "}
                  <Text variant="name" tone="primary">
                    Log in
                  </Text>
                </Text>
              </PressableScale>
            ) : (
              <Button label="Create new account" variant="outline" size="lg" full onPress={() => setSignup(true)} />
            )}
          </Animated.View>
        </Animated.View>

        <Text variant="second" tone="muted" style={styles.legal}>
          By continuing, you agree to our{" "}
          <Text variant="second" style={styles.link} onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/terms`)}>
            Terms of Service
          </Text>{" "}
          and{" "}
          <Text variant="second" style={styles.link} onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/privacy`)}>
            Privacy Policy
          </Text>
          .
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: space.xl },
  form: { marginTop: 28, gap: 16 },
  forgot: { alignSelf: "flex-end", marginTop: 8, paddingHorizontal: 2 },
  switchRow: { alignItems: "center", paddingVertical: 8 },
  legal: { textAlign: "center", marginTop: 32 },
  link: { textDecorationLine: "underline" },
});
