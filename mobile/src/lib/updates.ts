/**
 * Over-the-air updates, on Wi-Fi only unless the person allows mobile data in Settings.
 *
 * expo-updates' own automatic check is off (app.config.js sets checkAutomatically to NEVER), so
 * nothing downloads on mobile data by surprise. Instead this looks when the app opens and when it
 * comes back to the front (at most once an hour). A downloaded update starts the next time the app
 * is opened, so nothing changes under someone's thumb.
 */
import * as Network from "expo-network";
import * as Updates from "expo-updates";
import { AppState } from "react-native";
import { getPrefs, prefsReady } from "./prefs";

const HOUR = 60 * 60 * 1000;
let lastCheck = 0;
let running = false;

async function allowed() {
  const net = await Network.getNetworkStateAsync().catch(() => null);
  if (!net?.isConnected) return false;
  if (net.type === Network.NetworkStateType.WIFI || net.type === Network.NetworkStateType.ETHERNET) return true;
  return getPrefs().updatesOnMobileData;
}

export async function checkForUpdate(force = false) {
  if (!Updates.isEnabled || __DEV__ || running) return;
  if (!force && Date.now() - lastCheck < HOUR) return;
  running = true;
  try {
    await prefsReady;
    if (!(await allowed())) return;
    lastCheck = Date.now();
    const found = await Updates.checkForUpdateAsync();
    if (found.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Offline or Expo unreachable: try again next time.
  } finally {
    running = false;
  }
}

/** Call once at start: checks now and whenever the app comes back to the front. */
export function watchForUpdates() {
  setTimeout(() => checkForUpdate(true), 3000);
  const sub = AppState.addEventListener("change", (s) => {
    if (s === "active") checkForUpdate();
  });
  return () => sub.remove();
}

export type CheckResult = "ready" | "latest" | "offline" | "failed";

/** A check you asked for (in About Ember): on any connection, since you tapped it. */
export async function checkNow(): Promise<CheckResult> {
  if (!Updates.isEnabled || __DEV__) return "latest";
  const net = await Network.getNetworkStateAsync().catch(() => null);
  if (!net?.isConnected) return "offline";
  try {
    const found = await Updates.checkForUpdateAsync();
    if (!found.isAvailable) return "latest";
    await Updates.fetchUpdateAsync();
    return "ready";
  } catch {
    return "failed";
  }
}

/** Restarts Ember on the update that was just downloaded. */
export const restartOnUpdate = () => Updates.reloadAsync();
