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
  if (!data || "actionIdentifier" in data) return Notifications.BackgroundNotificationTaskResult.NoData;
  const d = readData(data) as Partial<CallPush>;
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
