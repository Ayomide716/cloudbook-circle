import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Group, Row } from "@/components/settings/Group";
import { reportProblem } from "@/lib/sentry";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Icon, type SolarName } from "@/icons/Icon";
import { useMyProfile } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, space, stagger } from "@/theme/tokens";

const PLACES: { label: string; icon: SolarName; href?: string }[] = [
  { label: "Friends", icon: "Users", href: "/friends" },
  { label: "Groups", icon: "UsersRound", href: "/groups" },
  { label: "Events", icon: "CalendarDays", href: "/events" },
  { label: "Saved", icon: "Bookmark", href: "/saved" },
  { label: "Marketplace", icon: "ShoppingBag", href: "/marketplace" },
  { label: "Pages", icon: "Flag", href: "/pages" },
  { label: "Watch", icon: "MonitorPlay", href: "/watch" },
  { label: "Explore", icon: "Compass", href: "/search" },
];

/** Menu: your profile, one grid of places, then Settings. */
export default function Menu() {
  const { colors } = useTheme();
  const me = useMyProfile().data;
  const isAdmin = useQuery({
    queryKey: ["is-admin", me?.id],
    enabled: !!me?.id,
    staleTime: 10 * 60_000,
    queryFn: async () => !!(await supabase.from("user_roles").select("role").eq("user_id", me!.id).eq("role", "admin").maybeSingle()).data,
  }).data;
  const toast = useToast();
  const soon = (what: string) => toast.show(`${what} isn't ready yet`);
  return (
    <Screen title="Menu" tab="menu" actions={<IconButton icon="Settings" label="Settings" onPress={() => router.push("/settings")} />}>
      <PressableScale
        scaleTo={0.985}
        onPress={() => me && router.push({ pathname: "/profile/[id]", params: { id: me.id } })}
        style={[styles.profile, { borderColor: colors.border }]}
      >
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
            <PressableScale
              scaleTo={0.95}
              onPress={() => (p.href ? router.push(p.href as never) : soon(p.label))}
              style={[styles.place, { borderColor: colors.border }]}
            >
              <Icon name={p.icon} size={22} color={colors.foreground} />
              <Text variant="second" numberOfLines={1} style={{ fontFamily: "Figtree-Medium" }}>
                {p.label}
              </Text>
            </PressableScale>
          </Animated.View>
        ))}
      </View>

      {(__DEV__ || process.env.EXPO_PUBLIC_REVIEW === "1") && (
        <Group title="FOR REVIEW" index={1}>
          <Row icon="LayoutDashboard" label="Shared parts" second="Every shared part on one page" onPress={() => router.push("/parts")} />
        </Group>
      )}

      <Group index={2}>
        <Row
          icon="History"
          label="Story archive"
          second="Stories you've shared, after their 24 hours"
          onPress={() => router.push("/archive")}
        />
        {isAdmin && (
          <Row
            icon="LayoutDashboard"
            label="Admin"
            second="Today's numbers, reports and new people"
            onPress={() => router.push("/admin")}
          />
        )}
        <Row
          icon="Settings"
          label="Settings"
          second="Appearance, sounds, privacy and your account"
          onPress={() => router.push("/settings")}
        />
        <Row icon="Flag" label="Report a problem" second="Or shake your phone, on any screen" onPress={reportProblem} />
        <Row icon="LogOut" label="Log out" danger onPress={() => supabase.auth.signOut()} />
      </Group>

      <Group title="ABOUT" index={3}>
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
});
