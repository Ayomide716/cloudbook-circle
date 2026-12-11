import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Group, Row } from "@/components/settings/Group";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { WEB_URL } from "@/lib/links";
import { setPref, usePrefs } from "@/lib/prefs";
import { reportProblem } from "@/lib/sentry";
import { useMyProfile, useSession, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { signOut } from "@/lib/push";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { checkForUpdate } from "@/lib/updates";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme, type ThemePref } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** Settings: your profile card, then groups of rows; the one red action is last. */
export default function Settings() {
  const { colors, pref, setPref: setTheme } = useTheme();
  const prefs = usePrefs();
  const me = useUserId();
  const profile = useMyProfile().data;
  const email = useSession().session?.user.email ?? "";
  const toast = useToast();
  const qc = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const privacy = useQuery({
    queryKey: ["privacy", me],
    enabled: !!me,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("hide_last_seen, read_receipts").eq("id", me!).maybeSingle();
      return { hideLastSeen: !!data?.hide_last_seen, readReceipts: data?.read_receipts !== false };
    },
  });
  const setPrivacy = async (patch: { hide_last_seen?: boolean; read_receipts?: boolean }) => {
    qc.setQueryData(["privacy", me], (p: { hideLastSeen: boolean; readReceipts: boolean } | undefined) =>
      p ? { hideLastSeen: patch.hide_last_seen ?? p.hideLastSeen, readReceipts: patch.read_receipts ?? p.readReceipts } : p
    );
    const { error } = await supabase.from("profiles").update(patch).eq("id", me!);
    if (error) {
      toast.show(friendlyError(error), "error");
      qc.invalidateQueries({ queryKey: ["privacy", me] });
    }
  };

  const resetPassword = async () => {
    if (!email) return;
    haptic.light();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${WEB_URL}/reset-password` });
    toast.show(error ? friendlyError(error) : `We've emailed a link to ${email}`, error ? "error" : "default");
  };

  const deleteAccount = async () => {
    if (confirm !== "DELETE" || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("delete_my_account");
    setBusy(false);
    if (error) return toast.show(friendlyError(error), "error");
    setDeleting(false);
    await signOut();
  };

  return (
    <Screen title="Settings" back>
      <PressableScale
        scaleTo={0.985}
        onPress={() => router.push("/settings/profile")}
        style={[styles.card, { borderColor: colors.border }]}
      >
        <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={56} />
        <View style={{ flex: 1 }}>
          <Text variant="name" style={{ fontSize: 17 }}>
            {profile?.full_name ?? "Your profile"}
          </Text>
          <Text variant="second" tone="muted" numberOfLines={1}>
            {email || "Edit your name, photo and details"}
          </Text>
        </View>
        <Icon name="ChevronRight" size={18} color={colors.mutedForeground} />
      </PressableScale>

      <Group title="APPEARANCE" index={1}>
        <View style={styles.chips}>
          <Chips
            scroll={false}
            value={pref}
            onChange={(v: ThemePref) => setTheme(v)}
            options={[
              { value: "system", label: "Phone setting" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </View>
      </Group>

      <Group title="SOUNDS" index={2}>
        <Row
          icon="Volume2"
          label="Send and posted sounds"
          second="A soft swoosh when you send, a chime when you post"
          trailing={
            <Switch
              label="Send and posted sounds"
              value={prefs.keySounds}
              onChange={(v) => {
                setPref("keySounds", v);
                if (v) playSound("send");
              }}
            />
          }
        />
        <Row
          icon="Sparkles"
          label="Sounds on taps"
          second="Likes, refreshing and messages arriving"
          trailing={
            <Switch
              label="Sounds on taps"
              value={prefs.tapSounds}
              onChange={(v) => {
                setPref("tapSounds", v);
                if (v) setTimeout(() => playSound("like"), 60);
              }}
            />
          }
        />
      </Group>

      <Group title="UPDATES" index={3}>
        <Row
          icon="Download"
          label="Update on mobile data"
          second={prefs.updatesOnMobileData ? "Updates download on any connection" : "Updates wait for Wi-Fi, to save your data"}
          trailing={
            <Switch
              label="Update on mobile data"
              value={prefs.updatesOnMobileData}
              onChange={(v) => {
                setPref("updatesOnMobileData", v);
                if (v) checkForUpdate(true);
              }}
            />
          }
        />
      </Group>

      <Group title="PRIVACY" index={4}>
        <Row
          icon="Clock"
          label="Show when you were last online"
          second="If you hide yours, you won't see other people's either"
          trailing={
            <Switch
              label="Show when you were last online"
              value={!privacy.data?.hideLastSeen}
              onChange={(v) => setPrivacy({ hide_last_seen: !v })}
            />
          }
        />
        <Row
          icon="CheckCircle2"
          label="Read receipts"
          second="Let people see when you've read their messages"
          trailing={
            <Switch label="Read receipts" value={!!privacy.data?.readReceipts} onChange={(v) => setPrivacy({ read_receipts: v })} />
          }
        />
      </Group>

      <Group title="ACCOUNT" index={5}>
        <Row icon="KeyRound" label="Change password" second="We'll email you a link to choose a new one" onPress={resetPassword} />
        <Row icon="Flag" label="Report a problem" second="Or shake your phone, on any screen" onPress={reportProblem} />
        <Row icon="FileText" label="Terms of Service" onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/terms`)} />
        <Row icon="Shield" label="Privacy Policy" onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/privacy`)} />
        <Row icon="LogOut" label="Log out" onPress={() => signOut()} />
      </Group>

      <Group title="DANGER ZONE" index={6}>
        <Row
          icon="Trash2"
          label="Delete your account"
          second="Your profile, posts, messages and photos, for good"
          danger
          onPress={() => setDeleting(true)}
        />
      </Group>

      <AppVersion />

      <Sheet open={deleting} onClose={() => setDeleting(false)} height="fit">
        <View style={{ paddingHorizontal: space.page, gap: 12 }}>
          <Text variant="sectionTitle">Delete your account?</Text>
          <Text variant="body" tone="muted">
            This removes your profile, posts, reels, stories, messages and photos straight away. It can't be undone.
          </Text>
          <Text variant="second">Type DELETE to confirm.</Text>
          <TextInput
            value={confirm}
            onChangeText={setConfirm}
            autoCapitalize="characters"
            placeholder="DELETE"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.input, { borderColor: colors.input, color: colors.foreground }]}
          />
          <Button
            label="Delete my account"
            variant="destructive"
            full
            loading={busy}
            disabled={confirm !== "DELETE"}
            onPress={deleteAccount}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: 6,
    marginHorizontal: space.page,
  },
  chips: { paddingVertical: 12, marginHorizontal: -space.page + 14 },
  input: {
    height: 46,
    borderRadius: radius.field,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontFamily: fonts.sansMedium,
    fontSize: 16,
    letterSpacing: 1,
  },
});

/** "Ember 1.0.0 · update 3f9a2c1" at the bottom: shows which over-the-air update the app is running. */
function AppVersion() {
  const update = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.updateId ? ` · update ${Updates.updateId.slice(0, 7)}` : "";
  return (
    <Text variant="second" tone="muted" style={{ textAlign: "center", paddingVertical: 18 }}>
      Ember {Constants.expoConfig?.version ?? ""}
      {update}
    </Text>
  );
}
