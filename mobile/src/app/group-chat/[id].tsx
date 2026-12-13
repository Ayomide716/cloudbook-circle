export { RouteError as ErrorBoundary } from "@/components/RouteError";
/**
 * A group's chat, as on WhatsApp: everyone's messages with their names in steady colours, photos
 * and videos, replies (swipe a message right), and Delete for you or for everyone. The header
 * opens the group's own page (members, posts, settings) and starts a group call.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { FlatList, Keyboard, KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Bubble } from "@/components/chat/Bubble";
import { MediaViewer, type Viewing } from "@/components/chat/MediaViewer";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useCalls } from "@/lib/calls/CallProvider";
import { useGroupCallPeople, useGroupCallsReady } from "@/lib/calls/group";
import { friendlyError } from "@/lib/errors";
import { asBubble, markGroupRead, nameColour, useGroupThread, type GroupMessage } from "@/lib/group-chats";
import { preparePhoto, uploadMedia, uploadPhoto } from "@/lib/media";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";
import { compressVideo } from "../../../modules/ember-media";

type Row = { m: GroupMessage; first: boolean; last: boolean };

export default function GroupChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId();
  if (!me || !id) return null;
  return <GroupChat key={id} id={id} me={me} />;
}

function GroupChat({ id, me }: { id: string; me: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  useSystemBars();
  const thread = useGroupThread(id, me);
  const group = useQuery({
    queryKey: ["group-chat-info", id],
    queryFn: async () => {
      const [{ data: g }, { data: members }] = await Promise.all([
        supabase.from("groups").select("id, name, image_url").eq("id", id).maybeSingle(),
        supabase.from("group_members").select("user_id, role").eq("group_id", id),
      ]);
      return { name: (g?.name as string) ?? "Group", image: (g?.image_url as string | null) ?? null, members: members ?? [] };
    },
  });
  const members = group.data?.members ?? [];
  const isAdmin = members.some((m) => m.user_id === me && m.role === "admin");
  const memberIds = members.map((m) => m.user_id);
  const nameOf = (uid: string) => thread.people.get(uid)?.full_name ?? "Someone";

  // Reading it here clears its count on Chats, now and as new messages come in.
  const count = thread.messages.length;
  useEffect(() => {
    markGroupRead(qc, me, id).catch(() => {});
  }, [qc, me, id, count]);

  const calls = useCalls();
  const callsReady = useGroupCallsReady();
  const inCall = useGroupCallPeople(id, callsReady && calls.group?.id !== id);
  const call = (voice: boolean) => {
    const g = { id, name: group.data?.name ?? "Group" };
    if (inCall.length) calls.joinGroupCall(g, voice);
    else calls.startGroupCall(g, voice, memberIds);
  };

  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [holding, setHolding] = useState<GroupMessage | null>(null);
  const [viewing, setViewing] = useState<Viewing>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  // Newest first for the upside-down list; names over the first of a run, the face by the last.
  const rows = useMemo<Row[]>(() => {
    const list = thread.messages;
    return list
      .map((m, i) => ({
        m,
        first: i === 0 || list[i - 1].user_id !== m.user_id,
        last: i === list.length - 1 || list[i + 1].user_id !== m.user_id,
      }))
      .reverse();
  }, [thread.messages]);
  const byId = useMemo(() => new Map(thread.messages.map((m) => [m.id, m])), [thread.messages]);

  const sendText = () => {
    const words = text.trim();
    if (!words) return;
    setText("");
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread.send(words, { reply_to: reply }).catch((e) => toast.show(friendlyError(e), "error"));
  };

  const sendMedia = async () => {
    Keyboard.dismiss();
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], quality: 1 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    const video = a.type === "video";
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread
      .send(video ? "🎥 Video" : "", {
        reply_to: reply,
        media: a.uri,
        upload: async () => {
          if (video) {
            const file = await compressVideo(a.uri);
            return uploadMedia("chat-images", file, "video/mp4");
          }
          const photo = await preparePhoto(a.uri, a.width, a.height);
          return uploadPhoto("chat-images", photo);
        },
      })
      .catch((e) => toast.show(friendlyError(e), "error"));
  };

  const quotedOf = (m: GroupMessage) => (m.reply_to ? byId.get(m.reply_to) : undefined);

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior="padding">
      <View style={[styles.head, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <BackButton />
        <PressableScale scaleTo={0.98} style={styles.who} onPress={() => router.push({ pathname: "/group/[id]", params: { id } })}>
          <Avatar uri={group.data?.image} name={group.data?.name} size={38} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="name" numberOfLines={1}>
              {group.data?.name ?? " "}
            </Text>
            <Text variant="second" tone="muted" numberOfLines={1}>
              {inCall.length
                ? `${inCall.length} in a call · tap a call button to join`
                : members.length
                  ? `${members.length} members`
                  : " "}
            </Text>
          </View>
        </PressableScale>
        <IconButton icon="Phone" label="Group voice call" variant="plain" onPress={() => call(true)} />
        <IconButton icon="Video" label="Group video call" variant="plain" onPress={() => call(false)} />
      </View>

      {thread.loading && !thread.messages.length ? (
        <View style={{ flex: 1, padding: space.page, gap: 14, justifyContent: "flex-end" }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ alignItems: i % 2 ? "flex-end" : "flex-start" }}>
              <Skeleton w={i % 2 ? 160 : 210} h={38} r={18} />
            </View>
          ))}
        </View>
      ) : (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.m._local ?? r.m.id}
          initialNumToRender={14}
          maxToRenderPerBatch={10}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: 10 }}
          onEndReached={() => thread.loadOlder()}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            !thread.more || !thread.messages.length ? (
              <View style={styles.hello}>
                <Avatar uri={group.data?.image} name={group.data?.name} size={64} />
                <Text variant="name" style={{ marginTop: 8 }}>
                  {group.data?.name}
                </Text>
                <Text variant="second" tone="muted">
                  {thread.messages.length ? "The start of the chat" : "No messages yet. Say hi to the group."}
                </Text>
              </View>
            ) : undefined
          }
          renderItem={({ item: { m, first, last } }) => {
            const mine = m.user_id === me;
            const person = thread.people.get(m.user_id);
            const quoted = quotedOf(m);
            return (
              <View style={[styles.row, mine ? styles.rowMine : null, { marginTop: first ? 8 : 2 }]}>
                {!mine && (
                  <View style={styles.face}>
                    {last && (
                      <PressableScale onPress={() => router.push({ pathname: "/profile/[id]", params: { id: m.user_id } })}>
                        <Avatar uri={person?.avatar_url} name={person?.full_name} size={30} />
                      </PressableScale>
                    )}
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  {!mine && first && (
                    <Text style={[styles.sender, { color: nameColour(m.user_id) }]} numberOfLines={1}>
                      {person?.full_name ?? " "}
                    </Text>
                  )}
                  <Bubble
                    m={asBubble(m)}
                    mine={mine}
                    first={first}
                    last={last}
                    quoted={quoted ? asBubble(quoted) : null}
                    otherName={quoted ? (quoted.user_id === me ? "You" : nameOf(quoted.user_id)) : undefined}
                    onLongPress={() => setHolding(m)}
                    onReply={() => {
                      setReplyTo(m);
                      input.current?.focus();
                    }}
                    onOpenMedia={(v) => setViewing({ uri: v.uri, video: v.video })}
                  />
                </View>
              </View>
            );
          }}
        />
      )}

      {replyTo && (
        <View style={[styles.replyBar, { borderColor: colors.border }]}>
          <View style={[styles.replyLine, { backgroundColor: nameColour(replyTo.user_id) }]} />
          <View style={{ flex: 1 }}>
            <Text variant="chip" style={{ color: nameColour(replyTo.user_id) }}>
              {replyTo.user_id === me ? "You" : nameOf(replyTo.user_id)}
            </Text>
            <Text variant="second" tone="muted" numberOfLines={1}>
              {replyTo.content || (replyTo.image_url ? "Photo" : "")}
            </Text>
          </View>
          <IconButton icon="X" label="Cancel reply" variant="plain" onPress={() => setReplyTo(null)} />
        </View>
      )}

      <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8), borderColor: colors.border }]}>
        <View style={[styles.pill, { backgroundColor: colors.secondary }]}>
          <IconButton icon="Paperclip" label="Send a photo or video" variant="plain" onPress={sendMedia} />
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder="Message"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            multiline
            style={[styles.input, { color: colors.foreground }]}
          />
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Send"
          scaleTo={0.88}
          onPress={sendText}
          disabled={!text.trim()}
          style={[styles.send, { backgroundColor: colors.foreground, opacity: text.trim() ? 1 : 0.4 }]}
        >
          <Icon name="Send" size={19} color={colors.background} />
        </PressableScale>
      </View>

      <Sheet open={!!holding} onClose={() => setHolding(null)} height="fit">
        {holding && (
          <View style={{ paddingHorizontal: space.page }}>
            <Hold
              icon="Undo2"
              label="Reply"
              onPress={() => {
                setReplyTo(holding);
                setHolding(null);
                setTimeout(() => input.current?.focus(), 250);
              }}
            />
            {!!holding.content.trim() && holding.content !== "🎥 Video" && (
              <Hold
                icon="Copy"
                label="Copy"
                onPress={() => {
                  Clipboard.setStringAsync(holding.content);
                  setHolding(null);
                  toast.show("Copied");
                }}
              />
            )}
            <Hold
              icon="Trash2"
              label="Delete for me"
              danger
              onPress={() => {
                const m = holding;
                setHolding(null);
                thread.remove(m.id, false).catch((e) => toast.show(friendlyError(e), "error"));
              }}
            />
            {(holding.user_id === me || isAdmin) && !holding._local && (
              <Hold
                icon="Trash2"
                label="Delete for everyone"
                danger
                onPress={() => {
                  const m = holding;
                  setHolding(null);
                  thread.remove(m.id, true).catch((e) => toast.show(friendlyError(e), "error"));
                }}
              />
            )}
          </View>
        )}
      </Sheet>
      <MediaViewer item={viewing} onClose={() => setViewing(null)} />
    </KeyboardAvoidingView>
  );
}

function Hold({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  const { colors } = useTheme();
  const c = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale scaleTo={0.98} onPress={onPress} style={styles.action} accessibilityRole="button">
      <Icon name={icon} size={20} color={c} />
      <Text variant="body" color={c}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  who: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, marginLeft: 4, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: 8 },
  rowMine: { justifyContent: "flex-end" },
  face: { width: 34, alignItems: "flex-start" },
  sender: { fontFamily: fonts.sansSemiBold, fontSize: 12.5, marginLeft: 12, marginBottom: 2 },
  hello: { alignItems: "center", paddingVertical: 36, gap: 2 },
  replyBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: space.page,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyLine: { width: 3, alignSelf: "stretch", borderRadius: 2 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    borderRadius: 24,
    minHeight: 48,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 140,
    paddingHorizontal: 4,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.sans,
    fontSize: 16,
  },
  send: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  action: { flexDirection: "row", alignItems: "center", gap: 14, height: 46, paddingHorizontal: 6 },
});
