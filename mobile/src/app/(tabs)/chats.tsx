import { router } from "expo-router";
import Swipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { shortTime } from "@shared/time";
import { openProfile, prefetchProfile } from "@/lib/nav";
import { queryClient } from "@/lib/query";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ChatSettings } from "@/components/chat/ChatSettings";
import { MuteSheet } from "@/components/chat/ChatExtras";
import { useConfirm } from "@/components/Confirm";
import { useToast } from "@/components/Toast";
import { setChatMute, type Mute } from "@/lib/chat-look";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { supabase } from "@/lib/supabase";
import { LoadError } from "@/components/LoadError";
import { PersonRow } from "@/components/PersonRow";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { Ticks } from "@/components/chat/Ticks";
import { prefetchThreads, preview, useConversations, useFriends, useInboxTyping, type Conversation } from "@/lib/chats";
import { getPrefs, setPref, usePrefs } from "@/lib/prefs";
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
  const [holding, setHolding] = useState<Conversation | null>(null);
  const [muting, setMuting] = useState<Conversation | null>(null);
  const { pinnedChats, archivedChats } = usePrefs();
  const [showArchived, setShowArchived] = useState(false);
  const toast = useToast();
  const deleteChat = useDeleteChat(me);
  const mutes = useMutes(me);
  // Pinned chats first, in the order you pinned them; then the rest, newest first.
  const pinRank = (id: string) => {
    const i = pinnedChats.indexOf(id);
    return i < 0 ? Infinity : i;
  };
  const archived = (chats.data ?? []).filter((c) => archivedChats.includes(c.person.id));
  const list = (chats.data ?? [])
    // Archived chats live under Archived (a search finds them anywhere).
    .filter((c) => query.trim() || archivedChats.includes(c.person.id) === showArchived)
    .filter((c) => !query.trim() || (c.person.full_name ?? "").toLowerCase().includes(query.trim().toLowerCase()))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => pinRank(a.c.person.id) - pinRank(b.c.person.id) || a.i - b.i)
    .map(({ c }) => c);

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
      {!query.trim() && (showArchived || archived.length > 0) && (
        <PressableScale
          scaleTo={0.985}
          accessibilityRole="button"
          onPress={() => setShowArchived((v) => !v)}
          style={[styles.row, { paddingVertical: 12 }]}
        >
          <View style={[styles.archiveIcon, { backgroundColor: colors.secondary }]}>
            <Icon name={showArchived ? "ChevronLeft" : "Archive"} size={20} color={colors.foreground} />
          </View>
          <Text variant="name" style={{ flex: 1 }}>
            {showArchived ? "Back to chats" : "Archived"}
          </Text>
          {!showArchived && (
            <Text variant="second" tone="muted">
              {archived.length}
            </Text>
          )}
        </PressableScale>
      )}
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
          title={query ? "No chats match" : showArchived ? "No archived chats" : "No chats yet"}
          body={
            query
              ? "Try another name."
              : showArchived
                ? "Swipe a chat to the left and tap Archive to keep it here."
                : "When you message someone, the conversation shows up here."
          }
          action={query || showArchived ? undefined : { label: "Start a chat", onPress: () => setPicking(true) }}
        />
      ) : (
        list.map((c, i) => (
          <Row
            key={c.person.id}
            c={c}
            me={me!}
            index={i}
            typing={typing[c.person.id]?.kind ?? null}
            pinned={pinnedChats.includes(c.person.id)}
            muted={mutes.data?.has(c.person.id) ?? false}
            onHold={() => {
              haptic.select();
              setHolding(c);
            }}
            archived={archivedChats.includes(c.person.id)}
            onArchive={() => setArchived(c.person.id, !archivedChats.includes(c.person.id), toast)}
            onDelete={() => deleteChat(c)}
            draft={drafts[c.person.id]?.text?.trim() || (drafts[c.person.id]?.voice ? "🎤 Voice message" : undefined)}
          />
        ))
      )}
      <NewChat open={picking} onClose={() => setPicking(false)} />
      <ChatActions
        c={holding}
        me={me}
        muted={!!holding && (mutes.data?.has(holding.person.id) ?? false)}
        onClose={() => setHolding(null)}
        onMute={(c) => {
          setHolding(null);
          setMuting(c);
        }}
      />
      {me && muting && (
        <MuteSheet
          open
          onClose={() => setMuting(null)}
          me={me}
          other={muting.person.id}
          mute={null}
          onChanged={() => qc.invalidateQueries({ queryKey: ["chat-mutes", me] })}
        />
      )}
      <ChatSettings open={settings} onClose={() => setSettings(false)} />
    </Screen>
  );
}

function Row({
  c,
  me,
  index,
  typing,
  draft,
  pinned,
  muted,
  onHold,
  archived,
  onArchive,
  onDelete,
}: {
  c: Conversation;
  me: string;
  index: number;
  typing: string | null;
  draft?: string;
  pinned: boolean;
  muted: boolean;
  onHold: () => void;
  archived: boolean;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { colors } = useTheme();
  const marked = usePrefs().markedUnread.includes(c.person.id);
  const swipe = useRef<SwipeableMethods>(null);
  const unread = c.unread > 0 || marked;
  const mine = c.last.sender_id === me;
  // Your own name for them, if you gave them one in the chat's menu.
  const name = usePrefs().nicknames[c.person.id] || c.person.full_name;
  return (
    <Animated.View entering={FadeInDown.delay(stagger(index)).duration(340).easing(ease.out)}>
      <Swipeable
        ref={swipe}
        friction={1.6}
        rightThreshold={40}
        // Only a clear sideways drag opens the buttons, so scrolling up and down stays smooth.
        dragOffsetFromLeft={24}
        dragOffsetFromRight={-24}
        overshootRight={false}
        // The row covers its buttons until you swipe; without a background they showed through.
        childrenContainerStyle={{ backgroundColor: colors.background }}
        renderRightActions={(progress) => (
          <SwipeActions progress={progress}>
            <PressableScale
              scaleTo={0.96}
              accessibilityRole="button"
              onPress={() => {
                swipe.current?.close();
                onArchive();
              }}
              style={[styles.swipeBtn, { backgroundColor: colors.secondary }]}
            >
              <Icon name={archived ? "ArchiveRestore" : "Archive"} size={21} color={colors.foreground} />
              <Text style={styles.swipeText} color={colors.foreground}>
                {archived ? "Unarchive" : "Archive"}
              </Text>
            </PressableScale>
            <PressableScale
              scaleTo={0.96}
              accessibilityRole="button"
              onPress={() => {
                swipe.current?.close();
                onDelete();
              }}
              style={[styles.swipeBtn, { backgroundColor: colors.destructive }]}
            >
              <Icon name="Trash2" size={21} color="#fff" />
              <Text style={styles.swipeText} color="#fff">
                Delete
              </Text>
            </PressableScale>
          </SwipeActions>
        )}
      >
      <PressableScale
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${c.person.full_name}${unread ? `, ${c.unread} unread` : ""}`}
        // The chat starts loading as your finger touches it.
        onPressIn={() => prefetchThreads(queryClient, me, [c.person.id]).catch(() => {})}
        onPress={() => {
          router.push({ pathname: "/chat/[id]", params: { id: c.person.id } });
        }}
        onLongPress={onHold}
        delayLongPress={350}
        style={styles.row}
      >
        <PressableScale
          scaleTo={0.94}
          accessibilityLabel={`${c.person.full_name}'s profile`}
          onPressIn={() => prefetchProfile(c.person.id)}
          onPress={() => openProfile(c.person.id)}
        >
          <Avatar uri={c.person.avatar_url} name={c.person.full_name} size={52} online={!!c.online} />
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
                  {typing === "recording" ? "recording audio…" : typing === "choosing" ? "choosing a photo…" : typing ? "typing…" : preview(c.last, me)}
                </Text>
              </>
            )}
          </View>
        </View>
        <View style={styles.right}>
          <Text variant="second" tone={unread ? "primary" : "muted"} style={{ fontSize: 12 }}>
            {shortTime(c.last.created_at)}
          </Text>
          <View style={styles.marks}>
            {muted && <Icon name="BellOff" size={14} color={colors.mutedForeground} />}
            {pinned && <Icon name="Pin" size={14} color={colors.mutedForeground} />}
            {unread && (
              <View style={[styles.badge, { backgroundColor: colors.primary }, !c.unread && styles.dot]}>
                {c.unread > 0 && (
                  <Text style={styles.badgeText} color={colors.primaryForeground}>
                    {c.unread > 99 ? "99+" : c.unread}
                  </Text>
                )}
              </View>
            )}
          </View>
        </View>
      </PressableScale>
      </Swipeable>
    </Animated.View>
  );
}

/** Deleting a chat for yourself, after asking. */
function useDeleteChat(me: string | null) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const prefs = usePrefs();
  return async (c: Conversation) => {
    if (!me) return;
    const id = c.person.id;
    const name = prefs.nicknames[id] || c.person.full_name || "this person";
    const yes = await confirm({
      title: `Delete your chat with ${name}?`,
      body: "The messages go from your phone and your account. They keep their copy.",
      confirm: "Delete",
      danger: true,
    });
    if (!yes) return;
    const before = qc.getQueryData<Conversation[]>(["chats", me]);
    qc.setQueryData<Conversation[]>(["chats", me], (l) => (l ?? []).filter((x) => x.person.id !== id));
    const { error } = await supabase.rpc("hide_chat" as never, { _other: id } as never);
    if (error) {
      qc.setQueryData(["chats", me], before);
      return toast.show(
        /hide_chat|schema cache|function/i.test(error.message) ? "Deleting chats needs Update 23's database change first." : friendlyError(error),
        "error"
      );
    }
    for (const key of ["pinnedChats", "markedUnread", "archivedChats"] as const)
      setPref(
        key,
        getPrefs()[key].filter((x) => x !== id)
      );
    qc.removeQueries({ queryKey: ["thread", me, id] });
    qc.invalidateQueries({ queryKey: ["hidden-messages"] });
    toast.show("Chat deleted");
  };
}

/** Archiving takes a chat out of the list (it stays under Archived); unarchiving brings it back. */
function setArchived(id: string, on: boolean, toast: ReturnType<typeof useToast>) {
  const list = getPrefs().archivedChats.filter((x) => x !== id);
  setPref("archivedChats", on ? [...list, id] : list);
  if (on)
    toast.show("Chat archived", "default", {
      action: { label: "Undo", onPress: () => setPref("archivedChats", getPrefs().archivedChats.filter((x) => x !== id)) },
    });
  else toast.show("Chat unarchived");
}

/** Chats you've muted (and the mute hasn't run out). */
function useMutes(me: string | null) {
  return useQuery({
    queryKey: ["chat-mutes", me],
    enabled: !!me,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("chat_mutes").select("other_id, until").eq("user_id", me!);
      if (error) return new Set<string>();
      const now = Date.now();
      return new Set((data ?? []).filter((m) => !m.until || Date.parse(m.until) > now).map((m) => m.other_id));
    },
  });
}

/** Holding a chat: pin it to the top, mute it, mark it unread or read, or delete it for yourself. */
function ChatActions({
  c,
  me,
  muted,
  onClose,
  onMute,
}: {
  c: Conversation | null;
  me: string | null;
  muted: boolean;
  onClose: () => void;
  onMute: (c: Conversation) => void;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const prefs = usePrefs();
  const deleteChat = useDeleteChat(me);
  if (!c || !me) return null;
  const id = c.person.id;
  const name = prefs.nicknames[id] || c.person.full_name || "this chat";
  const pinned = prefs.pinnedChats.includes(id);
  const marked = prefs.markedUnread.includes(id);
  const unread = c.unread > 0 || marked;
  const items: { icon: Parameters<typeof Icon>[0]["name"]; label: string; danger?: boolean; onPress: () => void }[] = [
    {
      icon: "Pin",
      label: pinned ? "Unpin" : "Pin to top",
      onPress: () => {
        const list = getPrefs().pinnedChats.filter((x) => x !== id);
        setPref("pinnedChats", pinned ? list : [...list, id]);
        onClose();
      },
    },
    {
      icon: muted ? "Bell" : "BellOff",
      label: muted ? "Unmute" : "Mute",
      onPress: async () => {
        if (!muted) return onMute(c);
        onClose();
        try {
          await setChatMute(me, id, 0);
          qc.invalidateQueries({ queryKey: ["chat-mutes", me] });
          qc.setQueryData<Mute>(["chat-mute", me, id], null);
          toast.show("Notifications on");
        } catch (e) {
          toast.show(friendlyError(e), "error");
        }
      },
    },
    {
      icon: unread ? "CheckCircle" : "MessageCircle",
      label: unread ? "Mark as read" : "Mark as unread",
      onPress: () => {
        onClose();
        const list = getPrefs().markedUnread.filter((x) => x !== id);
        if (!unread) return setPref("markedUnread", [...list, id]);
        setPref("markedUnread", list);
        if (c.unread > 0)
          supabase
            .from("messages")
            .update({ read: true })
            .eq("sender_id", id)
            .eq("receiver_id", me)
            .eq("read", false)
            .then(() => qc.invalidateQueries({ queryKey: ["chats", me] }));
      },
    },
    {
      icon: prefs.archivedChats.includes(id) ? "ArchiveRestore" : "Archive",
      label: prefs.archivedChats.includes(id) ? "Unarchive" : "Archive",
      onPress: () => {
        onClose();
        setArchived(id, !prefs.archivedChats.includes(id), toast);
      },
    },
    {
      icon: "Trash2",
      label: "Delete chat",
      danger: true,
      onPress: () => {
        onClose();
        deleteChat(c);
      },
    },
  ];
  return (
    <Sheet open onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 2 }}>
        <Text variant="sectionTitle" numberOfLines={1} style={{ paddingBottom: 6 }}>
          {name}
        </Text>
        {items.map((it) => (
          <PressableScale key={it.label} scaleTo={0.98} accessibilityRole="button" onPress={it.onPress} style={styles.action}>
            <Icon name={it.icon} size={21} color={it.danger ? colors.destructive : colors.foreground} />
            <Text variant="body" color={it.danger ? colors.destructive : undefined}>
              {it.label}
            </Text>
          </PressableScale>
        ))}
      </View>
    </Sheet>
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
  dot: { minWidth: 12, width: 12, height: 12, borderRadius: 6, paddingHorizontal: 0 },
  marks: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 20 },
  action: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13 },
  archiveIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  swipeActions: { flexDirection: "row" },
  swipeBtn: { width: 82, alignItems: "center", justifyContent: "center", gap: 4 },
  swipeText: { fontFamily: fonts.sansSemiBold, fontSize: 12 },
});

/** A row's Archive and Delete, hidden until the row actually moves, so they never flash as Chats opens. */
function SwipeActions({ progress, children }: { progress: SharedValue<number>; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: progress.value > 0.01 ? 1 : 0 }));
  return <Animated.View style={[styles.swipeActions, style]}>{children}</Animated.View>;
}
