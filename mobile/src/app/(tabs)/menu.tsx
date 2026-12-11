import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { Chips } from "@/components/Chips";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Group, Row } from "@/components/settings/Group";
import { reportProblem } from "@/lib/sentry";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Icon, type SolarName } from "@/icons/Icon";
import { setPref, usePrefs } from "@/lib/prefs";
import { useMyProfile } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { playSound } from "@/lib/sounds";
import { useTheme, type ThemePref } from "@/theme/ThemeProvider";
import { ease, radius, space, stagger } from "@/theme/tokens";

const PLACES: { label: string; icon: SolarName }[] = [
  { label: "Friends", icon: "Users" },
  { label: "Groups", icon: "UsersRound" },
  { label: "Events", icon: "CalendarDays" },
  { label: "Saved", icon: "Bookmark" },
  { label: "Marketplace", icon: "ShoppingBag" },
  { label: "Pages", icon: "Flag" },
  { label: "Watch", icon: "MonitorPlay" },
  { label: "Explore", icon: "Compass" },
];

/** Menu: your profile, one grid of places, then Settings. */
export default function Menu() {
  const { colors, pref, setPref: setTheme } = useTheme();
  const prefs = usePrefs();
  const me = useMyProfile().data;
  const toast = useToast();
  const soon = (what: string) => toast.show(`${what} comes in a later stage`);
  return (
    <Screen title="Menu" tab="menu" actions={<IconButton icon="Settings" label="Settings" onPress={() => soon("Settings")} />}>
      <PressableScale scaleTo={0.985} onPress={() => soon("Your profile page")} style={[styles.profile, { borderColor: colors.border }]}>
        <Avatar uri={me?.avatar_url} name={me?.full_name} size={48} />
        <View style={{ flex: 1 }}>
          <Text variant="name">{me?.full_name ?? "Your profile"}</Text>
          <Text variant="second" tone="muted">
            See your profile
          </Text>
        </View>
        <Icon name="ChevronRight" size={18} color={colors.mutedForeground} />
      </PressableScale>

      <View style={styles.grid}>
        {PLACES.map((p, i) => (
          <Animated.View key={p.label} entering={FadeInDown.delay(stagger(i)).duration(360).easing(ease.out)} style={styles.cell}>
            <PressableScale scaleTo={0.95} onPress={() => soon(p.label)} style={[styles.place, { borderColor: colors.border }]}>
              <Icon name={p.icon} size={22} color={colors.foreground} />
              <Text variant="second" numberOfLines={1} style={{ fontFamily: "Figtree-Medium" }}>
                {p.label}
              </Text>
            </PressableScale>
          </Animated.View>
        ))}
      </View>

      <Group title="APPEARANCE" index={1}>
        <View style={styles.chipsRow}>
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

      {(__DEV__ || process.env.EXPO_PUBLIC_REVIEW === "1") && (
        <Group title="FOR REVIEW" index={3}>
          <Row icon="LayoutDashboard" label="Shared parts" second="Every shared part on one page" onPress={() => router.push("/parts")} />
        </Group>
      )}

      <Group index={4}>
        <Row icon="Flag" label="Report a problem" second="Or shake your phone, on any screen" onPress={reportProblem} />
        <Row icon="LogOut" label="Log out" danger onPress={() => supabase.auth.signOut()} />
      </Group>

      <Group title="ABOUT" index={5}>
        <Row icon="Info" label="Ember" second="Icons: Solar (CC BY 4.0) and Phosphor (MIT). Fonts: Figtree and Newsreader (OFL)." />
      </Group>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: {
    marginHorizontal: space.page,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderRadius: radius.card,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: space.page - 5, marginTop: space.md },
  cell: { width: "25%", padding: 5 },
  place: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 76,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: 4,
  },
  chipsRow: { paddingVertical: 12, marginHorizontal: -space.page + 14 },
});
