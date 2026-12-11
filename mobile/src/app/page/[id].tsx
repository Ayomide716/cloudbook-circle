import { smallPhoto } from "@shared/photo-sizes";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { StyleSheet, View } from "react-native";
import { shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useFollow } from "@/lib/follow";
import { usePagePosts, usePages } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space } from "@/theme/tokens";

/** A page: cover and photo, what it is, Follow, and its posts. */
export default function PagePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId();
  const { colors } = useTheme();
  const p = usePages(me).data?.find((x) => x.id === id);
  const posts = usePagePosts(id);
  const follow = useFollow();
  if (!p)
    return (
      <Screen title="Page" back padded>
        {null}
      </Screen>
    );
  return (
    <Screen title={p.name} back padded>
      <View style={[styles.cover, { backgroundColor: colors.secondary }]}>
        {p.cover_url ? <Image source={{ uri: p.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      </View>
      <View style={[styles.photo, { borderColor: colors.background }]}>
        <Avatar uri={p.avatar_url} name={p.name} size={84} />
      </View>
      <Text variant="second" tone="muted">
        {[p.category, `${p.followers_count ?? 0} followers`, p.location].filter(Boolean).join(" · ")}
      </Text>
      {!!(p.about || p.description) && (
        <Text variant="body" style={{ marginTop: 8 }}>
          {p.about || p.description}
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
        {p.owner_id !== me && (
          <Button
            label={p.following ? "Following" : "Follow"}
            icon={p.following ? "Check" : "Plus"}
            variant={p.following ? "soft" : "ink"}
            onPress={() => follow(p)}
          />
        )}
        {!!p.website && (
          <Button
            label="Website"
            icon="Globe"
            variant="outline"
            onPress={() => WebBrowser.openBrowserAsync(p.website!.startsWith("http") ? p.website! : `https://${p.website}`)}
          />
        )}
      </View>
      <Text variant="sectionTitle" style={{ marginTop: 22, marginBottom: 4 }}>
        Posts
      </Text>
      {(posts.data ?? []).length === 0 ? (
        <EmptyState icon="FileText" title="No posts yet" body="When this page shares something, it shows up here." />
      ) : (
        posts.data!.map((x) => (
          <View key={x.id} style={[styles.post, { borderColor: colors.border }]}>
            <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
              {shortTime(x.created_at)}
            </Text>
            {!!x.content && <Text variant="body">{x.content}</Text>}
            {!!x.image_url && <Image source={{ uri: smallPhoto(x.image_url) }} style={styles.img} contentFit="cover" />}
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  cover: { height: 150, borderRadius: radius.card, overflow: "hidden" },
  photo: { marginTop: -42, marginLeft: 14, marginBottom: 10, alignSelf: "flex-start", borderWidth: 4, borderRadius: 999 },
  post: {
    paddingVertical: 14,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -space.page,
    paddingHorizontal: space.page,
  },
  img: { height: 220, borderRadius: radius.card },
});
