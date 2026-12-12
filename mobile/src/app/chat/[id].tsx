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
import { albumable, Bubble } from "@/components/chat/Bubble";
import { AttachSheet, PhotoPicker, type AttachResult, type PickerStart } from "@/components/chat/AttachPicker";
import { MediaSheet, MuteSheet, NicknameSheet, SearchSheet, ThemeSheet } from "@/components/chat/ChatExtras";
import { WallpaperSheet, WallpaperView } from "@/components/chat/Wallpaper";
import { themeColor, themeLabel, useChatMute, useChatTheme, useWallpaper } from "@/lib/chat-look";
import { usePrefs } from "@/lib/prefs";
import { useQueryClient } from "@tanstack/react-query";
import * as ImageManipulator from "expo-image-manipulator";
import { MediaViewer, type Viewing } from "@/components/chat/MediaViewer";
import { VoicePlayer } from "@/components/chat/VoicePlayer";
import { Image as ExpoImage } from "expo-image";
import { haptic } from "@/lib/haptics";
import { useConfirm } from "@/components/Confirm";
import { friendlyError } from "@/lib/errors";
import { openProfile } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { MediaPanel } from "@/components/chat/MediaPanel";
import { useVoiceRecorder, VoiceButton, VoicePanel, voiceLabel } from "@/components/chat/VoiceButton";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useCalls } from "@/lib/calls/CallProvider";
import { openViewOnce, usePerson, useThread, useTyping, viewOnceKind, type Message } from "@/lib/chats";
import { preparePhoto, uploadMedia, uploadPhoto } from "@/lib/media";
import { compressVideo } from "../../../modules/ember-media";
import { GIPHY_STICKER, stickerMessage } from "@/lib/stickers";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Row =
  | { kind: "msg"; m: Message; first: boolean; last: boolean; album?: Message[] }
  | { kind: "day"; label: string; key: string }
  | { kind: "note"; label: string; key: string };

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
  // The sheets behind the ⋯ menu.
  const [extra, setExtra] = useState<null | "theme" | "wallpaper" | "mute" | "search" | "media" | "nickname">(null);
  const openExtra = (v: NonNullable<typeof extra>) => {
    setChatMenu(false);
    setTimeout(() => setExtra(v), 250);
  };
  const qc = useQueryClient();
  const prefs = usePrefs();
  const chatTheme = useChatTheme(me, id);
  const tint = themeColor(chatTheme?.theme);
  const wallpaper = useWallpaper(id);
  const mute = useChatMute(me, id);
  useSystemBars();
  const who = usePerson(id).data;
  const realName = who?.person?.full_name ?? "";
  const shownName = prefs.nicknames[id] || realName;
  const thread = useThread(me, id);
  const typing = useTyping(me, id);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [held, setHeld] = useState<Message | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // Stickers and GIFs open where the keyboard was, at the keyboard's own height.
  const [panel, setPanel] = useState(false);
  const [kbHeight, setKbHeight] = useState(300);
  // Searching GIFs or stickers brings up the keyboard too: then the panel stays open above it,
  // shorter, with the search box and results in view (it used to close).
  const searching = useRef(false);
  const [panelSearch, setPanelSearch] = useState(false);
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", (e) => {
      if (searching.current) return;
      setKbHeight(Math.max(260, Math.min(e.endCoordinates.height, 380)));
      setPanel(false);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => setPanelSearch(false));
    return () => {
      sub.remove();
      hide.remove();
    };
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
    const at = (x: Message) => new Date(x.created_at ?? Date.now());
    const close = (a: Message | undefined, b: Message, within: number) =>
      !!a &&
      a.sender_id === b.sender_id &&
      Math.abs(at(a).getTime() - at(b).getTime()) < within &&
      at(a).toDateString() === at(b).toDateString();
    for (let i = 0; i < ms.length; i++) {
      // Photos and videos sent together (within two minutes, no words until the last) become one album.
      let j = i;
      if (albumable(ms[i], true))
        while (j + 1 < ms.length && albumable(ms[j], false) && albumable(ms[j + 1], true) && !ms[j + 1].reply_to && close(ms[j + 1], ms[j], 120_000))
          j++;
      const m = ms[j];
      const prev = ms[i - 1];
      const next = ms[j + 1];
      const d = at(ms[i]);
      if (!prev || at(prev).toDateString() !== d.toDateString())
        out.push({ kind: "day", label: dayLabel(d), key: `day-${d.toDateString()}` });
      out.push({ kind: "msg", m, first: !close(prev, ms[i], 5 * 60_000), last: !close(next, m, 5 * 60_000), album: j > i ? ms.slice(i, j + 1) : undefined });
      i = j;
    }
    // "You changed the theme to Ocean", where it happened among the messages.
    if (chatTheme?.updated_at && chatTheme.theme) {
      const at = new Date(chatTheme.updated_at).getTime();
      const by = chatTheme.updated_by === me ? "You" : shownName.split(" ")[0] || "They";
      const label = chatTheme.theme === "default" ? `${by} set the theme back to Ember` : `${by} changed the theme to ${themeLabel(chatTheme.theme)}`;
      const note: Row = { kind: "note", label, key: `theme-${chatTheme.updated_at}` };
      let idx = out.length;
      for (let k = out.length - 1; k >= 0; k--) {
        const r = out[k];
        if (r.kind === "msg" && new Date(r.m.created_at ?? 0).getTime() <= at) break;
        idx = k;
      }
      // Only when it falls among the loaded messages, not before the oldest one.
      if (idx > 0 || thread.messages.length === 0 || new Date(thread.messages[0].created_at ?? 0).getTime() <= at) out.splice(idx, 0, note);
    }
    return out.reverse();
  }, [thread.messages, chatTheme, me, shownName]);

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

  const rec = useVoiceRecorder({
    onSend: (uri, seconds, once) => sendVoice(uri, seconds, once),
    onHint: () => toast.show("Hold the mic to record"),
    onDenied: () => toast.show("Ember needs the microphone for voice messages. You can allow it in your phone's settings."),
    onFailed: () => toast.show("Couldn't start recording. Please try again.", "error"),
  });
  const sendVoice = (uri: string, seconds: number, once?: boolean) => {
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread
      .send({ content: voiceLabel(seconds), image_url: uri, reply_to: reply, viewOnce: once ? "voice" : undefined }, () =>
        uploadMedia("voice-messages", uri, "audio/mp4", undefined, "m4a")
      )
      .catch((e) => toast.show((e as Error).message, "error"));
  };

  const sendPicked = (content: string, image_url?: string) => {
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    thread.send({ content, image_url, reply_to: reply }).catch((e) => toast.show((e as Error).message, "error"));
  };

  // The paperclip: the attach sheet, then the full picker (see AttachPicker).
  const [attach, setAttach] = useState(false);
  const [picker, setPicker] = useState<PickerStart | null>(null);
  const sendAttach = ({ items, caption, hd, once }: AttachResult) => {
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    // Uploads run side by side, but each waits for the one before to be saved, so an album keeps its order.
    let prev: Promise<unknown> | undefined;
    items.forEach((p, i) => {
      const lastOne = i === items.length - 1;
      const words = lastOne && !once ? caption : "";
      // Only the first carries the reply, and only the last the caption (an album shows it under the photos).
      const fields = { reply_to: i === 0 ? reply : null, image_url: p.uri };
      const job = p.video
        ? thread.send(
            { ...fields, content: words || "🎥 Video", viewOnce: once ? "video" : undefined },
            async () => {
              // HD sends the video as it is; otherwise it's shrunk to 720p first.
              const file = hd ? p.uri : await compressVideo(p.uri);
              return uploadMedia("chat-images", file, file === p.uri ? (p.mime ?? "video/mp4") : "video/mp4");
            },
            prev
          )
        : thread.send(
            { ...fields, content: words, viewOnce: once ? "photo" : undefined },
            async () => {
              let uri = p.uri;
              let w = p.width;
              let h = p.height;
              if (p.rotate) {
                const img = await ImageManipulator.ImageManipulator.manipulate(p.uri).rotate(p.rotate).renderAsync();
                const turned = await img.saveAsync({ format: ImageManipulator.SaveFormat.JPEG, compress: 0.95 });
                uri = turned.uri;
                w = turned.width;
                h = turned.height;
              }
              const prepared = hd ? await preparePhoto(uri, w, h, 2560, 0.92) : await preparePhoto(uri, w, h, 1600);
              return uploadPhoto("chat-images", prepared);
            },
            prev
          );
      job.catch((e) => toast.show((e as Error).message, "error"));
      prev = job;
    });
  };

  // Full screen photos and videos, and opening a view-once message you were sent.
  const [viewing, setViewing] = useState<Viewing>(null);
  const [onceText, setOnceText] = useState<string | null>(null);
  const [onceVoice, setOnceVoice] = useState<string | null>(null);
  const openOnce = async (m: Message) => {
    const kind = viewOnceKind(m);
    try {
      const got = await openViewOnce(m.id);
      thread.setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, view_once_opened_at: new Date().toISOString() } : x)));
      if (!got) return toast.show("This was already opened.");
      if (kind === "text") setOnceText(got);
      else if (kind === "voice") setOnceVoice(got);
      else setViewing({ uri: got, video: kind === "video", once: true });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  // Hold Send for the view-once choice (WhatsApp has none for text; this is Ember's).
  const [sendMenu, setSendMenu] = useState(false);
  const sendOnce = async () => {
    setSendMenu(false);
    const body = text.trim();
    if (!body) return;
    setText("");
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    typing.stop();
    try {
      await thread.send({ content: body, reply_to: reply, viewOnce: "text" });
    } catch (e) {
      toast.show((e as Error).message, "error");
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
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Text variant="name" numberOfLines={1} style={{ flexShrink: 1 }}>
                {shownName || " "}
              </Text>
              {!!mute.data && <Icon name="BellOff" size={14} color={colors.mutedForeground} />}
            </View>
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

      <View style={styles.flex}>
        <WallpaperView w={wallpaper} />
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
          keyExtractor={(r) => {
            if (r.kind !== "msg") return r.key;
            const head = r.album?.[0] ?? r.m;
            return head._key ?? head.id;
          }}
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
            item.kind === "note" ? (
              <View style={styles.dayWrap}>
                <View style={[styles.day, { backgroundColor: colors.secondary }]}>
                  <Text variant="second" tone="muted" style={{ fontSize: 12, fontFamily: fonts.sansMedium }}>
                    {item.label}
                  </Text>
                </View>
              </View>
            ) : item.kind === "day" ? (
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
                quoted={(item.album?.[0] ?? item.m).reply_to ? (byId.get((item.album?.[0] ?? item.m).reply_to!) ?? null) : null}
                album={item.album}
                tint={tint}
                otherName={shownName.split(" ")[0] || "Them"}
                onLongPress={setHeld}
                onOpenMedia={setViewing}
                onOpenOnce={openOnce}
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
      </View>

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

      {rec.active && <VoicePanel rec={rec} bottom={rec.holding ? 0 : Math.max(insets.bottom, 8)} />}
      <View
        style={[
          styles.composer,
          { paddingBottom: panel ? 8 : Math.max(insets.bottom, 8), borderColor: colors.border },
          rec.active && !rec.holding && styles.hidden,
        ]}
      >
        <IconButton
          icon="Paperclip"
          label="Photos, videos, camera and stickers"
          variant="plain"
          onPress={() => {
            Keyboard.dismiss();
            setPanel(false);
            setAttach(true);
          }}
        />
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
            accessibilityLabel="Send. Hold to send as view once"
            scaleTo={0.88}
            onPress={send}
            delayLongPress={320}
            onLongPress={() => {
              haptic.hold();
              setSendMenu(true);
            }}
            style={[styles.send, { backgroundColor: tint ?? colors.foreground }]}
          >
            <Icon name="Send" size={19} color={tint ? "#fff" : colors.background} />
          </PressableScale>
        ) : (
          <VoiceButton rec={rec} />
        )}
      </View>
      {panel && (
        <View style={{ paddingBottom: panelSearch ? 0 : insets.bottom }}>
          <MediaPanel
            height={panelSearch ? 250 : kbHeight}
            onSearching={(on) => {
              searching.current = on;
              if (on) setPanelSearch(true);
            }}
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
        <View style={{ paddingHorizontal: space.page, gap: 2 }}>
          <Action
            icon="User"
            label="View profile"
            onPress={() => {
              setChatMenu(false);
              openProfile(id);
            }}
          />
          <Action icon="Search" label="Search in chat" onPress={() => openExtra("search")} />
          <Action icon="Images" label="Photos, videos and links" onPress={() => openExtra("media")} />
          <Action icon="Palette" label={`Theme · ${themeLabel(chatTheme?.theme)}`} onPress={() => openExtra("theme")} />
          <Action icon="Image" label="Wallpaper" onPress={() => openExtra("wallpaper")} />
          <Action
            icon={mute.data ? "Bell" : "BellOff"}
            label={mute.data ? "Notifications muted" : "Mute notifications"}
            onPress={() => openExtra("mute")}
          />
          <Action
            icon="PenLine"
            label={prefs.nicknames[id] ? `Nickname · ${prefs.nicknames[id]}` : "Nickname"}
            onPress={() => openExtra("nickname")}
          />
          <Action
            icon="Flag"
            label="Report"
            danger
            onPress={async () => {
              setChatMenu(false);
              const name = realName.split(" ")[0] || "this person";
              const yes = await confirm({
                title: `Report ${name}?`,
                body: "Ember's team will take a look. They won't be told you reported them.",
                confirm: "Report",
                danger: true,
              });
              if (!yes) return;
              const { error } = await supabase
                .from("reports")
                .insert({ reporter_id: me, reported_id: id, reported_type: "user", reason: "Reported from a chat" });
              if (error) return toast.show(friendlyError(error), "error");
              toast.show("Thanks. Ember's team will take a look.");
            }}
          />
          <Action
            icon="Ban"
            label={`Block ${realName.split(" ")[0] || "this person"}`}
            danger
            onPress={async () => {
              setChatMenu(false);
              const name = realName.split(" ")[0] || "this person";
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
      <ThemeSheet
        open={extra === "theme"}
        onClose={() => setExtra(null)}
        me={me}
        other={id}
        current={chatTheme?.theme ?? "default"}
        onSaved={(v) => qc.setQueryData(["chat-theme", me, id], v)}
      />
      <WallpaperSheet open={extra === "wallpaper"} onClose={() => setExtra(null)} other={id} />
      <MuteSheet
        open={extra === "mute"}
        onClose={() => setExtra(null)}
        me={me}
        other={id}
        mute={mute.data ?? null}
        onChanged={(m) => qc.setQueryData(["chat-mute", me, id], m)}
      />
      <SearchSheet open={extra === "search"} onClose={() => setExtra(null)} me={me} other={id} />
      <MediaSheet open={extra === "media"} onClose={() => setExtra(null)} me={me} other={id} onOpen={setViewing} />
      <NicknameSheet open={extra === "nickname"} onClose={() => setExtra(null)} other={id} name={realName || "them"} />
      <AttachSheet
        open={attach}
        onClose={() => setAttach(false)}
        onPicker={(start) => setTimeout(() => setPicker(start), 200)}
        onStickers={() => setTimeout(() => setPanel(true), 200)}
      />
      <PhotoPicker start={picker} onClose={() => setPicker(null)} onSend={sendAttach} />
      <MediaViewer item={viewing} onClose={() => setViewing(null)} />
      <Sheet open={sendMenu} onClose={() => setSendMenu(false)} height="fit">
        <View style={{ paddingHorizontal: space.page, gap: 4 }}>
          <PressableScale scaleTo={0.98} onPress={sendOnce} style={styles.onceRow} accessibilityRole="button">
            <View style={[styles.onceMark, { borderColor: colors.foreground }]}>
              <Text style={styles.onceNum}>1</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="body">Send as view once</Text>
              <Text variant="second" tone="muted">
                They can read it once. Then it shows as Opened.
              </Text>
            </View>
          </PressableScale>
        </View>
      </Sheet>
      <Sheet open={onceText !== null} onClose={() => setOnceText(null)} height="fit">
        <View style={{ paddingHorizontal: space.page, gap: 10, paddingBottom: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={[styles.onceMark, { borderColor: colors.foreground }]}>
              <Text style={styles.onceNum}>1</Text>
            </View>
            <Text variant="second" tone="muted">
              View once. It's gone when you close this.
            </Text>
          </View>
          <Text variant="body">{onceText}</Text>
        </View>
      </Sheet>
      <Sheet open={onceVoice !== null} onClose={() => setOnceVoice(null)} height="fit">
        {onceVoice && (
          <View style={{ paddingHorizontal: space.page, gap: 10, paddingBottom: 12 }}>
            <Text variant="second" tone="muted">
              View once voice message. It's gone when you close this.
            </Text>
            <View style={[styles.onceVoice, { backgroundColor: colors.chatSurface }]}>
              <VoicePlayer uri={onceVoice} content="🎤 Voice message" fg={colors.foreground} />
            </View>
          </View>
        )}
      </Sheet>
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
  hidden: { height: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden", borderTopWidth: 0 },
  onceRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  onceMark: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceNum: { fontSize: 12, fontFamily: "Figtree-Bold", lineHeight: 14 },
  onceToggle: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceVoice: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  previewTile: { width: 110, height: 150, borderRadius: 14, overflow: "hidden", backgroundColor: "#000" },
  previewPlay: {
    position: "absolute",
    left: 39,
    top: 59,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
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
