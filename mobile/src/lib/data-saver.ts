/**
 * "Photos on Wi-Fi only" for chats: while on mobile data, a photo someone sends you waits for a
 * tap before it downloads. One listener for the whole app, not one per bubble.
 */
import * as Network from "expo-network";
import { useSyncExternalStore } from "react";
import { usePrefs } from "./prefs";

let cellular = false;
const listeners = new Set<() => void>();
const set = (s: { type?: Network.NetworkStateType }) => {
  const next = s.type === Network.NetworkStateType.CELLULAR;
  if (next === cellular) return;
  cellular = next;
  listeners.forEach((l) => l());
};
Network.getNetworkStateAsync().then(set).catch(() => {});
Network.addNetworkStateListener(set);

/** On mobile data right now: things fetched ahead (like the next story's video) wait. */
export const onMobileData = () => cellular;

/** Photos you tapped to load on mobile data, so they stay loaded. */
const loaded = new Set<string>();
const loadListeners = new Set<() => void>();
let version = 0;
export function loadPhoto(uri: string) {
  loaded.add(uri);
  version++;
  loadListeners.forEach((l) => l());
}

/** Whether a photo from someone else should wait for a tap. */
export function useHoldPhoto(uri: string | null, mine: boolean) {
  const wifiOnly = usePrefs().chatPhotosWifiOnly;
  const onCellular = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cellular
  );
  useSyncExternalStore(
    (l) => {
      loadListeners.add(l);
      return () => loadListeners.delete(l);
    },
    () => version
  );
  // Local files (still sending) are already on the phone.
  return !!uri && !mine && wifiOnly && onCellular && !loaded.has(uri) && /^https?:/.test(uri);
}

/** Whether a video from someone else should wait for a tap (on mobile data, with the setting on). */
export function useHoldVideo(uri: string | null, mine: boolean) {
  const wifiOnly = usePrefs().chatVideosWifiOnly;
  const onCellular = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cellular
  );
  useSyncExternalStore(
    (l) => {
      loadListeners.add(l);
      return () => loadListeners.delete(l);
    },
    () => version
  );
  return !!uri && !mine && wifiOnly && onCellular && !loaded.has(uri) && /^https?:/.test(uri);
}
