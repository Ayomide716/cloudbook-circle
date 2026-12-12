import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AdCard, ReelAd } from "@/components/ads/AdCard";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useAd, type ShownAd } from "@/lib/ads";
import { useSystemBars } from "@/lib/system-bars";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/**
 * See how it looks: an ad exactly as other people get it, in the feed between posts and full
 * screen between reels. Ember never shows you your own ads in your feed (as on Instagram), so this
 * is where you check them. Nothing here counts as a view or a tap.
 */
export default function AdPreview() {
  const { id, place } = useLocalSearchParams<{ id: string; place?: "feed" | "reels" }>();
  const ad = useAd(id).data;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { colors } = useTheme();
  const [where, setWhere] = useState<"feed" | "reels">(place === "reels" ? "reels" : "feed");
  const [muted, setMuted] = useState(true);
  useSystemBars({ icons: where === "reels" ? "light" : "auto" });
  const owner = useQuery({
    queryKey: ["ad-owner", ad?.owner_id],
    enabled: !!ad?.owner_id,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("full_name, avatar_url, is_verified").eq("id", ad!.owner_id).maybeSingle();
      return data as { full_name: string | null; avatar_url: string | null; is_verified: boolean | null } | null;
    },
  }).data;

  if (!ad) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  const shown: ShownAd = {
    id: ad.id,
    owner_id: ad.owner_id,
    owner_name: owner?.full_name ?? null,
    owner_avatar: owner?.avatar_url ?? null,
    owner_verified: !!owner?.is_verified,
    headline: ad.headline,
    body: ad.body,
    cta: ad.cta,
    link_url: ad.link_url,
    media: ad.media,
    boost_post_id: ad.boost_post_id ?? null,
    boost_reel_id: ad.boost_reel_id ?? null,
  };

  const switcher = (
    <View style={[styles.switch, { backgroundColor: where === "reels" ? "rgba(0,0,0,0.45)" : colors.secondary }]}>
      {(["feed", "reels"] as const).map((w) => (
        <PressableScale
          key={w}
          onPress={() => setWhere(w)}
          style={[styles.seg, where === w && { backgroundColor: where === "reels" ? "#fff" : colors.foreground }]}
          accessibilityRole="button"
          accessibilityState={{ selected: where === w }}
        >
          <Text
            style={{ fontFamily: fonts.sansSemiBold, fontSize: 14 }}
            color={where === w ? (where === "reels" ? "#171512" : colors.background) : where === "reels" ? "#fff" : colors.foreground}
          >
            {w === "feed" ? "Feed" : "Reels"}
          </Text>
        </PressableScale>
      ))}
    </View>
  );

  if (where === "reels") {
    return (
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <ReelAd ad={shown} height={height} active bottom={insets.bottom} muted={muted} preview />
        <View style={[styles.reelTop, { top: insets.top + 8 }]}>
          <IconButton icon="X" label="Close" variant="plain" color="#fff" onPress={() => router.back()} />
          <View style={{ flex: 1, alignItems: "center" }}>{switcher}</View>
          <IconButton
            icon={muted ? "VolumeX" : "Volume2"}
            label={muted ? "Sound on" : "Sound off"}
            variant="plain"
            color="#fff"
            onPress={() => setMuted(!muted)}
          />
        </View>
      </View>
    );
  }

  // A post shape above and below, so you see the ad as it sits in the feed.
  const ghost = (key: string) => (
    <View key={key} style={[styles.ghost, { borderColor: colors.border }]}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
        <View style={[styles.ghostFace, { backgroundColor: colors.secondary }]} />
        <View style={{ gap: 6 }}>
          <View style={[styles.ghostLine, { width: 120, backgroundColor: colors.secondary }]} />
          <View style={[styles.ghostLine, { width: 70, backgroundColor: colors.secondary }]} />
        </View>
      </View>
      <View style={[styles.ghostLine, { width: width * 0.7, backgroundColor: colors.secondary, marginTop: 12 }]} />
      <View style={{ height: 120, borderRadius: radius.field, backgroundColor: colors.secondary, marginTop: 10 }} />
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.bar, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <IconButton icon="X" label="Close" variant="plain" onPress={() => router.back()} />
        <View style={{ flex: 1, alignItems: "center" }}>{switcher}</View>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <Text variant="second" tone="muted" style={{ textAlign: "center", paddingVertical: 10, paddingHorizontal: space.page }}>
          This is how other people see it. You won't see your own ads in your feed.
        </Text>
        {ghost("a")}
        <AdCard ad={shown} preview />
        {ghost("b")}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  switch: { flexDirection: "row", borderRadius: 20, padding: 3 },
  seg: { paddingHorizontal: 18, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  reelTop: { position: "absolute", left: 8, right: 8, flexDirection: "row", alignItems: "center" },
  ghost: { paddingHorizontal: space.page, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, opacity: 0.7 },
  ghostFace: { width: 40, height: 40, borderRadius: 20 },
  ghostLine: { height: 10, borderRadius: 5 },
});
