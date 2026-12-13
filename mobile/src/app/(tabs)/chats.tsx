import { router } from "expo-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { shortTime } from "@shared/time";
import { openProfile, prefetchProfile } from "@/lib/nav";
import { queryClient } from "@/lib/query";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ChatSettings } from "@/components/chat/ChatSettings";
import { LoadError } from "@/components/LoadError";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { Ticks } from "@/components/chat/Ticks";
import { prefetchThreads, preview, useConversations, useFriends, useInboxTyping, type Conversation } from "@/lib/chats";
import { usePrefs } from "@/lib/prefs";
import { useUserId } from "@/lib/session";
import { useDrafts } from "@/lib/drafts";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";

/** Chats: search, then your conversations, newest first; unread in bold with a clay dot. */
export default function Chats() {
  const { colors } = useTheme();
  const me = useUserId();
  const drafts = useDrafts(me);
  const chats = useConversations(me);
  const qc = useQueryClient();
  // Your top chats are fetched ahead, so opening one shows its messages straight away.
  const top = (chats.data ?? [])
    .slice(0, 6)
    .map((c) => c.person.id)
    .join(",");
  useEffect(() => {
    if (!me || !top) return;
    const t = setTimeout(() => prefetchThreads(qc, me, top.split(",")).catch(() => {}), 1200);
    return () => clearTimeout(t);
  }, [qc, me, top]);
  const typing = useInboxTyping(me);
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);
  const [settings, setSettings] = useState(false);
  const list = (chats.data ?? []).filter(
    (c) => !query.trim() || (c.person.full_name ?? "").toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <Screen
      title="Chats"
      tab="chats"
      actions={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <IconButton icon="Phone" label="Calls" onPress={() => router.push("/calls")} />
          <IconButton icon="Settings" label="Chat settings" onPress={() => setSettings(true)} />
          <IconButton icon="PenLine" label="New chat" onPress={() => setPicking(true)} />
        </View>
      }
    >
      <View style={[styles.search, { backgroundColor: colors.secondary }]}>
        <Icon name="Search" size={17} color={colors.mutedForeground} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          style={[styles.searchInput, { color: colors.foreground }]}
          returnKeyType="search"
        />
      </View>
      <View style={{ height: 8 }} />
      {chats.isLoading ? (
        <View style={{ paddingHorizontal: space.page, gap: 18, paddingTop: 10 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={52} h={52} r={26} />
              <View style={{ gap: 7, flex: 1 }}>
                <Skeleton w="45%" h={12} />
                <Skeleton w="75%" h={11} />
              </View>
            </View>
          ))}
        </View>
      ) : chats.isError ? (
        <LoadError onRetry={() => chats.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="MessageCircle"
          title={query ? "No chats match" : "No chats yet"}
          body={query ? "Try another name." : "When you message someone, the conversation shows up here."}
          action={query ? undefined : { label: "Start a chat", onPress: () => setPicking(true) }}
        />
      ) : (
        list.map((c, i) => (
          <Row
            key={c.person.id}
            c={c}
            me={me!}
            index={i}
            typing={!!typing[c.person.id]}
            draft={drafts[c.person.id]?.text?.trim() || (drafts[c.person.id]?.voice ? "🎤 Voice message" : undefined)}
          />
        ))
      )}
      <NewChat open={picking} onClose={() => setPicking(false)} />
      <ChatSettings open={settings} onClose={() => setSettings(false)} />
    </Screen>
  );
}

function Row({ c, me, index, typing, draft }: { c: Conversation; me: string; index: number; typing: boolean; draft?: string }) {
  const { colors } = useTheme();
  const unread = c.unread > 0;
  const mine = c.last.sender_id === me;
  // Your own name for them, if you gave them one in the chat's menu.
  const name = usePrefs().nicknames[c.person.id] || c.person.full_name;
  return (
    <Animated.View entering={FadeInDown.delay(stagger(index)).duration(340).easing(ease.out)}>
      <PressableScale
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${c.person.full_name}${unread ? `, ${c.unread} unread` : ""}`}
        // The chat starts loading as your finger touches it.
        onPressIn={() => prefetchThreads(queryClient, me, [c.person.id]).catch(() => {})}
        onPress={() => {
          router.push({ pathname: "/chat/[id]", params: { id: c.person.id } });
        }}
        style={styles.row}
      >
        <PressableScale
          scaleTo={0.94}
          accessibilityLabel={`${c.person.full_name}'s profile`}
          onPressIn={() => prefetchProfile(c.person.id)}
          onPress={() => openProfile(c.person.id)}
        >
          <Avatar uri={c.person.avatar_url} name={c.person.full_name} size={52} />
        </PressableScale>
        <View style={styles.middle}>
          <Text variant="name" numberOfLines={1} style={unread ? { fontFamily: fonts.sansBold } : undefined}>
            {name}
          </Text>
          <View style={styles.lastRow}>
            {!typing && draft ? (
              <Text variant="second" numberOfLines={1} style={{ flexShrink: 1 }} tone="muted">
                <Text variant="second" style={{ fontFamily: fonts.sansSemiBold }} color={colors.primary}>
                  Draft:{" "}
                </Text>
                {draft.replace(/\s+/g, " ")}
              </Text>
            ) : (
              <>
                {mine && !c.last.deleted_at && <Ticks read={!!c.last.read} delivered={!!c.last.delivered_at} />}
                <Text
                  variant="second"
                  numberOfLines={1}
                  style={[
                    { flexShrink: 1 },
                    unread ? { fontFamily: fonts.sansSemiBold, color: colors.foreground } : null,
                    typing ? { color: colors.primary, fontFamily: fonts.sansMedium } : null,
                  ]}
                  tone="muted"
                >
                  {typing ? "typing…" : preview(c.last, me)}
                </Text>
              </>
            )}
          </View>
        </View>
        <View style={styles.right}>
          <Text variant="second" tone={unread ? "primary" : "muted"} style={{ fontSize: 12 }}>
            {shortTime(c.last.created_at)}
          </Text>
          {unread && (
            <View style={[styles.badge, { backgroundColor: colors.primary }]}>
              <Text style={styles.badgeText} color={colors.primaryForeground}>
                {c.unread > 99 ? "99+" : c.unread}
              </Text>
            </View>
          )}
        </View>
      </PressableScale>
    </Animated.View>
  );
}

function NewChat({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useUserId();
  const friends = useFriends(open ? me : null);
  return (
    <Sheet open={open} onClose={onClose} height={0.7}>
      <Text variant="sectionTitle" style={{ textAlign: "center", marginBottom: 8 }}>
        New chat
      </Text>
      {friends.isLoading ? null : (friends.data ?? []).length === 0 ? (
        <EmptyState icon="Users" title="No friends yet" body="Once you and someone are friends, you can message them here." />
      ) : (
        <Animated.ScrollView>
          {(friends.data ?? []).map((p) => (
            <PersonRow
              key={p.id}
              name={p.full_name ?? "Someone"}
              avatar={p.avatar_url}
              onPress={() => {
                onClose();
                router.push({ pathname: "/chat/[id]", params: { id: p.id } });
              }}
            />
          ))}
        </Animated.ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: {
    marginHorizontal: space.page,
    height: 44,
    borderRadius: radius.field,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15, height: "100%" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 9 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  lastRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  right: { alignItems: "flex-end", gap: 5 },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: "Figtree-Bold", fontSize: 11, lineHeight: 13 },
});
