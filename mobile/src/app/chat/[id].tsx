import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { BackHandler, FlatList, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { lastSeen } from "@shared/time";
import { isOnline } from "@/lib/presence";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { albumable, Bubble } from "@/components/chat/Bubble";
import { takeSharedForChat } from "@/lib/share-in";
import { checkDocument } from "@/lib/documents";
import { LIVE_DURATIONS, startLive, stopLive, useLiveShare } from "@/lib/live-location";
import { setNoScreenshots, useChatPrivacy } from "@/lib/chat-privacy";
import { canLock, unlock } from "@/lib/biometrics";
import { AttachSheet, type AttachItem, type AttachResult, type PickedDoc } from "@/components/chat/AttachPicker";
import { TypingBubble } from "@/components/chat/TypingBubble";
import { ChatCamera } from "@/components/chat/ChatCamera";
import { MediaEditor } from "@/components/chat/MediaEditor";
import { PollComposer } from "@/components/chat/PollComposer";
import { contactMessage, locationMessage } from "@/lib/message-votes";
import * as Contacts from "expo-contacts";
import * as Location from "expo-location";
import { MediaSheet, MuteSheet, NicknameSheet, SearchSheet, ThemeSheet } from "@/components/chat/ChatExtras";
import { HoldMenu, type HoldAction } from "@/components/chat/HoldMenu";
import { EmberShareSheet } from "@/components/reshare/EmberShareSheet";
import {
  EDIT_MS,
  editMessage,
  reportMessage,
  UNSEND_MS,
  useChatPins,
  useHiddenMessages,
  useMessageReactions,
  useStarred,
} from "@/lib/message-actions";
import { storyReplyOf } from "@shared/story-reply";
import { sharedOf } from "@/lib/shared-links";
import { WallpaperSheet, WallpaperView } from "@/components/chat/Wallpaper";
import { themeColor, themeLabel, useChatMute, useChatTheme, useWallpaper } from "@/lib/chat-look";
import { getPrefs, setPref, usePrefs } from "@/lib/prefs";
import { setNextVoice } from "@/lib/voice-playback";
import { useNoScreenshots } from "@/lib/no-screenshots";
import { Button } from "@/components/Button";
import { useQueryClient } from "@tanstack/react-query";
import * as ImageManipulator from "expo-image-manipulator";
import { MediaViewer, OnceLayer, type Viewing } from "@/components/chat/MediaViewer";
import { VoicePlayer } from "@/components/chat/VoicePlayer";
import { Image as ExpoImage } from "expo-image";
import { haptic } from "@/lib/haptics";
import { useConfirm } from "@/components/Confirm";
import { friendlyError } from "@/lib/errors";
import { openProfile } from "@/lib/nav";
import { supabase } from "@/lib/supabase";
import { MediaPanel } from "@/components/chat/MediaPanel";
import { useVoiceRecorder, VoiceButton, VoiceHoldStrip, VoicePanel, voiceLabel } from "@/components/chat/VoiceButton";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useCalls } from "@/lib/calls/CallProvider";
import { describeCall, useChatCalls, type CallLog } from "@/lib/calls/history";
import { openViewOnce, usePerson, useThread, useTyping, viewOnceKind, type Message } from "@/lib/chats";
import { preparePhoto, uploadMedia, uploadPhoto } from "@/lib/media";
import { compressVideo } from "../../../modules/ember-media";
import { rememberLocalVideo } from "@/lib/local-videos";
import * as FS from "expo-file-system/legacy";
import { setUploadStage } from "@/lib/upload-progress";

import { GIPHY_STICKER, stickerMessage } from "@/lib/stickers";
import { useUserId } from "@/lib/session";
import { TimerSheet, ScheduleSheet, ScheduledSheet } from "@/components/chat/ChatTiming";
import {
  cancelScheduled,
  scheduleMessage,
  sendScheduledNow,
  setChatTimer,
  timerLabel,
  useChatTimer,
  useScheduled,
  whenLabel,
} from "@/lib/chat-timing";
import { clearVoiceDraft, draftsReady, getDraft, setTextDraft, setVoiceDraft, type VoiceDraft } from "@/lib/drafts";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** The largest video a chat sends, after shrinking. */
const VIDEO_MAX_MB = 100;

type Row =
  | { kind: "msg"; m: Message; first: boolean; last: boolean; album?: Message[] }
  | { kind: "day"; label: string; key: string }
  | { kind: "note"; label: string; key: string }
  | { kind: "unread"; label: string; key: string }
  | { kind: "call"; call: CallLog; key: string };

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
  const { id, text: preset, shared } = useLocalSearchParams<{ id: string; text?: string; shared?: string }>();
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
  // Screenshot blocking for this chat (either person can switch it on, for both phones).
  const privacy = useChatPrivacy(me, id);
  useNoScreenshots(privacy.no_screenshots);
  // A chat you locked asks for your fingerprint before it shows.
  const chatLocked = prefs.lockedChats.includes(id);
  const [unlocked, setUnlocked] = useState(() => !getPrefs().lockedChats.includes(id));
  const openLocked = async () => {
    if (await unlock("Open this chat")) setUnlocked(true);
  };
  useEffect(() => {
    if (chatLocked && !unlocked) openLocked();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleChatLock = async () => {
    const on = !chatLocked;
    if (on && !(await canLock())) return toast.show("Set up a fingerprint, face or screen lock on your phone first.", "error");
    if (!(await unlock(on ? "Lock this chat" : "Unlock this chat"))) return;
    const list = getPrefs().lockedChats.filter((x) => x !== id);
    setPref("lockedChats", on ? [...list, id] : list);
    setUnlocked(true);
    toast.show(on ? "This chat now asks for your fingerprint" : "Chat lock turned off");
  };
  const toggleScreenshots = async () => {
    const on = !privacy.no_screenshots;
    try {
      await setNoScreenshots(me, id, on);
      toast.show(on ? "Screenshots are blocked in this chat for both of you" : "Screenshots allowed again");
    } catch {
      toast.show(privacy.ready ? "Couldn't change that. Try again." : "This needs a small server update first.", "error");
    }
  };
  const chatTheme = useChatTheme(me, id);
  const calls = useChatCalls(me, id).data;
  const tint = themeColor(chatTheme?.theme);
  const wallpaper = useWallpaper(id);
  const mute = useChatMute(me, id);
  useSystemBars();
  const who = usePerson(id).data;
  const realName = who?.person?.full_name ?? "";
  const shownName = prefs.nicknames[id] || realName;
  const thread = useThread(me, id);
  const { reactions, react } = useMessageReactions(
    me,
    id,
    thread.messages.map((m) => m.id)
  );
  const { pins, toggle: togglePin } = useChatPins(me, id);
  const { starred, toggle: toggleStar } = useStarred(me);
  const { hidden, hide } = useHiddenMessages(me);
  const typing = useTyping(me, id);
  // Words left unsent last time wait in the box (a link shared in takes their place).
  const [text, setText] = useState(() => (typeof preset === "string" ? preset : (getDraft(me, id)?.text ?? "")));
  const [voiceDraft, setVoiceDraftState] = useState<VoiceDraft | undefined>(() => getDraft(me, id)?.voice);
  useEffect(() => {
    // The drafts may still be loading as the chat opens.
    let alive = true;
    draftsReady().then(() => {
      if (!alive) return;
      const d = getDraft(me, id);
      if (typeof preset !== "string" && d?.text) setText((t) => t || d.text!);
      if (d?.voice) setVoiceDraftState((v) => v ?? d.voice);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, id]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [held, setHeld] = useState<Message | null>(null);
  // Choosing several messages (Select), editing one, its info, forwarding, deleting.
  const [selected, setSelected] = useState<Map<string, Message> | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  useEffect(() => {
    if (!editing) setTextDraft(me, id, text);
  }, [me, id, text, editing]);
  const [info, setInfo] = useState<Message | null>(null);
  const [forwarding, setForwarding] = useState<Message[] | null>(null);
  const [deleting, setDeleting] = useState<Message[] | null>(null);
  const [starredOpen, setStarredOpen] = useState(false);
  const [pinAt, setPinAt] = useState(0);
  const list = useRef<FlatList<Row>>(null);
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
  // "3 new messages": where the messages you hadn't read start, as the chat opened. It stays
  // until you leave the chat.
  // When a voice note ends, the next message plays too if it's a voice note.
  useEffect(() => {
    const isVoice = (x: Message) =>
      !x.view_once && !x.deleted_at && !!x.image_url && ((x.content ?? "").startsWith("🎤") || /\.(webm|m4a|ogg|mp3|aac|mp4a)(\?|#|$)/i.test(x.image_url));
    const ms = thread.messages.filter((x) => !hidden.has(x.id));
    return setNextVoice((uri) => {
      const i = ms.findIndex((x) => x.image_url && x.image_url.split("#")[0] === uri);
      const n = i >= 0 ? ms[i + 1] : undefined;
      if (!n || !isVoice(n)) return null;
      const mine = n.sender_id === me;
      return { uri: n.image_url!, who: mine ? "You" : shownName, chat: id };
    });
  }, [thread.messages, hidden, me, id, shownName]);

  // Opening a chat you marked as unread takes the mark off.
  useEffect(() => {
    if (getPrefs().markedUnread.includes(id)) setPref("markedUnread", getPrefs().markedUnread.filter((x) => x !== id));
  }, [id]);
  const [unreadFrom, setUnreadFrom] = useState<{ id: string; n: number } | null>(null);
  const unreadChecked = useRef(false);
  useEffect(() => {
    if (!thread.fresh || unreadChecked.current) return;
    unreadChecked.current = true;
    const theirs = thread.messages.filter((x) => x.sender_id === id && !x.read && !x._local);
    if (theirs.length) setUnreadFrom({ id: theirs[0].id, n: theirs.length });
  }, [thread.fresh, thread.messages, id]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    // Messages whose disappearing time has passed are gone at once, before the server clears them.
    const now = Date.now();
    const ms = thread.messages.filter((x) => !hidden.has(x.id) && !(x.expires_at && Date.parse(x.expires_at) <= now));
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
        while (
          j + 1 < ms.length &&
          albumable(ms[j], false) &&
          albumable(ms[j + 1], true) &&
          !ms[j + 1].reply_to &&
          close(ms[j + 1], ms[j], 120_000)
        )
          j++;
      const m = ms[j];
      const prev = ms[i - 1];
      const next = ms[j + 1];
      const d = at(ms[i]);
      if (!prev || at(prev).toDateString() !== d.toDateString())
        out.push({ kind: "day", label: dayLabel(d), key: `day-${d.toDateString()}` });
      if (unreadFrom && ms.slice(i, j + 1).some((x) => x.id === unreadFrom.id))
        out.push({
          kind: "unread",
          label: unreadFrom.n === 1 ? "1 new message" : `${unreadFrom.n} new messages`,
          key: "unread-line",
        });
      out.push({
        kind: "msg",
        m,
        first: !close(prev, ms[i], 5 * 60_000),
        last: !close(next, m, 5 * 60_000),
        album: j > i ? ms.slice(i, j + 1) : undefined,
      });
      i = j;
    }
    // "You changed the theme to Ocean", where it happened among the messages.
    if (chatTheme?.updated_at && chatTheme.theme) {
      const at = new Date(chatTheme.updated_at).getTime();
      const by = chatTheme.updated_by === me ? "You" : shownName.split(" ")[0] || "They";
      const label =
        chatTheme.theme === "default" ? `${by} set the theme back to Ember` : `${by} changed the theme to ${themeLabel(chatTheme.theme)}`;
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
    // Calls ("Missed voice call", "Video call · 3:12") where they happened among the messages.
    const oldest = thread.messages.length ? new Date(thread.messages[0].created_at ?? 0).getTime() : 0;
    for (const c of [...(calls ?? [])].reverse()) {
      const t = new Date(c.started_at).getTime();
      if (thread.messages.length && t < oldest) continue;
      let idx = out.length;
      for (let k = out.length - 1; k >= 0; k--) {
        const r = out[k];
        const rt =
          r.kind === "msg" ? new Date(r.m.created_at ?? 0).getTime() : r.kind === "call" ? new Date(r.call.started_at).getTime() : null;
        if (rt !== null && rt <= t) break;
        idx = k;
      }
      out.splice(idx, 0, { kind: "call", call: c, key: `call-${c.id}` });
    }
    return out.reverse();
  }, [thread.messages, chatTheme, me, shownName, hidden, calls, unreadFrom]);

  // The chat opens at the first message you hadn't read, when there are more than fit on screen.
  const openedAtUnread = useRef(false);
  useEffect(() => {
    if (openedAtUnread.current || !unreadFrom) return;
    const i = rows.findIndex((r) => r.kind === "unread");
    if (i < 0) return;
    openedAtUnread.current = true;
    if (i < 8) return;
    setTimeout(() => list.current?.scrollToIndex({ index: i, viewPosition: 0.85, animated: false }), 120);
  }, [rows, unreadFrom]);

  // Scrolled up: a button back to the newest message, with how many came in meanwhile.
  const [awayFromNewest, setAwayFromNewest] = useState(false);
  const [newBelow, setNewBelow] = useState(0);
  const lastSeenCount = useRef(0);
  useEffect(() => {
    const theirs = thread.messages.filter((x) => x.sender_id === id).length;
    if (awayFromNewest && theirs > lastSeenCount.current) setNewBelow((n) => n + theirs - lastSeenCount.current);
    lastSeenCount.current = theirs;
  }, [thread.messages, id, awayFromNewest]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    haptic.send();
    setText("");
    if (editing) {
      const target = editing;
      setEditing(null);
      if (body === target.content) return;
      thread.setMessages((prev) => prev.map((x) => (x.id === target.id ? { ...x, content: body, edited: true } : x)));
      try {
        await editMessage(target.id, body);
      } catch (e) {
        thread.setMessages((prev) => prev.map((x) => (x.id === target.id ? target : x)));
        toast.show(friendlyError(e), "error");
      }
      return;
    }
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
    onHint: () => toast.show("Too short to send. Tap the mic, or hold it and let go to send"),
    onAllowed: () => toast.show("Microphone on. Tap the mic to record"),
    onDenied: () => toast.show("Ember needs the microphone for voice messages. You can allow it in your phone's settings."),
    onFailed: () => toast.show("Couldn't start recording. Please try again.", "error"),
  });
  // Leaving the chat while recording keeps the recording as a draft, as WhatsApp does.
  const [stashing, setStashing] = useState(false);
  const leaving = useRef<null | (() => void)>(null);
  usePreventRemove(rec.active || stashing, ({ repeat }) => {
    if (stashing) return;
    setStashing(true);
    leaving.current = repeat;
    rec
      .stash()
      .then(async (got) => {
        if (got) await setVoiceDraft(me, id, got.uri, got.seconds, got.once);
      })
      .catch(() => {})
      .finally(() => setStashing(false));
  });
  // Once the recording is saved and nothing holds the screen any more, leave as asked.
  useEffect(() => {
    if (stashing || rec.active || !leaving.current) return;
    const go = leaving.current;
    leaving.current = null;
    go();
  }, [stashing, rec.active]);
  const sendVoiceDraft = () => {
    if (!voiceDraft) return;
    sendVoice(voiceDraft.uri, voiceDraft.seconds, voiceDraft.once);
    clearVoiceDraft(me, id, true);
    setVoiceDraftState(undefined);
  };
  const dropVoiceDraft = () => {
    clearVoiceDraft(me, id);
    setVoiceDraftState(undefined);
  };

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

  // A document from the paperclip: up to 100 MB, sent as the web sends it (messages.file).
  const sendDocument = (d: PickedDoc) => {
    const check = checkDocument(d.name, d.type, d.size);
    if (!check.ok) return toast.show(check.reason, "error");
    const reply = replyTo?.id ?? null;
    setReplyTo(null);
    const name =
      d.name
        .normalize("NFC")
        .replace(/[\u0000-\u001f]+/g, " ")
        .trim()
        .slice(0, 200) || "File";
    thread
      .send({ content: `📄 ${name}`, reply_to: reply, file: { name, size: d.size, type: check.type, localUri: d.uri } }, () =>
        uploadMedia(
          "chat-files",
          d.uri,
          check.type,
          (p) => setUploadStage(d.uri, { phase: "sending", pct: p }),
          check.ext || undefined
        ).finally(() => setUploadStage(d.uri, null))
      )
      .catch((e) => toast.show((e as Error).message, "error"));
  };

  // Ember's camera, then the preview (trim, HD, caption) before sending.
  const [camera, setCamera] = useState(false);
  const [editing2, setEditing2] = useState<AttachItem | null>(null);
  const [polling, setPolling] = useState(false);
  // Your location, as the web sends it (a Maps link), after a quick yes.
  const [locating, setLocating] = useState(false);
  const sharingLive = useLiveShare();
  const shareLive = async (minutes: number) => {
    setLocating(false);
    try {
      toast.show("Finding where you are…");
      const content = await startLive(me, id, shownName || "them", minutes);
      thread.send({ content, reply_to: replyTo?.id ?? null }).catch((e) => toast.show((e as Error).message, "error"));
      setReplyTo(null);
    } catch (e) {
      toast.show((e as Error).message || "Couldn't share your live location.", "error");
    }
  };
  const sendLocation = async () => {
    setLocating(false);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return toast.show("Allow Ember to use your location in your phone's settings, then try again.", "error");
    try {
      toast.show("Finding where you are…");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      thread
        .send({ content: locationMessage(pos.coords.latitude, pos.coords.longitude), reply_to: replyTo?.id ?? null })
        .catch((e) => toast.show((e as Error).message, "error"));
      setReplyTo(null);
    } catch {
      toast.show("Couldn't find your location. Check that location is on, then try again.", "error");
    }
  };
  // A phone contact you pick: their name and number.
  const sendContact = async () => {
    try {
      const c = await Contacts.presentContactPickerAsync();
      if (!c) return;
      const phone = c.phoneNumbers?.find((n) => n.number)?.number;
      if (!phone) return toast.show("That contact has no phone number.");
      const name = c.name || [c.firstName, c.lastName].filter(Boolean).join(" ") || phone;
      thread
        .send({ content: contactMessage(name, phone), reply_to: replyTo?.id ?? null })
        .catch((e) => toast.show((e as Error).message, "error"));
      setReplyTo(null);
    } catch {
      toast.show("Couldn't open your contacts.", "error");
    }
  };

  // The paperclip: the attach sheet, which sends what you pick straight away (see AttachPicker).
  const [attach, setAttach] = useState(false);
  // They see "recording audio…" or "choosing a photo…" while you do (a minute and a half at most).
  useEffect(() => {
    if (rec.active) typing.setActivity("recording", 8000);
    else if (attach) typing.setActivity("choosing", 90_000);
    else typing.setActivity(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.active, attach]);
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
              try {
                if (!hd) setUploadStage(p.uri, { phase: "preparing", pct: 0 });
                const file = hd ? p.uri : await compressVideo(p.uri);
                const info = await FS.getInfoAsync(file);
                const mb = info.exists ? info.size / 1048576 : 0;
                if (mb > VIDEO_MAX_MB) {
                  toast.show(
                    `Videos up to ${VIDEO_MAX_MB} MB can be sent. This one is ${Math.round(mb)} MB${hd ? ", so try it without HD" : ""}.`,
                    "error"
                  );
                  throw new Error("Too big");
                }
                setUploadStage(p.uri, { phase: "sending", pct: 0 });
                const url = await uploadMedia("chat-images", file, file === p.uri ? (p.mime ?? "video/mp4") : "video/mp4", (pct) =>
                  setUploadStage(p.uri, { phase: "sending", pct })
                );
                // It plays from the copy that was sent (the smaller one, unless HD), straight away.
                rememberLocalVideo(url, file);
                return url;
              } finally {
                setUploadStage(p.uri, null);
              }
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

  // Photos and videos shared into Ember from another app (the "Send to" screen).
  useEffect(() => {
    if (shared !== "1") return;
    const got = takeSharedForChat();
    if (!got?.items.length) {
      if (got?.text) setText(got.text);
      return;
    }
    const t = setTimeout(() => {
      if (got.items.length === 1) setEditing2(got.items[0]);
      else sendAttach({ items: got.items, caption: got.text, hd: false, once: false });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Full screen photos and videos, and opening a view-once message you were sent.
  const [viewing, setViewing] = useState<Viewing>(null);
  // A photo opens with every photo of this chat beside it: swipe left and right, as on WhatsApp.
  const messagesNow = useRef(thread.messages);
  messagesNow.current = thread.messages;
  const openMedia = useCallback((v: { uri: string; video: boolean }) => {
    if (v.video) return setViewing(v);
    const photos = messagesNow.current
      .filter(
        (m) =>
          !!m.image_url &&
          !m.view_once &&
          !m.deleted_at &&
          !m.content.startsWith("🎤") &&
          m.content.trim() !== "🎥 Video" &&
          !/\.(mp4|mov|m4v|webm|m4a|ogg|mp3|aac)(\?|#|$)/i.test(m.image_url)
      )
      .map((m) => m.image_url!);
    const at = photos.indexOf(v.uri);
    setViewing(at >= 0 && photos.length > 1 ? { ...v, gallery: photos, index: at } : v);
  }, []);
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

  // Disappearing messages and scheduled messages.
  const timer = useChatTimer(id);
  const [timerOpen, setTimerOpen] = useState(false);
  const pickTimer = async (minutes: number | null) => {
    setTimerOpen(false);
    const before = timer.data ?? null;
    qc.setQueryData(["chat-timer", id], minutes);
    try {
      await setChatTimer(id, minutes);
      toast.show(minutes ? `New messages disappear after ${timerLabel(minutes)}` : "Disappearing messages are off");
    } catch (e) {
      qc.setQueryData(["chat-timer", id], before);
      toast.show(friendlyError(e), "error");
    }
  };
  const scheduled = useScheduled(me, id);
  const [scheduling, setScheduling] = useState(false);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const schedule = async (at: Date) => {
    setScheduling(false);
    const body = text.trim();
    if (!body) return;
    try {
      await scheduleMessage(me, id, body, at);
      setText("");
      qc.invalidateQueries({ queryKey: ["scheduled", me, id] });
      toast.show(`Scheduled for ${whenLabel(at)}`);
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
  // Holding a message: what you can do with it.
  const plainText = (m: Message) => storyReplyOf(m)?.text || sharedOf(m.content)?.note || m.content;
  const closeHold = () => setHeld(null);
  const after = (fn: () => void) => () => {
    closeHold();
    fn();
  };
  // Photos sent together act as one message: deleting, forwarding or starring one takes them all.
  const albumOf = useMemo(() => {
    const map = new Map<string, Message[]>();
    for (const r of rows) if (r.kind === "msg" && r.album) for (const x of r.album) map.set(x.id, r.album);
    return map;
  }, [rows]);
  const holdActions = (m: Message): HoldAction[] => {
    const own = m.sender_id === me;
    const group = albumOf.get(m.id) ?? [m];
    const age = Date.now() - new Date(m.created_at ?? Date.now()).getTime();
    const out: HoldAction[] = [];
    if (m.deleted_at) {
      out.push({ key: "delete", icon: "Trash2", label: "Delete for me", danger: true, onPress: after(() => setDeleting(group)) });
      return out;
    }
    out.push({
      key: "reply",
      icon: "Undo2",
      label: "Reply",
      onPress: after(() => {
        setReplyTo(m);
        input.current?.focus();
      }),
    });
    if (plainText(m).trim() && !viewOnceKind(m))
      out.push({
        key: "copy",
        icon: "Copy",
        label: "Copy",
        onPress: after(() => {
          Clipboard.setStringAsync(plainText(m));
          toast.show("Copied");
        }),
      });
    if (!viewOnceKind(m) && !m._local)
      out.push({ key: "forward", icon: "Forward", label: "Forward", onPress: after(() => setForwarding(group)) });
    if (!m._local) {
      const pinned = pins.includes(m.id);
      out.push({
        key: "pin",
        icon: pinned ? "PinOff" : "Pin",
        label: pinned ? "Unpin" : "Pin",
        onPress: after(() =>
          togglePin(m.id)
            .then((on) => toast.show(on ? "Pinned" : "Unpinned"))
            .catch((e) => toast.show(friendlyError(e), "error"))
        ),
      });
      const star = starred.has(m.id);
      out.push({
        key: "star",
        icon: star ? "StarOff" : "Star",
        label: star ? "Unstar" : "Star",
        onPress: after(() =>
          Promise.all(group.map((x) => (starred.has(x.id) === star ? toggleStar(x.id) : Promise.resolve(!star))))
            .then((r) => r[0])
            .then((on) => toast.show(on ? "Starred. Find it under Starred messages" : "Unstarred"))
            .catch((e) => toast.show(friendlyError(e), "error"))
        ),
      });
    }
    if (own && !m._local && !m.image_url && !viewOnceKind(m) && !storyReplyOf(m) && age < EDIT_MS)
      out.push({
        key: "edit",
        icon: "Pencil",
        label: "Edit",
        onPress: after(() => {
          setReplyTo(null);
          setEditing(m);
          setText(m.content);
          setTimeout(() => input.current?.focus(), 250);
        }),
      });
    if (own && !m._local) out.push({ key: "info", icon: "Info", label: "Info", onPress: after(() => setInfo(m)) });
    out.push({
      key: "select",
      icon: "CheckCircle",
      label: "Select",
      onPress: after(() => setSelected(new Map(group.map((x) => [x.id, x])))),
    });
    if (!own)
      out.push({
        key: "report",
        icon: "Flag",
        label: "Report",
        danger: true,
        onPress: after(async () => {
          const ok = await confirm({
            title: "Report this message?",
            body: "Ember's team will look at it. They won't know it was you.",
            confirm: "Report",
            danger: true,
          });
          if (!ok) return;
          reportMessage(me, m.id, "Reported from a chat")
            .then(() => toast.show("Reported. Thanks for telling us."))
            .catch((e) => toast.show(friendlyError(e), "error"));
        }),
      });
    out.push({ key: "delete", icon: "Trash2", label: "Delete", danger: true, onPress: after(() => setDeleting(group)) });
    return out;
  };
  const myFace = (mid: string) => reactions.get(mid)?.find((r) => r.user_id === me)?.reaction_type ?? null;
  const onFace = (m: Message, type: string) => {
    const t = type || myFace(m.id);
    if (!t) return;
    haptic.like();
    react(m.id, t).catch((e) => toast.show(friendlyError(e), "error"));
  };
  const pick = (m: Message) =>
    setSelected((prev) => {
      const n = new Map(prev ?? []);
      if (n.has(m.id)) n.delete(m.id);
      else n.set(m.id, m);
      return n.size ? n : null;
    });
  const chosen = selected ? [...selected.values()].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "")) : [];
  const removeMessages = async (ms: Message[], everyone: boolean) => {
    setDeleting(null);
    setSelected(null);
    try {
      if (everyone) await thread.remove(ms.map((m) => m.id));
      else await hide(ms.map((m) => m.id));
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  // The pinned bar: the newest pin first; a tap jumps to it, and the next tap to the one before.
  const pinnedLoaded = pins.map((pid) => byId.get(pid)).filter((x): x is Message => !!x && !x.deleted_at);
  const shownPin = pinnedLoaded.length ? pinnedLoaded[pinAt % pinnedLoaded.length] : null;
  const jumpTo = (mid: string) => {
    const at = rows.findIndex((r) => r.kind === "msg" && (r.m.id === mid || r.album?.some((x) => x.id === mid)));
    if (at < 0) return toast.show("Scroll up to find it");
    list.current?.scrollToIndex({ index: at, viewPosition: 0.5, animated: true });
  };

  // Stable handlers for the bubbles: they read the latest state through a ref, so typing in the
  // box (or any other change on this screen) doesn't redraw every message.
  const latest = useRef({ onFace, pick, openOnce, setReplyTo, thread, toast });
  latest.current = { onFace, pick, openOnce, setReplyTo, thread, toast };
  const stable = useMemo(
    () => ({
      onFace: (m: Message, type: string) => latest.current.onFace(m, type),
      pick: (m: Message) => latest.current.pick(m),
      openOnce: (m: Message) => latest.current.openOnce(m),
      reply: (m: Message) => {
        latest.current.setReplyTo(m);
        input.current?.focus();
      },
      retry: (m: Message) => {
        const { thread: t, toast: tt } = latest.current;
        if (t.retry(m.id)) return;
        t.setMessages((prev) => prev.filter((x) => x.id !== m.id));
        t.send({ content: m.content, reply_to: m.reply_to }).catch((e) => tt.show((e as Error).message, "error"));
      },
    }),
    []
  );

  const sub = typing.theyDo
    ? typing.theyDo === "recording"
      ? "recording audio…"
      : typing.theyDo === "choosing"
        ? "choosing a photo…"
        : "typing…"
    : isOnline(status)
      ? "Online"
      : status?.last_seen
        ? lastSeen(status.last_seen)
        : "";

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior="padding">
      {selected ? (
        <View style={[styles.head, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
          <IconButton icon="X" label="Stop selecting" variant="plain" onPress={() => setSelected(null)} />
          <Text variant="name" style={{ flex: 1 }}>
            {selected.size} selected
          </Text>
          {chosen.every((m) => plainText(m).trim()) && (
            <IconButton
              icon="Copy"
              label="Copy"
              variant="plain"
              onPress={() => {
                Clipboard.setStringAsync(chosen.map(plainText).join("\n"));
                setSelected(null);
                toast.show("Copied");
              }}
            />
          )}
          <IconButton
            icon="Forward"
            label="Forward"
            variant="plain"
            onPress={() => setForwarding(chosen.filter((m) => !viewOnceKind(m) && !m.deleted_at))}
          />
          <IconButton icon="Trash2" label="Delete" variant="plain" onPress={() => setDeleting(chosen)} />
        </View>
      ) : (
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
      )}
      {shownPin && !selected && (
        <PressableScale
          scaleTo={0.99}
          accessibilityRole="button"
          accessibilityLabel="Go to the pinned message"
          onPress={() => {
            jumpTo(shownPin.id);
            setPinAt((n) => n + 1);
          }}
          style={[styles.pinBar, { borderColor: colors.border, backgroundColor: colors.background }]}
        >
          <View style={[styles.replyLine, { backgroundColor: colors.primary }]} />
          <Icon name="Pin" size={16} color={colors.mutedForeground} />
          <View style={{ flex: 1 }}>
            <Text variant="chip" tone="primary">
              {pinnedLoaded.length > 1 ? `Pinned message ${(pinAt % pinnedLoaded.length) + 1} of ${pinnedLoaded.length}` : "Pinned message"}
            </Text>
            <Text variant="second" tone="muted" numberOfLines={1}>
              {plainText(shownPin) || "Photo"}
            </Text>
          </View>
          <IconButton
            icon="X"
            label="Unpin"
            variant="plain"
            size={30}
            onPress={() => togglePin(shownPin.id).catch((e) => toast.show(friendlyError(e), "error"))}
          />
        </PressableScale>
      )}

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
            ref={list}
            inverted
            data={rows}
            initialNumToRender={12}
            maxToRenderPerBatch={8}
            windowSize={9}
            onScrollToIndexFailed={(e) => {
              list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: true });
              setTimeout(() => list.current?.scrollToIndex({ index: e.index, viewPosition: 0.5, animated: true }), 350);
            }}
            keyExtractor={(r) => {
              if (r.kind !== "msg") return r.key;
              const head = r.album?.[0] ?? r.m;
              return head._key ?? head.id;
            }}
            onEndReached={thread.loadOlder}
            onEndReachedThreshold={0.4}
            scrollEventThrottle={64}
            onScroll={(e) => {
              // Upside down: 0 is the newest message.
              const away = e.nativeEvent.contentOffset.y > 700;
              if (away !== awayFromNewest) {
                setAwayFromNewest(away);
                if (!away) setNewBelow(0);
              }
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingVertical: 10 }}
            // The list is upside down: its header is the bottom, where their next message lands.
            ListHeaderComponent={
              typing.theyDo === "typing" || typing.theyDo === "recording" ? (
                <TypingBubble recording={typing.theyDo === "recording"} />
              ) : undefined
            }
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
              item.kind === "call" ? (
                <CallNote c={item.call} me={me} onCallBack={() => call(!item.call.video)} />
              ) : item.kind === "unread" ? (
                <View style={styles.unreadWrap}>
                  <View style={[styles.unreadLine, { backgroundColor: colors.border }]} />
                  <Text variant="second" style={{ fontSize: 12, fontFamily: fonts.sansSemiBold }} color={colors.primary}>
                    {item.label}
                  </Text>
                  <View style={[styles.unreadLine, { backgroundColor: colors.border }]} />
                </View>
              ) : item.kind === "note" ? (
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
                  reactions={reactions.get(item.m.id)}
                  onReact={stable.onFace}
                  starred={starred.has(item.m.id)}
                  pinned={pins.includes(item.m.id)}
                  selecting={!!selected}
                  selected={!!selected?.has(item.m.id)}
                  onSelect={stable.pick}
                  onLongPress={setHeld}
                  onOpenMedia={openMedia}
                  onOpenOnce={stable.openOnce}
                  onReply={stable.reply}
                  onRetry={stable.retry}
                />
              )
            }
          />
        )}
        {awayFromNewest && (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={styles.toNewest}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={newBelow ? `${newBelow} new messages. Go to the newest` : "Go to the newest message"}
              scaleTo={0.9}
              onPress={() => {
                list.current?.scrollToOffset({ offset: 0, animated: true });
                setNewBelow(0);
              }}
              style={[styles.toNewestBtn, { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.shadow }]}
            >
              <Icon name="ChevronDown" size={22} color={colors.foreground} />
              {newBelow > 0 && (
                <View style={[styles.toNewestCount, { backgroundColor: colors.primary }]}>
                  <Text style={{ fontSize: 11, fontFamily: fonts.sansBold }} color={colors.primaryForeground}>
                    {newBelow > 99 ? "99+" : newBelow}
                  </Text>
                </View>
              )}
            </PressableScale>
          </Animated.View>
        )}
      </View>

      {editing && (
        <Animated.View
          entering={FadeInDown.duration(200)}
          exiting={FadeOut.duration(120)}
          style={[styles.replyBar, { borderColor: colors.border, backgroundColor: colors.background }]}
        >
          <View style={[styles.replyLine, { backgroundColor: colors.primary }]} />
          <View style={{ flex: 1 }}>
            <Text variant="chip" tone="primary">
              Editing message
            </Text>
            <Text variant="second" tone="muted" numberOfLines={1}>
              {editing.content}
            </Text>
          </View>
          <IconButton
            icon="X"
            label="Stop editing"
            variant="plain"
            size={30}
            onPress={() => {
              setEditing(null);
              setText("");
            }}
          />
        </Animated.View>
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

      {(!!timer.data || (scheduled.data?.length ?? 0) > 0) && (
        <View style={[styles.timingRow, { borderColor: colors.border }]}>
          {!!timer.data && (
            <PressableScale hitSlop={6} onPress={() => setTimerOpen(true)} style={styles.timingPill} accessibilityRole="button">
              <Icon name="Timer" size={14} color={colors.mutedForeground} />
              <Text variant="second" tone="muted">
                Disappearing after {timerLabel(timer.data)}
              </Text>
            </PressableScale>
          )}
          {(scheduled.data?.length ?? 0) > 0 && (
            <PressableScale hitSlop={6} onPress={() => setScheduledOpen(true)} style={styles.timingPill} accessibilityRole="button">
              <Icon name="Clock" size={14} color={colors.primary} />
              <Text variant="second" tone="primary">
                {scheduled.data!.length} scheduled
              </Text>
            </PressableScale>
          )}
        </View>
      )}
      {voiceDraft && !rec.active && (
        <Animated.View
          entering={FadeInDown.duration(200)}
          exiting={FadeOut.duration(120)}
          style={[styles.replyBar, { borderColor: colors.border, backgroundColor: colors.background }]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="chip" tone="primary">
              Voice message draft{voiceDraft.once ? " · view once" : ""}
            </Text>
            <VoicePlayer uri={voiceDraft.uri} content={voiceLabel(voiceDraft.seconds)} fg={colors.foreground} />
          </View>
          <IconButton icon="Trash2" label="Delete voice draft" variant="plain" size={34} onPress={dropVoiceDraft} />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Send voice message"
            scaleTo={0.88}
            onPress={sendVoiceDraft}
            style={[styles.send, { backgroundColor: tint ?? colors.foreground }]}
          >
            <Icon name="Send" size={19} color={tint ? "#fff" : colors.background} />
          </PressableScale>
        </Animated.View>
      )}
      {rec.active && !rec.holding && <VoicePanel rec={rec} bottom={Math.max(insets.bottom, 8)} />}
      <View
        style={[
          styles.composer,
          { paddingBottom: panel ? 8 : Math.max(insets.bottom, 8), borderColor: colors.border },
          rec.active && !rec.holding && styles.hidden,
        ]}
      >
        {rec.holding ? (
          <VoiceHoldStrip rec={rec} />
        ) : (
          <>
            <View style={[styles.pill, { backgroundColor: colors.secondary }]}>
              <IconButton
                icon={panel ? "Keyboard" : "Smile"}
                label={panel ? "Show keyboard" : "Emoji, GIFs and stickers"}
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
                style={[styles.input, { color: colors.foreground }]}
              />
              <IconButton
                icon="Paperclip"
                label="Gallery, camera, location, contact, document and poll"
                variant="plain"
                onPress={() => {
                  Keyboard.dismiss();
                  setPanel(false);
                  setAttach(true);
                }}
              />
              {/* Like WhatsApp: the camera steps aside while you type, to give the words room. */}
              {!text.trim() && (
                <IconButton
                  icon="Camera"
                  label="Camera"
                  variant="plain"
                  onPress={() => {
                    Keyboard.dismiss();
                    setPanel(false);
                    setCamera(true);
                  }}
                />
              )}
            </View>
          </>
        )}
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
            onEmoji={(e) => setText((t) => t + e)}
          />
        </View>
      )}

      <HoldMenu
        m={held}
        mine={held?.sender_id === me}
        myFace={held ? myFace(held.id) : null}
        onFace={(t) => {
          if (held) onFace(held, t);
          closeHold();
        }}
        actions={held ? holdActions(held) : []}
        onClose={closeHold}
      />
      <Sheet open={!!deleting} onClose={() => setDeleting(null)} height="fit">
        {deleting && (
          <View style={{ paddingHorizontal: space.page, gap: 4, paddingBottom: 8 }}>
            <Text variant="sectionTitle" style={{ paddingVertical: 8 }}>
              {deleting.length > 1 ? `Delete ${deleting.length} messages?` : "Delete message?"}
            </Text>
            {deleting.every(
              (m) => m.sender_id === me && !m.deleted_at && !m._local && Date.now() - new Date(m.created_at ?? 0).getTime() < UNSEND_MS
            ) && <Action icon="Trash2" label="Delete for everyone" danger onPress={() => removeMessages(deleting, true)} />}
            <Action icon="Trash2" label="Delete for me" danger onPress={() => removeMessages(deleting, false)} />
            <Action icon="X" label="Cancel" onPress={() => setDeleting(null)} />
          </View>
        )}
      </Sheet>
      <Sheet open={!!info} onClose={() => setInfo(null)} height="fit">
        {info && (
          <View style={{ paddingHorizontal: space.page, gap: 14, paddingBottom: 16 }}>
            <Text variant="sectionTitle">Message info</Text>
            <InfoRow icon="Send" label="Sent" at={info.created_at} />
            <InfoRow icon="Check" label="Delivered" at={info.delivered_at ?? (info.read ? info.created_at : null)} />
            <InfoRow icon="Eye" label="Read" at={info.read_at ?? null} fallback={info.read ? "Read" : "Not read yet"} />
          </View>
        )}
      </Sheet>
      <Sheet open={starredOpen} onClose={() => setStarredOpen(false)} height={0.6}>
        <Text variant="name" style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          Starred messages
        </Text>
        <FlatList
          data={thread.messages.filter((m) => starred.has(m.id) && !m.deleted_at).reverse()}
          keyExtractor={(m) => m.id}
          ListEmptyComponent={
            <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 24, paddingHorizontal: 24 }}>
              Hold a message and tap Star to keep it here.
            </Text>
          }
          renderItem={({ item: m }) => (
            <PressableScale
              scaleTo={0.98}
              onPress={() => {
                setStarredOpen(false);
                setTimeout(() => jumpTo(m.id), 300);
              }}
              style={{ paddingHorizontal: 20, paddingVertical: 10, gap: 2 }}
            >
              <Text variant="chip" tone="primary">
                {m.sender_id === me ? "You" : shownName.split(" ")[0]}
              </Text>
              <Text variant="body" numberOfLines={2}>
                {plainText(m) || "Photo"}
              </Text>
            </PressableScale>
          )}
        />
      </Sheet>
      {forwarding && (
        <EmberShareSheet
          item={{ kind: "forward", messages: forwarding.map((m) => ({ content: m.content, image_url: m.image_url })) }}
          me={me}
          open
          onClose={() => {
            setForwarding(null);
            setSelected(null);
          }}
        />
      )}
      <Sheet open={locating} onClose={() => setLocating(false)} height="fit">
        <View style={{ paddingHorizontal: space.page, paddingBottom: 8, gap: 2 }}>
          <Text variant="sectionTitle">Location</Text>
          <Text variant="second" tone="muted">
            {shownName || "They"} will see where you are. Live location keeps updating as you move, even with your screen locked.
          </Text>
        </View>
        <View style={{ paddingHorizontal: space.page, paddingBottom: 12 }}>
          <Action icon="MapPin" label="Send your current location" onPress={sendLocation} />
          {sharingLive?.other === id ? (
            <Action icon="X" label="Stop sharing live location" danger onPress={() => (setLocating(false), stopLive())} />
          ) : (
            LIVE_DURATIONS.map((d) => (
              <Action key={d.minutes} icon="Radio" label={`Share live location for ${d.label}`} onPress={() => shareLive(d.minutes)} />
            ))
          )}
        </View>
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
          <Action
            icon="Star"
            label="Starred messages"
            onPress={() => {
              setChatMenu(false);
              setTimeout(() => setStarredOpen(true), 250);
            }}
          />
          <Action icon="Images" label="Photos, videos and links" onPress={() => openExtra("media")} />
          <Action icon="Palette" label={`Theme · ${themeLabel(chatTheme?.theme)}`} onPress={() => openExtra("theme")} />
          <Action icon="Image" label="Wallpaper" onPress={() => openExtra("wallpaper")} />
          <Action
            icon="Timer"
            label={`Disappearing messages · ${timerLabel(timer.data)}`}
            onPress={() => {
              setChatMenu(false);
              setTimerOpen(true);
            }}
          />
          <Action
            icon={mute.data ? "Bell" : "BellOff"}
            label={mute.data ? "Notifications muted" : "Mute notifications"}
            onPress={() => openExtra("mute")}
          />
          <Action
            icon="Lock"
            label={chatLocked ? "Chat lock · On" : "Lock this chat"}
            onPress={() => {
              setChatMenu(false);
              setTimeout(toggleChatLock, 250);
            }}
          />
          <Action
            icon="EyeOff"
            label={privacy.no_screenshots ? "Screenshots blocked · On" : "Block screenshots"}
            onPress={() => {
              setChatMenu(false);
              toggleScreenshots();
            }}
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
        onSend={(items, caption, hd) => sendAttach({ items, caption, hd, once: false })}
        onPreview={(item) => setEditing2(item)}
        onDocument={sendDocument}
        onCamera={() => setCamera(true)}
        onLocation={() => setTimeout(() => setLocating(true), 250)}
        onContact={sendContact}
        onPoll={() => setPolling(true)}
        to={shownName || "them"}
      />
      <ChatCamera
        open={camera}
        onClose={() => setCamera(false)}
        onTaken={(item) => {
          setCamera(false);
          setTimeout(() => setEditing2(item), 250);
        }}
      />
      <MediaEditor
        item={editing2}
        to={shownName || "them"}
        onClose={() => setEditing2(null)}
        onSend={(item, caption, hd) => {
          setEditing2(null);
          sendAttach({ items: [item], caption, hd, once: false });
        }}
      />
      <PollComposer
        open={polling}
        onClose={() => setPolling(false)}
        onSend={(poll) => {
          const reply = replyTo?.id ?? null;
          setReplyTo(null);
          thread
            .send({ content: `📊 Poll: ${poll.question}`, reply_to: reply, poll })
            .catch((e) => toast.show((e as Error).message, "error"));
        }}
      />
      <MediaViewer item={viewing} onClose={() => setViewing(null)} />
      <TimerSheet
        open={timerOpen}
        value={timer.data ?? null}
        name={who?.person?.full_name?.split(" ")[0] ?? "them"}
        onPick={pickTimer}
        onClose={() => setTimerOpen(false)}
      />
      <ScheduleSheet open={scheduling} preview={text.trim()} onPick={schedule} onClose={() => setScheduling(false)} />
      <ScheduledSheet
        open={scheduledOpen}
        items={scheduled.data ?? []}
        onSendNow={async (s) => {
          setScheduledOpen(false);
          try {
            await sendScheduledNow(s.id);
          } catch (e) {
            toast.show(friendlyError(e), "error");
          }
          qc.invalidateQueries({ queryKey: ["scheduled", me, id] });
        }}
        onDelete={async (s) => {
          try {
            await cancelScheduled(s.id);
            toast.show("Scheduled message deleted");
          } catch (e) {
            toast.show(friendlyError(e), "error");
          }
          qc.invalidateQueries({ queryKey: ["scheduled", me, id] });
        }}
        onClose={() => setScheduledOpen(false)}
      />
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
          <PressableScale
            scaleTo={0.98}
            onPress={() => {
              setSendMenu(false);
              setScheduling(true);
            }}
            style={styles.onceRow}
            accessibilityRole="button"
          >
            <View style={[styles.onceMark, { borderColor: colors.foreground }]}>
              <Icon name="Clock" size={14} color={colors.foreground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="body">Schedule message</Text>
              <Text variant="second" tone="muted">
                Pick when it goes. Only you see it until then.
              </Text>
            </View>
          </PressableScale>
        </View>
      </Sheet>
      {(onceText !== null || onceVoice !== null) && (
        <OnceLayer
          onClose={() => {
            setOnceText(null);
            setOnceVoice(null);
          }}
          style={styles.onceLayer}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Close"
            onPress={() => {
              setOnceText(null);
              setOnceVoice(null);
            }}
          />
          <View style={[styles.onceCard, { backgroundColor: colors.background }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={[styles.onceMark, { borderColor: colors.foreground }]}>
                <Text style={styles.onceNum}>1</Text>
              </View>
              <Text variant="second" tone="muted" style={{ flex: 1 }}>
                {onceVoice !== null ? "View once voice message. " : "View once. "}It's gone when you close this.
              </Text>
            </View>
            {onceText !== null && <Text variant="body">{onceText}</Text>}
            {onceVoice && (
              <View style={[styles.onceVoice, { backgroundColor: colors.chatSurface }]}>
                <VoicePlayer uri={onceVoice} content="🎤 Voice message" fg={colors.foreground} />
              </View>
            )}
          </View>
        </OnceLayer>
      )}
      {chatLocked && !unlocked && (
        <View style={[StyleSheet.absoluteFill, styles.lockCover, { backgroundColor: colors.background }]}>
          <Icon name="Lock" size={40} color={colors.mutedForeground} />
          <Text variant="body" tone="muted">
            This chat is locked
          </Text>
          <View style={{ width: 200, marginTop: 12 }}>
            <Button label="Unlock" full onPress={openLocked} />
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

/** A call in the chat: who called, voice or video, how long or why not, and a tap to call back. */
function CallNote({ c, me, onCallBack }: { c: CallLog; me: string; onCallBack: () => void }) {
  const { colors } = useTheme();
  const { text, missed } = describeCall(c, me);
  const time = new Date(c.started_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <View style={styles.dayWrap}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`${text} at ${time}. Tap to call back`}
        scaleTo={0.97}
        onPress={onCallBack}
        style={[styles.callNote, { backgroundColor: colors.secondary }]}
      >
        <Icon name={c.video ? "Video" : "Phone"} size={15} color={missed ? colors.destructive : colors.mutedForeground} />
        <Text
          variant="second"
          style={{ fontSize: 13, fontFamily: fonts.sansMedium, color: missed ? colors.destructive : colors.foreground }}
        >
          {text}
        </Text>
        <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
          {time}
        </Text>
      </PressableScale>
    </View>
  );
}

function InfoRow({ icon, label, at, fallback }: { icon: IconName; label: string; at: string | null | undefined; fallback?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Icon name={icon} size={19} color={colors.mutedForeground} />
      <Text variant="body" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="second" tone="muted">
        {at
          ? new Date(at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
          : (fallback ?? "Not yet")}
      </Text>
    </View>
  );
}

function Action({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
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
  lockCover: { zIndex: 60, elevation: 60, alignItems: "center", justifyContent: "center", gap: 8 },
  pinBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  hidden: { height: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden", borderTopWidth: 0 },
  onceRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  onceMark: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceNum: { fontSize: 12, fontFamily: "Figtree-Bold", lineHeight: 14 },
  onceToggle: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  onceVoice: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  onceLayer: { backgroundColor: "rgba(10,9,8,0.6)", justifyContent: "center", padding: 20 },
  onceCard: { borderRadius: 22, padding: 20, gap: 12 },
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
  unreadWrap: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 12, paddingHorizontal: 16 },
  unreadLine: { flex: 1, height: StyleSheet.hairlineWidth * 2 },
  toNewest: { position: "absolute", right: 14, bottom: 12 },
  toNewestBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  toNewestCount: {
    position: "absolute",
    top: -6,
    right: -4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  callNote: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 34, borderRadius: 17 },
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
  timingRow: { flexDirection: "row", gap: 14, paddingHorizontal: 16, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth },
  timingPill: { flexDirection: "row", alignItems: "center", gap: 5 },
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
  send: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", marginBottom: 0 },
  action: { flexDirection: "row", alignItems: "center", gap: 14, height: 46, paddingHorizontal: 6 },
});
