import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeOutUp, SlideInUp } from "react-native-reanimated";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease } from "@/theme/tokens";
import { Avatar } from "../Avatar";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";

type Poster = { id: string; name: string | null; avatar: string | null };

/**
 * "New posts": appears when someone else posts while you're reading, with the faces of up to three
 * of the people who posted; tap to go up and see them. It goes away when you refresh the feed
 * (each change of `clearedAt` clears it).
 */
export function NewPostsPill({
  userId,
  top,
  onShow,
  clearedAt = 0,
}: {
  userId: string;
  top: number;
  onShow: () => void;
  clearedAt?: number;
}) {
  const { colors } = useTheme();
  const [posters, setPosters] = useState<Poster[]>([]);
  useEffect(() => setPosters([]), [clearedAt]);
  useEffect(() => {
    const ch = supabase
      .channel("native-new-posts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, (payload) => {
        const who = (payload.new as { user_id?: string }).user_id;
        if (!who || who === userId) return;
        // Newest poster first, each person once; their face is looked up the first time.
        setPosters((cur) => [cur.find((p) => p.id === who) ?? { id: who, name: null, avatar: null }, ...cur.filter((p) => p.id !== who)]);
        supabase
          .from("profiles")
          .select("id, full_name, avatar_url")
          .eq("id", who)
          .maybeSingle()
          .then(({ data }) => {
            if (data) setPosters((cur) => cur.map((p) => (p.id === who ? { id: who, name: data.full_name, avatar: data.avatar_url } : p)));
          });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [userId]);
  if (!posters.length) return null;
  const faces = posters.slice(0, 3);
  return (
    <Animated.View
      entering={SlideInUp.duration(360).easing(ease.out)}
      exiting={FadeOutUp.duration(200)}
      style={[styles.wrap, { top }]}
      pointerEvents="box-none"
    >
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`New posts from ${faces.map((p) => p.name?.split(" ")[0] ?? "someone").join(", ")}`}
        onPress={() => {
          setPosters([]);
          onShow();
        }}
        style={[styles.pill, { backgroundColor: colors.foreground, shadowColor: colors.shadow }]}
      >
        <Icon name="ChevronUp" size={16} color={colors.background} />
        <Text variant="chip" color={colors.background}>
          New posts
        </Text>
        <View style={styles.faces}>
          {faces.map((p, i) => (
            <View key={p.id} style={[styles.face, { borderColor: colors.foreground, marginLeft: i ? -8 : 0, zIndex: 3 - i }]}>
              <Avatar uri={p.avatar} name={p.name ?? "Ember user"} size={22} />
            </View>
          ))}
        </View>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 3 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingLeft: 12,
    paddingRight: 6,
    borderRadius: 999,
    transform: [{ rotate: "0deg" }],
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  faces: { flexDirection: "row", marginLeft: 2 },
  face: { borderWidth: 2, borderRadius: 999 },
});
