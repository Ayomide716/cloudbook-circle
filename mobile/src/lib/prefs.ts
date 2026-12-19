/** Small settings kept on the phone, with a hook to read and change them. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

type Prefs = {
  /** Soft sounds on taps (likes, refresh, messages arriving). Off for new people. */
  tapSounds: boolean;
  /** The send swoosh and the posted chime. On for new people. */
  keySounds: boolean;
  /** Has posted a reel here before, so making one skips the intro and opens the videos. */
  postedReel: boolean;
  /** Download app updates on mobile data too. Off: updates wait for Wi-Fi. */
  updatesOnMobileData: boolean;
  /** Calls: send and receive lighter video (360p) to use less data. */
  callsLowData: boolean;
  /** Reels: when one ends, the next comes up instead of playing it again. Off at first, as on the web. */
  reelsAutoScroll: boolean;
  /** Chats: send photos and videos at full quality by default. */
  chatHd: boolean;
  /** Chats: let people see when you're typing. */
  typingIndicator: boolean;
  /** Chats: on mobile data, photos from others wait for a tap before they download. */
  chatPhotosWifiOnly: boolean;
  /** Chats and group chats: on mobile data, videos from others wait for a tap. On for new people. */
  chatVideosWifiOnly: boolean;
  /** Soft music under Ember Wrapped. */
  wrappedMusic: boolean;
  /** Announcements you closed on Home. */
  closedAnnouncements: string[];
  /** Chats: the wallpaper behind every chat that hasn't its own (a wallpaper id, see chat-wallpaper). */
  chatWallpaper: string;
  /** Chats: a wallpaper of its own for a chat, by the other person's id. */
  chatWallpapers: Record<string, string>;
  /** Chats: your own name for someone, shown only to you, by their id. */
  nicknames: Record<string, string>;
  /** Chats: chats pinned to the top of the list, in the order you pinned them. */
  pinnedChats: string[];
  /** Chats: chats you marked as unread, until you open them. */
  markedUnread: string[];
  /** Chats: chats you archived, out of the list until you open Archived. */
  archivedChats: string[];
  /** The last update whose "What's new" you've seen. */
  seenUpdate: number;
  /** Shake the phone to report a problem. */
  shakeToReport: boolean;
  /** A new app version you said "Later" to, and when, so the prompt waits a few days. */
  laterApk: { version: string; at: number } | null;
  /** A morning reminder on friends' birthdays. */
  birthdayReminders: boolean;
  /** A morning nudge when you have memories from that day. */
  memoryReminders: boolean;
  /** Memories you chose not to see again, by post id. */
  hiddenMemories: string[];
  /** Ask for your fingerprint (or face, or phone PIN) when Ember opens. */
  appLock: boolean;
  /** How long Ember can be away before it locks again, in seconds (0: straight away). */
  appLockAfter: number;
  /** Chats that ask for your fingerprint before they open, by the other person's id. */
  lockedChats: string[];
};

const DEFAULTS: Prefs = {
  tapSounds: false,
  keySounds: true,
  postedReel: false,
  updatesOnMobileData: false,
  callsLowData: false,
  reelsAutoScroll: false,
  chatHd: false,
  typingIndicator: true,
  chatPhotosWifiOnly: false,
  chatVideosWifiOnly: true,
  wrappedMusic: true,
  closedAnnouncements: [],
  chatWallpaper: "plain",
  chatWallpapers: {},
  nicknames: {},
  pinnedChats: [],
  markedUnread: [],
  archivedChats: [],
  seenUpdate: 0,
  shakeToReport: true,
  laterApk: null,
  birthdayReminders: true,
  memoryReminders: true,
  hiddenMemories: [],
  appLock: false,
  appLockAfter: 60,
  lockedChats: [],
};
const KEY = "ember.prefs";
let state: Prefs = DEFAULTS;
const listeners = new Set<() => void>();

/** Resolves once the saved settings have been read. */
export const prefsReady: Promise<void> = AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) state = { ...DEFAULTS, ...JSON.parse(raw) };
    listeners.forEach((l) => l());
  })
  .catch(() => {});

export function getPrefs() {
  return state;
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  state = { ...state, [key]: value };
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
}

export function usePrefs() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}
