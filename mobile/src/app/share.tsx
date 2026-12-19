/**
 * "Send to": what another app shared into Ember (photos, videos, a link or text), sent to a
 * chat, your story or a new post.
 */
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Image as RNImage, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { setPendingPhotos } from "@/lib/compose-store";
import { useFriends, type Conversation, type Person } from "@/lib/chats";
import { useUserId } from "@/lib/session";
import { sendSharedToChat, sendSharedToPost, sendSharedToStory, sharedNow, sharedText } from "@/lib/share-in";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

const size = (uri: string) =>
  new Promise<{ width: number; height: number }>((res) =>
    RNImage.getSize(
      uri,
      (width, height) => res({ width, height }),
      () => res({ width: 1080, height: 1080 })
    )
  );

export default function ShareTarget() {
  const me = useUserId()!;
  const { colors } = useTheme();
  const [shared] = useState(sharedNow);
  const [q, setQ] = useState("");
  // The chat list as it already is on the phone (the Chats tab keeps it fresh).
  const chats = useQuery<Conversation[]>({ queryKey: ["chats", me], enabled: false }).data ?? [];
  const friends = useFriends(me).data ?? [];
  const people = useMemo(() => {
    const seen = new Set<string>();
    const list: Person[] = [];
    for (const c of chats) if (!seen.has(c.person.id)) (seen.add(c.person.id), list.push(c.person));
    for (const f of friends) if (!seen.has(f.id)) (seen.add(f.id), list.push(f));
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((p) => (p.full_name ?? "").toLowerCase().includes(needle)) : list;
  }, [chats, friends, q]);

  if (!shared) {
    return (
      <Screen title="Send to" back>
        <Text variant="body" tone="muted" style={{ padding: space.page }}>
          Nothing to share. Share a photo, video or link to Ember from another app.
        </Text>
      </Screen>
    );
  }
  const media = shared.items.filter((i) => i.mime.startsWith("image/") || i.mime.startsWith("video/"));
  const text = sharedText(shared);

  const toChat = (id: string) => {
    const c = sendSharedToChat();
    router.replace({ pathname: "/chat/[id]", params: { id, ...(c && !c.items.length && c.text ? { text: c.text } : { shared: "1" }) } });
  };
  const toStory = () => {
    if (sendSharedToStory()) router.replace("/story-new");
  };
  const toPost = async () => {
    const p = sendSharedToPost();
    if (!p) return;
    const photos = await Promise.all(p.photos.map(async (ph) => ({ ...ph, ...(await size(ph.uri)) })));
    if (photos.length) setPendingPhotos(photos);
    router.replace({ pathname: "/compose", params: p.text ? { text: p.text } : {} });
  };

  return (
    <Screen title="Send to" back>
      {media.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {media.slice(0, 12).map((m) => (
            <View key={m.uri} style={[styles.thumb, { backgroundColor: colors.secondary }]}>
              {m.mime.startsWith("image/") ? (
                <Image source={{ uri: m.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <Icon name="Video" size={26} color={colors.mutedForeground} />
              )}
            </View>
          ))}
        </ScrollView>
      ) : (
        <View style={[styles.quote, { backgroundColor: colors.secondary }]}>
          <Text variant="body" numberOfLines={4}>
            {text}
          </Text>
        </View>
      )}

      <View style={styles.actions}>
        {media.length > 0 && <Action icon="CircleDashed" label="Your story" onPress={toStory} />}
        <Action icon="PenLine" label="New post" onPress={toPost} />
      </View>

      <View style={[styles.search, { backgroundColor: colors.secondary }]}>
        <Icon name="Search" size={18} color={colors.mutedForeground} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search people"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.input, { color: colors.foreground }]}
        />
      </View>
      <Text style={styles.section} tone="muted">
        Chats
      </Text>
      {people.map((p) => (
        <PersonRow
          key={p.id}
          name={p.full_name ?? "Ember user"}
          avatar={p.avatar_url}
          size={46}
          onPress={() => toChat(p.id)}
          trailing={<Icon name="Send" size={20} color={colors.primary} />}
        />
      ))}
    </Screen>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale onPress={onPress} style={styles.action}>
      <View style={[styles.actionIcon, { backgroundColor: colors.primary }]}>
        <Icon name={icon} size={22} color={colors.primaryForeground} />
      </View>
      <Text variant="second" style={{ fontFamily: fonts.sansMedium }}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  strip: { gap: 8, paddingHorizontal: space.page, paddingVertical: 10 },
  thumb: { width: 84, height: 112, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  quote: { marginHorizontal: space.page, marginVertical: 10, padding: 14, borderRadius: 14 },
  actions: { flexDirection: "row", gap: 18, paddingHorizontal: space.page, paddingVertical: 8 },
  action: { alignItems: "center", gap: 6 },
  actionIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  search: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: space.page, marginTop: 8, paddingHorizontal: 12, height: 44, borderRadius: 22 },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  section: { fontFamily: fonts.sansSemiBold, fontSize: 13, paddingHorizontal: space.page, paddingTop: 16, paddingBottom: 4 },
});

