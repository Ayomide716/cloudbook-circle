import { router } from "expo-router";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { AdStats, AdThumb, StatusPill } from "@/components/ads/AdBits";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useIsAdmin } from "@/lib/admin";
import { naira, useMyAds } from "@/lib/ads";
import { useUserId } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, stagger } from "@/theme/tokens";

/** Ads Manager: your ads with how each is doing, and a button to make a new one. */
export default function AdsManager() {
  const me = useUserId();
  const { colors } = useTheme();
  const admin = useIsAdmin();
  const ads = useMyAds(me);
  const list = ads.data ?? [];
  const totals = list.reduce((t, a) => ({ views: t.views + a.views, clicks: t.clicks + a.clicks }), { views: 0, clicks: 0 });

  return (
    <Screen title="Ads Manager" back padded>
      <View style={[styles.hero, { backgroundColor: colors.secondary }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary }]}>
            <Icon name="Megaphone" size={20} color={colors.primaryForeground} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="name">Reach people on Ember</Text>
            <Text variant="second" tone="muted">
              {admin ? "As an admin your ads are free, with no limit." : "Your ad shows in the feed and Reels with a Sponsored label."}
            </Text>
          </View>
        </View>
        <Button label="Create an ad" icon="Plus" full onPress={() => router.push("/ads/new")} />
      </View>

      {list.length > 0 && (
        <View style={{ marginTop: 18 }}>
          <AdStats ad={totals} />
        </View>
      )}

      <Text variant="sectionTitle" style={{ marginTop: 22, marginBottom: 6 }}>
        Your ads
      </Text>
      {ads.isLoading ? (
        <View style={{ gap: 14 }}>
          {[0, 1].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={56} h={56} r={12} />
              <View style={{ gap: 6, flex: 1 }}>
                <Skeleton w="70%" h={13} />
                <Skeleton w={90} h={11} />
              </View>
            </View>
          ))}
        </View>
      ) : ads.isError ? (
        <LoadError onRetry={() => ads.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon="Megaphone" title="No ads yet" body="Make one in a few minutes: pictures or a video, a few words and a button." />
      ) : (
        list.map((a, i) => (
          <Animated.View key={a.id} entering={FadeInDown.delay(stagger(Math.min(i, 6))).duration(280).easing(ease.out)}>
            <PressableScale
              scaleTo={0.985}
              onPress={() => router.push({ pathname: "/ads/[id]", params: { id: a.id } })}
              style={[styles.row, { borderColor: colors.border }]}
              accessibilityRole="button"
            >
              <AdThumb ad={a} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="name" numberOfLines={1}>
                  {a.headline}
                </Text>
                <StatusPill status={a.status} />
                <Text variant="second" tone="muted">
                  {a.views.toLocaleString()} views · {a.clicks.toLocaleString()} taps{a.admin_free ? " · Free" : ` · ${naira(a.price)}`}
                </Text>
              </View>
              <Icon name="ChevronRight" size={18} color={colors.mutedForeground} />
            </PressableScale>
          </Animated.View>
        ))
      )}
    </Screen>
  );
}

const styles = {
  hero: { borderRadius: radius.card, padding: 16, gap: 14 },
  heroIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center" as const, justifyContent: "center" as const },
  row: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingVertical: 12, borderBottomWidth: 0.5 },
};
