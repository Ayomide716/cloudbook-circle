import { router, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { shortTime } from "@shared/time";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { useSaveOffline } from "@/components/useSaveOffline";
import { playable } from "@/lib/offline";
import { PersonRow } from "@/components/PersonRow";
import { Text } from "@/components/Text";
import { countViews, useWatch } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** One video, playing at the top with the phone's own controls, and what it's about under it. */
export default function WatchVideo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  useSystemBars({ icons: "light" });
  const v = useWatch().data?.find((x) => x.id === id);
  const player = useVideoPlayer(playable(v?.video_url) ?? null, (p) => p.play());
  const offline = useSaveOffline(v ? { url: v.video_url, title: v.title, thumb: v.thumbnail_url, kind: "watch", id: v.id } : null);
  useEffect(() => {
    if (v && me) countViews(me, v.id);
  }, [v, me]);
  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <View style={{ backgroundColor: "#000", paddingTop: insets.top }}>
        <VideoView player={player} style={{ width, height: (width * 9) / 16 }} contentFit="contain" nativeControls />
        <View style={[styles.back, { top: insets.top + 8 }]}>
          <BackButton glass />
        </View>
      </View>
      {v && (
        <ScrollView contentContainerStyle={{ padding: space.page, gap: 8, paddingBottom: insets.bottom + 30 }}>
          <Text variant="sectionTitle">{v.title}</Text>
          <Text variant="second" tone="muted">
            {`${v.views_count ?? 0} views · ${shortTime(v.created_at)}`}
          </Text>
          <PersonRow
            name={v.profiles?.full_name ?? "Someone"}
            avatar={v.profiles?.avatar_url}
            onPress={() => router.push({ pathname: "/profile/[id]", params: { id: v.user_id } })}
          />
          <View style={{ flexDirection: "row" }}>
            <Button
              label={
                offline.pct !== null
                  ? `Saving… ${Math.round(offline.pct * 100)}%`
                  : offline.saved
                    ? "Saved for offline"
                    : "Save for offline"
              }
              icon={offline.saved ? "CheckCircle" : "Download"}
              variant="soft"
              onPress={offline.toggle}
            />
          </View>
          {!!v.description && <Text variant="body">{v.description}</Text>}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  back: { position: "absolute", left: 12 },
});
