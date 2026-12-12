import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { BackHandler, FlatList, Keyboard, KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { lastSeen } from "@shared/time";
import { isOnline } from "@/lib/presence";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Bubble } from "@/components/chat/Bubble";
import { ChatSettings } from "@/components/chat/ChatSettings";
import { useConfirm } from "@/components/Confirm";
import { friendlyError } from "@/lib/errors";
import { openProfile } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { MediaPanel } from "@/components/chat/MediaPanel";
import { VoiceButton, voiceLabel } from "@/components/chat/VoiceButton";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useCalls } from "@/lib/calls/CallProvider";
import { usePerson, useThread, useTyping, type Message } from "@/lib/chats";
import { preparePhoto, uploadMedia, uploadPhoto } from "@/lib/media";
import { pickMedia } from "@/lib/pick";
import { compressVideo } from "../../../modules/ember-media";
import { GIPHY_STICKER, stickerMessage } from "@/lib/stickers";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Row = { kind: "msg"; m: Message; first: boolean; last: boolean } | { kind: "day"; label: string; key: string };

const dayLabel = (d: Date) => {
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
};

/** A conversation: bubbles grouped by sender, dates as small pills, a composer that grows. */
export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId()!;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const confirm = useConfirm();
  const [chatMenu, setChatMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  useSystemBars();
  const who = usePerson(id).data;
  const thread = useThread(me, id);
  const typing = useTyping(me, id);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [held, setHeld] = useState<Message | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Stickers and GIFs open where the keyboard was, at the keyboard's own height.
  const [panel, setPanel] = useState(false);
  const [kbHeight, setKbHeight] = useState(300);
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", (e) => {
      setKbHeight(Math.max(260, Math.min(e.endCoordinates.height, 380)));
      setPanel(false);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!panel) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setPanel(false);
      return true;
    });
    return () => sub.remove();
  }, [panel]);
  const togglePanel = () => {
    if (panel) {
      setPanel(false);
      input.current?.focus();
    } else {
      Keyboard.dismiss();
      setPanel(true);
    }
  };
  const { startCall } = useCalls();
  const call = (voice: boolean) => {
    if (!who?.person) return;
    startCall({ id, name: who.person.full_name ?? "Ember user", avatar: who.person.avatar_url }, voice);
  };

  const byId = useMemo(() => new Map(thread.messages.map((m) => [m.id, m])), [thread.messages]);
  // Newest first, for a list that starts at the bottom.
  const rows = useMemo(() => {
    const out: Row[] = [];
    const ms = thread.messages;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      const prev = ms[i - 1];
      const next = ms[i + 1];
      const d = new Date(m.created_at ?? Date.now());
      if (!prev || new Date(prev.created_at ?? 0).toDateString() !== d.toDateString())
        out.push({ kind: "day", label: dayLabel(d), key: `day-${d.toDateString()}` });
      const near = (a?: Message) =>
        !!a &&
        a.sender_id === m.sender_id &&
        Math.abs(new Date(a.created_at ?? 0).getTime() - d.getTime()) < 5 * 60_000 &&
        new Date(a.created_at ?? 0).toDateString() === d.toDateString();
      out.push({ kind: "msg", m, first: !near(prev), last: !near(next) });
    }
    return out.reverse();
  }, [thread.messages]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    typing.stop();
    try {
      await thread.send({ content: body, reply_to: reply });
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  const sendVoice = (uri: string, seconds: number) => {
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread
      .send({ content: voiceLabel(seconds), image_url: uri, reply_to: reply }, () =>
        uploadMedia("voice-messages", uri, "audio/mp4", undefined, "m4a")
      )
      .catch((e) => toast.show((e as Error).message, "error"));
  };

  const sendPicked = (content: string, image_url?: string) => {
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread.send({ content, image_url, reply_to: reply }).catch((e) => toast.show((e as Error).message, "error"));
  };

  const sendPhotos = async () => {
    const picked = await pickMedia(10);
    if (!picked) return;
    for (const p of picked) {
      if (p.video) {
        // Shows in the chat at once; shrunk to 720p, then uploaded.
        thread
          .send({ content: "🎥 Video", image_url: p.uri }, async () => {
            const small = await compressVideo(p.uri);
            return uploadMedia("chat-images", small, small === p.uri ? (p.mime ?? "video/mp4") : "video/mp4");
          })
          .catch((e) => toast.show((e as Error).message, "error"));
        continue;
      }
      thread
        .send({ content: "", image_url: p.uri }, async () => {
          const prepared = await preparePhoto(p.uri, p.width, p.height, 1600);
          return uploadPhoto("chat-images", prepared);
        })
        .catch((e) => toast.show((e as Error).message, "error"));
    }
  };

  const status = who?.status;
  const sub = typing.theyType ? "typing…" : isOnline(status) ? "Online" : status?.last_seen ? lastSeen(status.last_seen) : "";

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior="padding">
      <View style={[styles.head, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <BackButton />
        <PressableScale scaleTo={0.98} style={styles.who} onPress={() => router.push({ pathname: "/profile/[id]", params: { id } })}>
          <Avatar uri={who?.person?.avatar_url} name={who?.person?.full_name} size={38} online={isOnline(status)} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="name" numberOfLines={1}>
              {who?.person?.full_name ?? " "}
            </Text>
            {!!sub && (
              <Animated.View key={sub} entering={FadeIn.duration(160)}>
                <Text variant="second" tone={typing.theyType ? "primary" : "muted"} numberOfLines={1} style={{ fontSize: 12 }}>
                  {sub}
                </Text>
              </Animated.View>
            )}
          </View>
        </PressableScale>
        <IconButton icon="Phone" label="Voice call" variant="plain" onPress={() => call(true)} />
        <IconButton icon="Video" label="Video call" variant="plain" onPress={() => call(false)} />
        <IconButton icon="MoreHorizontal" label="Chat options" variant="plain" onPress={() => setChatMenu(true)} />
      </View>

      {thread.loading ? (
        <View style={{ flex: 1, justifyContent: "flex-end", padding: 16, gap: 10 }}>
          <Skeleton w="55%" h={38} r={18} />
          <Skeleton w="40%" h={38} r={18} style={{ alignSelf: "flex-end" }} />
          <Skeleton w="62%" h={38} r={18} />
        </View>
      ) : (
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => (r.kind === "day" ? r.key : (r.m._key ?? r.m.id))}
          onEndReached={thread.loadOlder}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingVertical: 10 }}
          ListFooterComponent={
            !thread.more && thread.messages.length === 0 ? (
              <View style={styles.hello}>
                <PressableScale
                  scaleTo={0.95}
                  accessibilityLabel="Open their profile"
                  onPress={() => router.push({ pathname: "/profile/[id]", params: { id } })}
                >
                  <Avatar uri={who?.person?.avatar_url} name={who?.person?.full_name} size={72} />
                </PressableScale>
                <Text variant="sectionTitle" style={{ marginTop: 10 }}>
                  {who?.person?.full_name}
                </Text>
                <Text variant="second" tone="muted">
                  Say hello. Your messages show up here.
                </Text>
              </View>
            ) : undefined
          }
          renderItem={({ item }) =>
            item.kind === "day" ? (
              <View style={styles.dayWrap}>
                <View style={[styles.day, { backgroundColor: colors.secondary }]}>
                  <Text variant="second" tone="muted" style={{ fontSize: 12, fontFamily: fonts.sansMedium }}>
                    {item.label}
                  </Text>
                </View>
              </View>
            ) : (
              <Bubble
                m={item.m}
                mine={item.m.sender_id === me}
                first={item.first}
                last={item.last}
                quoted={item.m.reply_to ? (byId.get(item.m.reply_to) ?? null) : null}
                onLongPress={setHeld}
                onReply={(m) => {
                  setReplyTo(m);
                  input.current?.focus();
                }}
                onRetry={(m) => {
                  thread.setMessages((prev) => prev.filter((x) => x.id !== m.id));
                  thread.send({ content: m.content, reply_to: m.reply_to }).catch((e) => toast.show((e as Error).message, "error"));
                }}
              />
            )
          }
        />
      )}

      {replyTo && (
        <Animated.View
          entering={FadeInDown.duration(200)}
          exiting={FadeOut.duration(120)}
          style={[styles.replyBar, { borderColor: colors.border, backgroundColor: colors.background }]}
        >
          <View style={[styles.replyLine, { backgroundColor: colors.primary }]} />
          <View style={{ flex: 1 }}>
            <Text variant="chip" tone="primary">
              Replying to {replyTo.sender_id === me ? "yourself" : who?.person?.full_name}
            </Text>
            <Text variant="second" tone="muted" numberOfLines={1}>
              {replyTo.content || "Photo"}
            </Text>
          </View>
          <IconButton icon="X" label="Cancel reply" variant="plain" size={30} onPress={() => setReplyTo(null)} />
        </Animated.View>
      )}

      <View style={[styles.composer, { paddingBottom: panel ? 8 : Math.max(insets.bottom, 8), borderColor: colors.border }]}>
        <IconButton icon="ImagePlus" label="Send photos or videos" variant="plain" onPress={sendPhotos} />
        <IconButton
          icon={panel ? "Keyboard" : "Smile"}
          label={panel ? "Show keyboard" : "Stickers and GIFs"}
          variant="plain"
          onPress={togglePanel}
        />
        <TextInput
          ref={input}
          value={text}
          onChangeText={(t) => {
            setText(t);
            typing.onType();
          }}
          onFocus={() => setPanel(false)}
          placeholder="Message"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          multiline
          style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
        />
        {text.trim() ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Send"
            scaleTo={0.88}
            onPress={send}
            style={[styles.send, { backgroundColor: colors.foreground }]}
          >
            <Icon name="Send" size={19} color={colors.background} />
          </PressableScale>
        ) : (
          <VoiceButton
            onSend={sendVoice}
            onHint={() => toast.show("Hold the mic to record, let go to send")}
            onDenied={() => toast.show("Ember needs the microphone for voice messages. You can allow it in your phone's settings.")}
            onFailed={() => toast.show("Couldn't start recording. Please try again.", "error")}
          />
        )}
      </View>
      {panel && (
        <View style={{ paddingBottom: insets.bottom }}>
          <MediaPanel
            height={kbHeight}
            onSticker={(sid) => sendPicked(stickerMessage(sid))}
            onGif={(url) => sendPicked("GIF", url)}
            onGiphySticker={(url) => sendPicked(GIPHY_STICKER, url)}
          />
        </View>
      )}

      <Sheet open={!!held} onClose={() => setHeld(null)} height="fit">
        {held && (
          <View style={{ paddingHorizontal: space.page, gap: 4 }}>
            <Action
              icon="Forward"
              label="Reply"
              onPress={() => {
                setReplyTo(held);
                setHeld(null);
                input.current?.focus();
              }}
            />
            {!!held.content && (
              <Action
                icon="Copy"
                label="Copy"
                onPress={() => {
                  Clipboard.setStringAsync(held.content);
                  setHeld(null);
                  toast.show("Copied");
                }}
              />
            )}
            {held.sender_id === me && !held.deleted_at && !held._local && (
              <Action
                icon="Trash2"
                label="Delete for everyone"
                danger
                onPress={() => {
                  thread.remove(held.id);
                  setHeld(null);
                }}
              />
            )}
          </View>
        )}
      </Sheet>
      <Sheet open={chatMenu} onClose={() => setChatMenu(false)} height="fit">
        <View style={{ paddingHorizontal: space.page, gap: 4 }}>
          <Action
            icon="User"
            label="View profile"
            onPress={() => {
              setChatMenu(false);
              openProfile(id);
            }}
          />
          <Action
            icon="Settings"
            label="Chat settings"
            onPress={() => {
              setChatMenu(false);
              setTimeout(() => setSettings(true), 250);
            }}
          />
          <Action
            icon="Ban"
            label={`Block ${who?.person?.full_name?.split(" ")[0] ?? "this person"}`}
            danger
            onPress={async () => {
              setChatMenu(false);
              const name = who?.person?.full_name?.split(" ")[0] ?? "this person";
              const yes = await confirm({
                title: `Block ${name}?`,
                body: "You won't see each other's posts or messages, and they won't be told.",
                confirm: "Block",
                danger: true,
              });
              if (!yes) return;
              const { error } = await supabase.rpc("block_user", { _target: id });
              if (error) return toast.show(friendlyError(error), "error");
              toast.show(`${name} is blocked`);
              router.back();
            }}
          />
        </View>
      </Sheet>
      <ChatSettings open={settings} onClose={() => setSettings(false)} />
    </KeyboardAvoidingView>
  );
}

function Action({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const { colors } = useTheme();
  const c = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale scaleTo={0.98} onPress={onPress} style={styles.action} accessibilityRole="button">
      <Icon name={icon} size={21} color={c} />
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
  dayWrap: { alignItems: "center", marginVertical: 10 },
  day: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999 },
  hello: { alignItems: "center", paddingVertical: 40, gap: 2 },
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
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 140,
    borderRadius: radius.round,
    paddingHorizontal: 16,
    paddingTop: 11,
    paddingBottom: 11,
    fontFamily: fonts.sans,
    fontSize: 16,
  },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", marginBottom: 0 },
  action: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 6 },
});
