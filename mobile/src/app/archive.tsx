import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { shortTime } from "@shared/time";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";

/** Your story archive: every story you've shared, kept here after its 24 hours. Only you see it. */
export default function Archive() {
  const me = useUserId();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const q = useQuery({
    queryKey: ["story-archive", me],
    enabled: !!me,
    queryFn: async () => {
      const { data } = await supabase
        .from("stories")
        .select("id, media_url, media_type, created_at")
        .eq("user_id", me!)
        .order("created_at", { ascending: false })
        .limit(120);
      return data ?? [];
    },
  });
  const w = (width - space.page * 2 - 8) / 3;
  return (
    <Screen title="Story archive" back padded>
      {(q.data ?? []).length === 0 && !q.isLoading ? (
        <EmptyState icon="History" title="No stories yet" body="Stories you share stay here after they disappear from your bubble." />
      ) : (
        <View style={styles.grid}>
          {(q.data ?? []).map((s) => (
            <View key={s.id} style={{ width: w, height: w * 1.6, borderRadius: 10, overflow: "hidden", backgroundColor: colors.secondary }}>
              {s.media_type === "image" ? (
                <Image source={{ uri: s.media_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: "#000" }]}>
                  <Icon name="Play" size={22} color="#fff" solid />
                </View>
              )}
              <View style={styles.date}>
                <Text style={styles.dateText} color="#fff">
                  {shortTime(s.created_at)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  date: {
    position: "absolute",
    left: 6,
    bottom: 6,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dateText: { fontSize: 11, lineHeight: 15, fontFamily: "Figtree-SemiBold" },
});
