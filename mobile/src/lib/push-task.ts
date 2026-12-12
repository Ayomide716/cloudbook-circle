/**
 * Runs when Firebase delivers a message while Ember is in the background or closed. Calls come
 * as data-only messages (call-push): they turn into a call notification on the calls channel,
 * with Answer and Decline, and a cancelled call takes it away. Loaded from index.ts, before the
 * app, so Android can wake it without the screens.
 */
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";
import { nativeCalls } from "../../modules/ember-calls";

export const PUSH_TASK = "ember-push";
export const CHANNEL = "ember_v2";
export const CALL_CHANNEL = "ember_calls";
export const CALL_CATEGORY = "ember_call";
export const MESSAGE_CATEGORY = "ember_message";

/**
 * Android's notification channels: one per kind, each with its own sound and on/off switch in
 * Settings > Apps > Ember > Notifications. ember_v2 stays for alerts sent the old way.
 */
export const CHANNELS = [
  { id: "ember_messages", name: "Messages", importance: Notifications.AndroidImportance.HIGH, vibrate: [0, 180] },
  { id: "ember_groups", name: "Group chats and groups", importance: Notifications.AndroidImportance.HIGH, vibrate: [0, 180] },
  { id: "ember_likes", name: "Likes and reactions", importance: Notifications.AndroidImportance.DEFAULT, vibrate: [0, 80] },
  { id: "ember_comments", name: "Comments, mentions and tags", importance: Notifications.AndroidImportance.HIGH, vibrate: [0, 120] },
  { id: "ember_friends", name: "Friend requests", importance: Notifications.AndroidImportance.DEFAULT, vibrate: [0, 120] },
  { id: "ember_reminders", name: "Birthdays and memories", importance: Notifications.AndroidImportance.DEFAULT, vibrate: [0, 80] },
  { id: "ember_other", name: "Other activity", importance: Notifications.AndroidImportance.DEFAULT, vibrate: [0, 80] },
] as const;

/** Sets up the message channels and the Reply / Mark as read buttons. Safe to call often. */
export async function setUpMessageChannels() {
  if (Platform.OS !== "android") return;
  await Promise.all(
    CHANNELS.map((c) =>
      Notifications.setNotificationChannelAsync(c.id, {
        name: c.name,
        importance: c.importance,
        vibrationPattern: [...c.vibrate],
        lightColor: "#C2410C",
      })
    )
  );
  await Notifications.setNotificationCategoryAsync(MESSAGE_CATEGORY, [
    {
      identifier: "reply",
      buttonTitle: "Reply",
      textInput: { submitButtonTitle: "Send", placeholder: "Message" },
      options: { opensAppToForeground: false },
    },
    { identifier: "read", buttonTitle: "Mark as read", options: { opensAppToForeground: false } },
  ]);
}

/** A direct message that came as data (the new app's way): shown here with Reply and Mark as read. */
export async function showMessage(d: Record<string, string>) {
  const sender = new URLSearchParams((d.url ?? "").split("?")[1] ?? "").get("user");
  if (!sender) return;
  await setUpMessageChannels().catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: d.tag || `dm-${sender}`,
    content: {
      title: d.title || "Ember",
      body: d.body || "Sent a message",
      data: { url: d.url, type: "message", sender },
      categoryIdentifier: MESSAGE_CATEGORY,
      priority: Notifications.AndroidNotificationPriority.HIGH,
    },
    trigger: { channelId: "ember_messages" },
  });
}

/** Reply or Mark as read, pressed on a message notification (with Ember open or closed). */
export async function messageAction(action: string, data: Record<string, unknown>, text: string | undefined, notificationId: string) {
  const sender = typeof data.sender === "string" ? data.sender : null;
  if (!sender || (action !== "reply" && action !== "read")) return false;
  const { supabase } = await import("./supabase");
  const me = (await supabase.auth.getSession()).data.session?.user.id;
  if (!me) return true;
  const words = text?.trim();
  if (action === "reply" && words) {
    await supabase.from("messages").insert({ sender_id: me, receiver_id: sender, content: words.slice(0, 4000) });
  }
  // Replying also means you've read it, as on WhatsApp.
  await supabase
    .from("messages")
    .update({ read: true, read_at: new Date().toISOString() })
    .eq("sender_id", sender)
    .eq("receiver_id", me)
    .eq("read", false);
  await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
  return true;
}
/** Firebase drops a ring after 40 s; ignore one that turns up later than this. */
export const RING_FRESH_MS = 45_000;

export type CallPush = {
  type: "call" | "call-cancel";
  callerId: string;
  callerName: string;
  callerAvatar: string;
  isVoiceOnly: string;
  sentAt: string;
};

export const callNotificationId = (callerId: string) => `call-${callerId}`;

/** The data of a Firebase message, wherever expo-notifications put it. */
export function readData(payload: unknown): Record<string, string> {
  const p = (payload ?? {}) as { data?: Record<string, unknown> };
  const d = (p.data ?? {}) as Record<string, unknown>;
  if (typeof d.dataString === "string") {
    try {
      return JSON.parse(d.dataString) as Record<string, string>;
    } catch {
      return {};
    }
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(d)) if (typeof v === "string") out[k] = v;
  return out;
}

export async function showCall(c: CallPush) {
  if (Date.now() - Number(c.sentAt || 0) > RING_FRESH_MS) return;
  // Android's own call notification: rings over the lock screen with Answer and Decline.
  if (nativeCalls.showIncoming(c.callerId, c.callerName || "Someone", c.isVoiceOnly !== "1", c)) return;
  await Notifications.scheduleNotificationAsync({
    identifier: callNotificationId(c.callerId),
    content: {
      title: c.callerName || "Someone",
      body: c.isVoiceOnly === "1" ? "Incoming voice call" : "Incoming video call",
      data: { ...c, url: "/call" },
      categoryIdentifier: CALL_CATEGORY,
      sticky: true,
      autoDismiss: true,
      priority: Notifications.AndroidNotificationPriority.MAX,
    },
    trigger: Platform.OS === "android" ? { channelId: CALL_CHANNEL } : null,
  });
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(PUSH_TASK, async ({ data }) => {
  if (!data) return Notifications.BackgroundNotificationTaskResult.NoData;
  if ("actionIdentifier" in data) {
    // Reply or Mark as read on a message notification, with Ember closed.
    const r = data as unknown as Notifications.NotificationResponse;
    await messageAction(r.actionIdentifier, (r.notification.request.content.data ?? {}) as Record<string, unknown>, r.userText, r.notification.request.identifier).catch(() => {});
    return Notifications.BackgroundNotificationTaskResult.NewData;
  }
  const raw = readData(data);
  if (raw.type === "message" && AppState.currentState !== "active") {
    await showMessage(raw).catch(() => {});
    return Notifications.BackgroundNotificationTaskResult.NewData;
  }
  const d = raw as Partial<CallPush>;
  // With Ember open, the call rings in the app itself.
  if (d.type === "call" && d.callerId && AppState.currentState !== "active") {
    await showCall(d as CallPush).catch(() => {});
    // The caller's screen changes from Calling to Ringing.
    try {
      const [{ ring }, { supabase }] = await Promise.all([import("./calls/signal"), import("./supabase")]);
      const me = (await supabase.auth.getSession()).data.session?.user.id;
      if (me) await ring(d.callerId, "call-ringing", { from: me });
    } catch {
      // The caller keeps seeing Calling…, which is still true enough.
    }
  }
  if (d.type === "call-cancel" && d.callerId) {
    nativeCalls.cancelIncoming(d.callerId);
    await Notifications.dismissNotificationAsync(callNotificationId(d.callerId)).catch(() => {});
  }
  return Notifications.BackgroundNotificationTaskResult.NewData;
});

Notifications.registerTaskAsync(PUSH_TASK).catch(() => {});
