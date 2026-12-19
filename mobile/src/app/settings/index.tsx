import { router } from "expo-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, TextInput, View } from "react-native";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { ChatSettings } from "@/components/chat/ChatSettings";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Group, Row } from "@/components/settings/Group";
import { emailSupport, SUPPORT_EMAIL } from "@/lib/links";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { canLock, unlock } from "@/lib/biometrics";
import { scheduleReminders } from "@/lib/reminders";

const LOCK_AFTER = [
  { value: 0, label: "Straight away" },
  { value: 60, label: "After 1 minute" },
  { value: 300, label: "After 5 minutes" },
  { value: 1800, label: "After 30 minutes" },
];
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { WEB_URL } from "@/lib/links";
import { setPref, usePrefs } from "@/lib/prefs";
import { reportProblem } from "@/lib/sentry";
import { useMyProfile, useSession } from "@/lib/session";
import { VisibilityChoice } from "@/components/BirthdayPicker";
import { FRIENDS_VISIBILITY, saveMyFriendsVisibility, useMyFriendsVisibility, type FriendsVisibility } from "@/lib/people";
import { playSound } from "@/lib/sounds";
import { signOut } from "@/lib/push";
import { appVersion } from "@/lib/app-version";
import * as Updates from "expo-updates";
import { checkForUpdate } from "@/lib/updates";
import { CURRENT_UPDATE } from "@/lib/releases";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme, type ThemePref } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** Settings: your profile card, then groups of rows; the one red action is last. */
export default function Settings() {
  const toggleLock = async (on: boolean) => {
    if (!on) {
      // Turning it off asks too, so someone holding your phone can't.
      if (await unlock("Turn off fingerprint lock")) setPref("appLock", false);
      return;
    }
    if (!(await canLock())) {
      toast.show("Set up a fingerprint, face or screen lock in your phone's settings first.", "error");
      return;
    }
    if (await unlock("Turn on fingerprint lock")) setPref("appLock", true);
  };

  const { colors, pref, setPref: setTheme } = useTheme();
  const prefs = usePrefs();
  const profile = useMyProfile().data;
  const email = useSession().session?.user.email ?? "";
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatSettings, setChatSettings] = useState(false);
  const qc = useQueryClient();
  const me = profile?.id ?? null;
  const friendsVis = useMyFriendsVisibility(me);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const saveFriendsVis = async (v: FriendsVisibility) => {
    if (!me) return;
    const before = friendsVis.data;
    qc.setQueryData(["friends-visibility", me], v);
    try {
      await saveMyFriendsVisibility(me, v);
      setFriendsOpen(false);
      toast.show(`Friends list: ${FRIENDS_VISIBILITY.find((o) => o.value === v)?.label}`);
    } catch (e) {
      qc.setQueryData(["friends-visibility", me], before);
      toast.show(friendlyError(e), "error");
    }
  };
  // "Let others share to their story" (profiles.allow_reshare, on unless you turn it off).
  const reshare = useQuery({
    queryKey: ["allow-reshare", me],
    enabled: !!me,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("allow_reshare").eq("id", me!).maybeSingle();
      return error ? true : data?.allow_reshare !== false;
    },
  });
  const saveReshare = async (on: boolean) => {
    if (!me) return;
    qc.setQueryData(["allow-reshare", me], on);
    const { error } = await supabase.from("profiles").update({ allow_reshare: on }).eq("id", me);
    if (error) {
      qc.setQueryData(["allow-reshare", me], !on);
      toast.show(friendlyError(error), "error");
    }
  };

  const resetPassword = async () => {
    if (!email) return;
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

      <Group title="CHATS" index={4}>
        <Row icon="MessageCircle" label="Chats" second="Privacy, notifications, sounds and media" onPress={() => setChatSettings(true)} />
      </Group>

      <Group title="CALLS" index={4}>
        <Row
          icon="Video"
          label="Use less data on calls"
          second={
            prefs.callsLowData ? "Video calls send and show smaller video" : "Video calls use the best quality your connection allows"
          }
          trailing={<Switch label="Use less data on calls" value={prefs.callsLowData} onChange={(v) => setPref("callsLowData", v)} />}
        />
      </Group>

      <Group title="REMINDERS" index={4}>
        <Row
          icon="Cake"
          label="Friends' birthdays"
          second="A note at 9 AM when a friend has a birthday"
          trailing={
            <Switch
              label="Friends' birthdays"
              value={prefs.birthdayReminders}
              onChange={(v) => {
                setPref("birthdayReminders", v);
                if (me) scheduleReminders(me, true).catch(() => {});
              }}
            />
          }
        />
        <Row
          icon="History"
          label="Memories"
          second="A note at 9:30 AM on days you have memories"
          trailing={
            <Switch
              label="Memories"
              value={prefs.memoryReminders}
              onChange={(v) => {
                setPref("memoryReminders", v);
                if (me) scheduleReminders(me, true).catch(() => {});
              }}
            />
          }
        />
      </Group>

      <Group title="PRIVACY" index={5}>
        <Row
          icon="Lock"
          label="Fingerprint lock"
          second={
            prefs.appLock
              ? `Ember asks for your fingerprint or face when it opens${prefs.appLockAfter ? ` and after ${prefs.appLockAfter >= 60 ? `${prefs.appLockAfter / 60} min` : `${prefs.appLockAfter} s`} away` : ""}`
              : "Ask for your fingerprint, face or phone PIN to open Ember"
          }
          trailing={<Switch label="Fingerprint lock" value={prefs.appLock} onChange={toggleLock} />}
        />
        {prefs.appLock && (
          <Row
            icon="Timer"
            label="Lock after"
            second={LOCK_AFTER.find((o) => o.value === prefs.appLockAfter)?.label ?? "1 minute"}
            onPress={() => {
              const i = LOCK_AFTER.findIndex((o) => o.value === prefs.appLockAfter);
              setPref("appLockAfter", LOCK_AFTER[(i + 1) % LOCK_AFTER.length].value);
            }}
          />
        )}
        <Row
          icon="Star"
          label="Close friends"
          second="Who sees the stories you share to Close friends"
          onPress={() => router.push("/close-friends")}
        />
        {friendsVis.data != null && (
          <Row
            icon="Users"
            label="Who can see your friends list"
            second={FRIENDS_VISIBILITY.find((o) => o.value === friendsVis.data)?.label ?? "Friends"}
            onPress={() => setFriendsOpen(true)}
          />
        )}
        <Row
          icon="RefreshCw"
          label="Let others share to their story"
          second="Friends can put your public posts and your stories on their own story, with your name"
          trailing={<Switch label="Let others share to their story" value={reshare.data !== false} onChange={saveReshare} />}
        />
      </Group>

      <Group title="ACCOUNT" index={6}>
        <Row icon="KeyRound" label="Change password" second="We'll email you a link to choose a new one" onPress={resetPassword} />
        <Row
          icon="Flag"
          label="Report a problem"
          second={prefs.shakeToReport ? "Or shake your phone, on any screen" : "Tell us what went wrong"}
          onPress={reportProblem}
        />
        <Row
          icon="Smartphone"
          label="Shake to report a problem"
          second="Shake your phone on any screen to open Report a problem"
          trailing={<Switch label="Shake to report a problem" value={prefs.shakeToReport} onChange={(v) => setPref("shakeToReport", v)} />}
        />
        <Row icon="Mail" label="Email support" second={SUPPORT_EMAIL} onPress={() => emailSupport("Ember help")} />
        <Row icon="FileText" label="Terms of Service" onPress={() => router.push({ pathname: "/legal/[doc]", params: { doc: "terms" } })} />
        <Row icon="Shield" label="Privacy Policy" onPress={() => router.push({ pathname: "/legal/[doc]", params: { doc: "privacy" } })} />
        <Row icon="LogOut" label="Log out" onPress={() => signOut()} />
      </Group>

      <Group title="ABOUT" index={7}>
        <Row icon="Crown" label="Ember Pro" second="No ads, a ring on your photo and more" onPress={() => router.push("/pro")} />
        {!profile?.is_verified && (
          <Row icon="BadgeCheck" label="Get verified" second="The free tick that shows it's really you" onPress={() => router.push("/verify")} />
        )}
        <Row
          icon="Info"
          label="About Ember and what's new"
          second={`Update ${CURRENT_UPDATE} · version ${appVersion()}`}
          onPress={() => router.push("/settings/about")}
        />
      </Group>

      <Group title="DANGER ZONE" index={8}>
        <Row
          icon="Trash2"
          label="Delete your account"
          second="Your profile, posts, messages and photos, for good"
          danger
          onPress={() => setDeleting(true)}
        />
      </Group>

      <AppVersion />

      <ChatSettings open={chatSettings} onClose={() => setChatSettings(false)} />

      <Sheet open={friendsOpen} onClose={() => setFriendsOpen(false)} height="fit">
        <View style={{ paddingHorizontal: 20, gap: 14, paddingBottom: 16 }}>
          <Text variant="sectionTitle">Who can see your friends list</Text>
          <Text variant="body" tone="muted">
            Everyone still sees how many friends you have, and the friends they share with you.
          </Text>
          <VisibilityChoice value={friendsVis.data ?? "friends"} onChange={(v) => saveFriendsVis(v)} options={FRIENDS_VISIBILITY} />
        </View>
      </Sheet>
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
  const update = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.updateId ? ` · ${Updates.updateId.slice(0, 7)}` : "";
  return (
    <Text variant="second" tone="muted" style={{ textAlign: "center", paddingVertical: 18 }}>
      Ember {appVersion()} · update {CURRENT_UPDATE}
      {update}
    </Text>
  );
}
