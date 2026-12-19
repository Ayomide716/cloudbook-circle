import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, FlatList, StyleSheet, View } from "react-native";
import { compactCount } from "@shared/time";
import { myFriendIds, type Post } from "@/lib/feed";
import { openProfile } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";
import { Avatar } from "../Avatar";
import { PressableScale } from "../PressableScale";
import { Sheet } from "../Sheet";
import { Text } from "../Text";
import { reactionImage } from "./reactions";

const first = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * The words beside the reaction faces, as Facebook does it: friends first, then a count.
 * "Tunde Bakare and 99 others", "You, Tunde and 98 others", or just "100" when no friend reacted.
 */
export function likedByText(post: Pick<Post, "reactions" | "myReaction" | "friendLikers">): string {
  const total = Object.values(post.reactions).reduce((a, b) => a + b, 0);
  const friends = (post.friendLikers ?? []).map((f) => f.name);
  const named = [...(post.myReaction ? ["You"] : []), ...friends].slice(0, 2);
  if (!named.length || total <= 0) return compactCount(total);
  const shown = named.length === 1 ? named : named.map((n, i) => (i === 0 && n === "You" ? n : first(n)));
  const others = Math.max(0, total - shown.length);
  if (!others) return shown.join(" and ");
  const rest = `${compactCount(others)} ${others === 1 ? "other" : "others"}`;
  return shown.length === 1 ? `${shown[0]} and ${rest}` : `${shown.join(", ")} and ${rest}`;
}

type Reactor = { id: string; name: string; avatar: string | null; verified: boolean; type: string; friend: boolean };

/** Everyone who reacted to a post, your friends first, each with their face. Tap one for their profile. */
export function ReactionsSheet({ postId, me, onClose }: { postId: string | null; me: string; onClose: () => void }) {
  const { colors } = useTheme();
  const q = useQuery({
    queryKey: ["reactors", postId],
    enabled: !!postId,
    staleTime: 60_000,
    queryFn: async (): Promise<Reactor[]> => {
      const { data: rows, error } = await supabase
        .from("reactions")
        .select("user_id, reaction_type")
        .eq("post_id", postId!)
        .order("created_at", { ascending: false })
        .limit(300);
      if (error) throw error;
      const ids = [...new Set((rows ?? []).map((r) => r.user_id))];
      if (!ids.length) return [];
      const [{ data: people }, friends] = await Promise.all([
        supabase.from("profiles").select("id, full_name, avatar_url, is_verified").in("id", ids),
        myFriendIds(me).catch(() => new Set<string>()),
      ]);
      const byId = new Map((people ?? []).map((p) => [p.id, p]));
      const seen = new Set<string>();
      const list: Reactor[] = [];
      for (const r of rows ?? []) {
        const p = byId.get(r.user_id);
        if (!p || seen.has(r.user_id)) continue;
        seen.add(r.user_id);
        list.push({
          id: r.user_id,
          name: r.user_id === me ? "You" : (p.full_name ?? "Someone"),
          avatar: p.avatar_url,
          verified: !!p.is_verified,
          type: r.reaction_type,
          friend: friends.has(r.user_id),
        });
      }
      // You, then your friends, then everyone else, newest first within each.
      const rank = (r: Reactor) => (r.id === me ? 0 : r.friend ? 1 : 2);
      return list.sort((a, b) => rank(a) - rank(b));
    },
  });
  const list = q.data ?? [];

  return (
    <Sheet
      open={!!postId}
      onClose={onClose}
      height={0.62}
      expandTo={0.92}
      header={
        <Text variant="sectionTitle" style={styles.title}>
          {list.length ? `Reactions · ${compactCount(list.length)}` : "Reactions"}
        </Text>
      }
    >
      {q.isLoading ? (
        <ActivityIndicator style={{ marginTop: space.xl }} color={colors.mutedForeground} />
      ) : q.isError ? (
        <Text tone="muted" style={styles.empty}>
          Couldn't load who reacted. Check your connection and try again.
        </Text>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingBottom: space.xxl }}
          ListEmptyComponent={
            <Text tone="muted" style={styles.empty}>
              No reactions yet.
            </Text>
          }
          renderItem={({ item }) => (
            <PressableScale
              scaleTo={0.985}
              style={styles.row}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                openProfile(item.id);
              }}
            >
              <View>
                <Avatar uri={item.avatar} name={item.name} size={44} />
                <View style={[styles.badge, { borderColor: colors.background }]}>
                  {item.type === "like" ? (
                    <View style={[styles.heart, { backgroundColor: colors.primary }]}>
                      <Icon name="Heart" size={10} color="#fff" solid />
                    </View>
                  ) : (
                    <Image source={reactionImage(item.type)} style={styles.face} />
                  )}
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text variant="name" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {item.name}
                  </Text>
                  {item.verified && <Icon name="BadgeCheck" size={15} color={colors.primary} solid />}
                </View>
                {item.friend && (
                  <Text variant="second" tone="muted">
                    Friend
                  </Text>
                )}
              </View>
            </PressableScale>
          )}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.page, paddingBottom: 6 },
  empty: { textAlign: "center", marginTop: space.xl, paddingHorizontal: space.xl },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.page, paddingVertical: space.sm },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  badge: { position: "absolute", right: -3, bottom: -3, borderWidth: 2, borderRadius: 11 },
  heart: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  face: { width: 18, height: 18, borderRadius: 9 },
});
