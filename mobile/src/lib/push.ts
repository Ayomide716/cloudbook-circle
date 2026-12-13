/**
 * Push alerts in the app, through Firebase, the same way as the old Android app: the phone's
 * Firebase token is saved with the person's devices (push_subscriptions, under FCM_PREFIX), and
 * send-push and call-push deliver to it. Without a google-services.json in the build there is
 * no Firebase, and everything here quietly does nothing.
 */
import { nativeCalls } from "../../modules/ember-calls";
import { openReel } from "./nav";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { queryClient } from "@/lib/query";
import { forgetGoogleAccount } from "./google-auth";
import { supabase } from "@/lib/supabase";
import {
  CALL_CATEGORY,
  CALL_CHANNEL,
  CHANNEL,
  RING_FRESH_MS,
  callNotificationId,
  messageAction,
  readData,
  setUpMessageChannels,
  showMessage,
  type CallPush,
} from "./push-task";

export const FCM_PREFIX = "https://fcm.googleapis.com/v1/ember-device/";
const TOKEN_KEY = "ember_fcm_token";

/** Where the app is now, so an alert about the chat you're reading isn't shown on top of it. */
let currentPath = "";
export const setPushPath = (path: string) => {
  currentPath = path;
};
/** The screen you're on (its path, with any id in it). */
export const getPushPath = () => currentPath;

/** The web addresses send-push uses, as the app's own screens. */
export function routeFor(url: string | undefined | null): Href | null {
  if (!url || !url.startsWith("/")) return null;
  const [path, query = ""] = url.split("?");
  const q = new URLSearchParams(query);
  if (path === "/messages" && q.get("user")) return { pathname: "/chat/[id]", params: { id: q.get("user")! } };
  if (path === "/messages" && q.get("group")) return { pathname: "/group-chat/[id]", params: { id: q.get("group")! } };
  if (path === "/messages") return "/chats";
  const post = path.match(/^\/post\/([\w-]+)$/);
  const comments = q.get("comments");
  if (post) return { pathname: "/post/[id]", params: comments ? { id: post[1], comments } : { id: post[1] } };
  if (path === "/friends") return "/friends";
  if (path === "/reels")
    return q.get("reel")
      ? { pathname: "/(tabs)/reels", params: comments ? { reel: q.get("reel")!, comments } : { reel: q.get("reel")! } }
      : "/reels";
  if (path === "/memories") return "/memories";
  if (path === "/wrapped") return q.get("period") ? { pathname: "/wrapped", params: { period: q.get("period")! } } : "/wrapped";
  if (path === "/groups") return "/groups";
  if (path === "/events") return "/events";
  if (path === "/admin") {
    // An admin alert opens the right part of Admin: Ads (with that ad open) or the reports.
    const tab = q.get("tab");
    const ad = q.get("ad");
    if (tab && /^(ads|open)$/.test(tab)) return { pathname: "/admin", params: ad && /^[0-9a-f-]{36}$/i.test(ad) ? { tab, ad } : { tab } };
    return "/admin";
  }
  return "/notifications";
}

const pathFor = (url: string | undefined) => {
  const r = routeFor(url);
  if (!r) return "";
  if (typeof r === "string") return r;
  const params = (r.params ?? {}) as Record<string, string>;
  return params.id ? r.pathname.replace("[id]", String(params.id)) : r.pathname;
};

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const d = n.request.content.data as { url?: string; type?: string } | undefined;
    // A call rings in the app itself; an alert about the screen you're on is noise.
    const quiet = d?.type === "call" || (!!d?.url && pathFor(d.url) === currentPath);
    return { shouldShowBanner: !quiet, shouldShowList: !quiet, shouldPlaySound: !quiet, shouldSetBadge: false };
  },
});

async function setUpChannels() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Messages and activity",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 180],
    lightColor: "#C2410C",
  });
  await Notifications.setNotificationChannelAsync(CALL_CHANNEL, {
    name: "Calls",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 800, 600, 800, 600, 800],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: false,
  });
  await setUpMessageChannels();
  await Notifications.setNotificationCategoryAsync(CALL_CATEGORY, [
    { identifier: "answer", buttonTitle: "Answer", options: { opensAppToForeground: true } },
    { identifier: "decline", buttonTitle: "Decline", options: { opensAppToForeground: false, isDestructive: true } },
  ]);
}

/** After signing in: asks once (Android 13 and up), then saves this phone for alerts. */
export async function registerPush(): Promise<"on" | "denied" | "unsupported"> {
  try {
    await setUpChannels();
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return "denied";
    const token = await Notifications.getDevicePushTokenAsync(); // Throws without Firebase in the build.
    if (token.type !== "android" && token.type !== "ios") return "unsupported";
    await saveToken(String(token.data));
    return "on";
  } catch {
    return "unsupported";
  }
}

async function saveToken(token: string) {
  const old = await AsyncStorage.getItem(TOKEN_KEY);
  if (old && old !== token)
    await supabase.rpc("remove_push_subscription", { _endpoint: FCM_PREFIX + old }).then(
      () => {},
      () => {}
    );
  // "fcm2": this app shows messages itself (Reply, Mark as read) and has a channel per kind.
  const { error } = await supabase.rpc("save_push_subscription", { _endpoint: FCM_PREFIX + token, _p256dh: "fcm2", _auth: "" });
  if (!error) await AsyncStorage.setItem(TOKEN_KEY, token);
}

/** Before signing out: this phone stops getting that person's alerts. */
export async function unregisterPush() {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (!token) return;
  await supabase.rpc("remove_push_subscription", { _endpoint: FCM_PREFIX + token }).then(
    () => {},
    () => {}
  );
  await AsyncStorage.removeItem(TOKEN_KEY);
}

/** Signs out after taking this phone off the person's alerts (that needs them still signed in). */
export async function signOut() {
  await unregisterPush().catch(() => {});
  // Shown as offline straight away, while there's still a session to say so with.
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (id) await supabase.from("user_status").update({ is_online: false, last_seen: new Date().toISOString() }).eq("user_id", id);
  await supabase.auth.signOut();
  // The Google account used to sign in is let go too, so the next person is asked afresh.
  await forgetGoogleAccount().catch(() => {});
  // Nothing of this account stays on the phone for the next person.
  queryClient.clear();
  await AsyncStorage.removeItem("ember.cache.v1").catch(() => {});
}

type CallHandler = (c: CallPush, action: "answer" | "decline" | "open") => void;
let callHandler: CallHandler | null = null;
let pendingCall: { c: CallPush; action: "answer" | "decline" | "open" } | null = null;
/** The call screen's side: a call answered (or tapped) from its notification. */
export function onCallFromPush(fn: CallHandler) {
  callHandler = fn;
  if (pendingCall) {
    fn(pendingCall.c, pendingCall.action);
    pendingCall = null;
  }
  return () => {
    if (callHandler === fn) callHandler = null;
  };
}

/** A call answered, declined or tapped on Android's own call notification. */
function handleNativeCall(action: string, payload: string) {
  if (action !== "answer" && action !== "decline" && action !== "open") return;
  let c: CallPush;
  try {
    c = JSON.parse(payload) as CallPush;
  } catch {
    return;
  }
  if (!c?.callerId) return;
  nativeCalls.cancelIncoming(c.callerId);
  if (Date.now() - Number(c.sentAt || 0) > RING_FRESH_MS) return;
  if (callHandler) callHandler(c, action);
  else pendingCall = { c, action };
}

function handleResponse(r: Notifications.NotificationResponse) {
  const data = (r.notification.request.content.data ?? {}) as Record<string, string>;
  if (r.actionIdentifier === "reply" || r.actionIdentifier === "read") {
    messageAction(r.actionIdentifier, data, r.userText, r.notification.request.identifier).catch(() => {});
    return;
  }
  const trigger = r.notification.request.trigger as { remoteMessage?: unknown } | null;
  const d = data.type || data.url ? data : readData(trigger?.remoteMessage);
  if (d.type === "call" && d.callerId) {
    Notifications.dismissNotificationAsync(callNotificationId(d.callerId)).catch(() => {});
    if (Date.now() - Number(d.sentAt || 0) > RING_FRESH_MS) return;
    const action = r.actionIdentifier === "answer" ? "answer" : r.actionIdentifier === "decline" ? "decline" : "open";
    if (callHandler) callHandler(d as unknown as CallPush, action);
    else pendingCall = { c: d as unknown as CallPush, action };
    return;
  }
  const route = routeFor(d.url);
  const reelParams =
    typeof route === "object" && route?.pathname === "/(tabs)/reels" ? (route.params as { reel?: string; comments?: string }) : null;
  if (reelParams) setTimeout(() => openReel(reelParams.reel || null, reelParams.comments), 0);
  else if (route) setTimeout(() => router.push(route), 0);
}

/** Signed in: register this phone, keep the token fresh, open what a tapped alert is about. */
export function usePush(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    registerPush();
    const tokenSub = Notifications.addPushTokenListener((t) => {
      saveToken(String(t.data)).catch(() => {});
    });
    const tapSub = Notifications.addNotificationResponseReceivedListener(handleResponse);
    // A message sent as data while Ember is open: shown unless you're in that chat.
    const gotSub = Notifications.addNotificationReceivedListener((n) => {
      const trigger = n.request.trigger as { remoteMessage?: unknown } | null;
      if (n.request.content.title || !trigger?.remoteMessage) return;
      const d = readData(trigger.remoteMessage);
      if (d.type !== "message" || pathFor(d.url) === currentPath) return;
      showMessage(d).catch(() => {});
    });
    const callSub = nativeCalls.onAction((a) => handleNativeCall(a.action, a.payload));
    const waiting = nativeCalls.takePendingAction();
    if (waiting) handleNativeCall(waiting.action, waiting.payload);
    // The tap that opened a closed app.
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      handleResponse(last);
      Notifications.clearLastNotificationResponse();
    }
    return () => {
      tokenSub.remove();
      tapSub.remove();
      gotSub.remove();
      callSub.remove();
    };
  }, [signedIn]);
}
