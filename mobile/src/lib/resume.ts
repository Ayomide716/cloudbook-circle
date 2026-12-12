/**
 * Back where you were after another app: opening a file sends you to the phone's PDF or Office
 * app, and while it's open Android can close Ember to free memory. Ember then started again on
 * Home. Now the screen you left from is noted first, and if Ember had to start again you go
 * straight back to it (within half an hour, and only when you left for that other app).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { getPushPath } from "./push";

const KEY = "ember:resume-after-other-app";
const FRESH_MS = 30 * 60_000;

/** Call just before opening another app. */
export async function noteLeavingForOtherApp() {
  const path = getPushPath();
  if (!path || path === "/") return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })).catch(() => {});
}

/** Call when you're back with Ember still open: nothing to restore. */
export function backFromOtherApp() {
  AsyncStorage.removeItem(KEY).catch(() => {});
}

/** At start, signed in: back to the screen you left from, if Ember was closed while you were away. */
export async function resumeAfterOtherApp() {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  if (!raw) return;
  await AsyncStorage.removeItem(KEY).catch(() => {});
  try {
    const { path, at } = JSON.parse(raw) as { path: string; at: number };
    if (typeof path !== "string" || !path.startsWith("/") || Date.now() - at > FRESH_MS) return;
    setTimeout(() => router.push(path as never), 400);
  } catch {
    // Nothing to go back to.
  }
}
