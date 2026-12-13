import { router } from "expo-router";
import { commitAutofill } from "../../../modules/ember-media";
import { useRef, useState, type ComponentRef } from "react";
import * as IntentLauncher from "expo-intent-launcher";
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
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
import { WEB_URL } from "@/lib/links";
import { finishGoogle, forgetGoogleAccount, googleReady, pickGoogleAccount } from "@/lib/google-auth";
import { useConfirm } from "@/components/Confirm";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, spring } from "@/theme/tokens";
import { GoogleG } from "@/components/GoogleG";
import { Avatar } from "@/components/Avatar";
import { arriveFresh, cancelAdding, removeAccount, startAdding, switchTo, useSavedAccounts, type SavedAccount } from "@/lib/accounts";

/** Log in, or create an account (the name field folds open). */
export default function Login() {
  return <LoginScreen />;
}

/**
 * The log-in form. With `adding`, it signs in to another account while you're on one (Switch
 * account > Add account): the one you're on is kept on the phone to come back to.
 */
export function LoginScreen({ adding = false }: { adding?: boolean }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  useSystemBars();
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // After signing up, the address waiting for its confirmation link (a screen of its own).
  const [waiting, setWaiting] = useState<string | null>(null);
  const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
  const passRef = useRef<ComponentRef<typeof TextInput>>(null);

  const { colors } = useTheme();
  const [googleBusy, setGoogleBusy] = useState(false);
  const confirm = useConfirm();
  const google = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      if (adding) await startAdding();
      const account = await pickGoogleAccount();
      // Always say which Google account came back before using it: on a phone with one Google
      // account Android picks it without asking, and that account may be someone else's.
      const yes =
        !!account &&
        (await confirm({
          title: `Continue as ${account.name ?? account.email}?`,
          body: `${account.email}\n\nThis is the Google account Android picked on this phone. If it isn't yours, choose Not me, then add your Google account in your phone's Settings > Accounts, or log in with your email.`,
          confirm: "Continue",
          cancel: "Not me",
        }));
      if (account && yes) await finishGoogle(account);
      else if (account) await forgetGoogleAccount();
      // Signed in: the app moves on by itself; a new account gets the welcome on Home.
      if (adding) await (account && yes ? arriveFresh() : cancelAdding());
    } catch (e) {
      if (adding) await cancelAdding();
      toast.show(friendlyError(e), "error");
    } finally {
      setGoogleBusy(false);
    }
  };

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
      if (adding) await startAdding();
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: tidyName(name) }, emailRedirectTo: `${WEB_URL}/auth/confirm` },
        });
        if (error) throw error;
        if (!data.session) {
          if (adding) await cancelAdding();
          setWaiting(email.trim());
        } else if (adding) await arriveFresh();
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        commitAutofill();
        if (adding) await arriveFresh();
      }
    } catch (e) {
      if (adding) await cancelAdding();
      const msg = friendlyError(e);
      if (/suspended/i.test(msg)) {
        // Say until when, if it's a suspension rather than a ban.
        const { data } = await supabase.rpc("account_block_for_email" as never, { _email: email.trim() } as never);
        const block = data as { kind?: string; until?: string } | null;
        if (block?.kind === "suspended" && block.until) {
          const until = new Date(block.until).toLocaleDateString(undefined, {
            day: "numeric",
            month: "long",
            hour: "numeric",
            minute: "2-digit",
          });
          toast.show(`This account is suspended until ${until}.`, "error");
          return;
        }
        if (block?.kind === "banned") return toast.show("This account has been banned by Ember's admins.", "error");
      }
      toast.show(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  if (waiting) return <CheckEmail email={waiting} onBack={() => setWaiting(null)} />;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 32 }]}
      >
        {adding && (
          <PressableScale
            hitSlop={10}
            style={[styles.close, { top: insets.top + 6 }]}
            accessibilityLabel="Close"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          >
            <Icon name="X" size={22} color={colors.foreground} />
          </PressableScale>
        )}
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
          <Text variant="pageTitle">{signup ? "Create your account" : adding ? "Add an account" : "Welcome back"}</Text>
          <Text variant="body" tone="muted" style={{ marginTop: 4 }}>
            {signup
              ? "It takes a minute, and it's free."
              : adding
                ? "Log in to another account. You can switch back any time from Menu."
                : "Log in to see what your people are up to."}
          </Text>
        </Animated.View>

        {!adding && !signup && <SavedAccounts onSignInAgain={(a) => a.email && setEmail(a.email)} />}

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
              {!signup && !adding && (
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
            {googleReady() && (
              <>
                <View style={styles.orRow}>
                  <View style={[styles.orLine, { backgroundColor: colors.border }]} />
                  <Text variant="second" tone="muted">
                    or
                  </Text>
                  <View style={[styles.orLine, { backgroundColor: colors.border }]} />
                </View>
                <PressableScale
                  scaleTo={0.98}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Google"
                  onPress={google}
                  disabled={googleBusy}
                  style={[styles.google, { borderColor: colors.border, opacity: googleBusy ? 0.6 : 1 }]}
                >
                  <GoogleG size={20} />
                  <Text variant="name">{googleBusy ? "Signing in…" : "Continue with Google"}</Text>
                </PressableScale>
              </>
            )}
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
          <Text variant="second" style={styles.link} onPress={() => router.push({ pathname: "/legal/[doc]", params: { doc: "terms" } })}>
            Terms of Service
          </Text>{" "}
          and{" "}
          <Text variant="second" style={styles.link} onPress={() => router.push({ pathname: "/legal/[doc]", params: { doc: "privacy" } })}>
            Privacy Policy
          </Text>
          .
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** After signing up: which address to check, and buttons to open the mail app or send it again. */
/** After logging out: the other accounts this phone still has, one tap to go back in. */
function SavedAccounts({ onSignInAgain }: { onSignInAgain: (a: SavedAccount) => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const accounts = useSavedAccounts();
  const [busy, setBusy] = useState<string | null>(null);
  if (accounts.length === 0) return null;
  const pick = async (a: SavedAccount) => {
    if (busy) return;
    setBusy(a.id);
    try {
      const result = await switchTo(a);
      if (result === "sign-in-again") {
        onSignInAgain(a);
        toast.show(`${a.name || "That account"} was signed out. Log in to it again below.`, "error");
      }
    } catch {
      toast.show("Couldn't open that account. Check your connection and try again.", "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Animated.View entering={FadeIn.duration(220)} style={[styles.saved, { borderColor: colors.border }]}>
      {accounts.map((a, i) => (
        <View key={a.id}>
          {i > 0 && <View style={[styles.savedHair, { backgroundColor: colors.border }]} />}
          <PressableScale scaleTo={0.985} style={styles.savedRow} onPress={() => pick(a)} accessibilityRole="button">
            <Avatar uri={a.avatar} name={a.name} size={40} />
            <View style={{ flex: 1 }}>
              <Text variant="name" numberOfLines={1}>
                Continue as {a.name || a.email}
              </Text>
              {!!a.email && !!a.name && (
                <Text variant="second" tone="muted" numberOfLines={1}>
                  {a.email}
                </Text>
              )}
            </View>
            {busy === a.id ? (
              <Text variant="second" tone="muted">
                Opening…
              </Text>
            ) : (
              <PressableScale hitSlop={10} onPress={() => removeAccount(a.id)} accessibilityLabel="Remove from this phone">
                <Icon name="X" size={16} color={colors.mutedForeground} />
              </PressableScale>
            )}
          </PressableScale>
        </View>
      ))}
    </Animated.View>
  );
}

function CheckEmail({ email, onBack }: { email: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { colors } = useTheme();
  const [sending, setSending] = useState(false);
  const [resent, setResent] = useState(false);
  const resend = async () => {
    setSending(true);
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${WEB_URL}/auth/confirm` } });
    setSending(false);
    if (error) return toast.show(friendlyError(error), "error");
    setResent(true);
  };
  const openMail = async () => {
    try {
      if (Platform.OS === "android") {
        await IntentLauncher.startActivityAsync("android.intent.action.MAIN", {
          category: "android.intent.category.APP_EMAIL",
          flags: 268435456,
        });
      } else {
        await Linking.openURL("message:");
      }
    } catch {
      toast.show("Open your email app to find the link.");
    }
  };
  return (
    <View style={[styles.flex, styles.page, { paddingTop: insets.top + 64, paddingBottom: insets.bottom + 24 }]}>
      <Animated.View entering={FadeInDown.duration(420).easing(ease.out)} style={{ flex: 1 }}>
        <View style={[styles.mailIcon, { backgroundColor: colors.secondary }]}>
          <Icon name="Mail" size={34} color={colors.primary} />
        </View>
        <Text variant="pageTitle" style={{ marginTop: 28 }}>
          Check your email
        </Text>
        <Text variant="body" tone="muted" style={{ marginTop: 10, lineHeight: 23 }}>
          We sent a link to{" "}
          <Text variant="body" style={{ fontFamily: fonts.sansSemiBold }}>
            {email}
          </Text>
          . Tap it to confirm your account, then come back here and log in.
        </Text>
        <Text variant="second" tone="muted" style={{ marginTop: 12 }}>
          It can take a minute. Check your spam folder too.
        </Text>
      </Animated.View>
      <View style={{ gap: 10 }}>
        <Button label="Open email app" size="lg" full onPress={openMail} />
        <Button
          label={resent ? "Sent again" : "Send the link again"}
          variant="outline"
          size="lg"
          full
          loading={sending}
          disabled={resent}
          onPress={resend}
        />
        <PressableScale style={styles.switchRow} onPress={onBack}>
          <Text variant="body" tone="muted">
            Wrong address?{" "}
            <Text variant="name" tone="primary">
              Go back
            </Text>
          </Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  orRow: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 2 },
  orLine: { flex: 1, height: StyleSheet.hairlineWidth },
  // Same shape as the large outline buttons (Create new account), so the three match.
  google: {
    height: 52,
    borderRadius: radius.field + 2,
    borderWidth: 1,
    backgroundColor: "transparent",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  flex: { flex: 1 },
  mailIcon: { width: 72, height: 72, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  page: { paddingHorizontal: space.xl },
  form: { marginTop: 28, gap: 16 },
  forgot: { alignSelf: "flex-end", marginTop: 8, paddingHorizontal: 2 },
  close: { position: "absolute", left: 14, padding: 4, zIndex: 2 },
  saved: { marginTop: 24, borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  savedRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  savedHair: { height: StyleSheet.hairlineWidth, marginLeft: 66 },
  switchRow: { alignItems: "center", paddingVertical: 8 },
  legal: { textAlign: "center", marginTop: 32 },
  link: { textDecorationLine: "underline" },
});
