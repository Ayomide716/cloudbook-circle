import { requireOptionalNativeModule, type EventSubscription } from "expo-modules-core";

type EmberMediaNative = {
  trimVideo(uri: string, startMs: number, endMs: number): Promise<string>;
  compressVideo?(uri: string, shortSide: number, bitrate: number): Promise<string>;
  shareFile?(contentUri: string, mime: string, text: string | null): Promise<boolean>;
  commitAutofill?(): void;
  shareFileTo?(contentUri: string, mime: string, text: string | null, pkg: string): Promise<boolean>;
  brandVideo?(uri: string, name: string): Promise<string>;
  takeShared?(): Promise<SharedIn | null>;
  startTransfer?(title: string, text: string, pct: number): void;
  updateTransfer?(title: string, text: string, pct: number): void;
  stopTransfer?(): void;
  startLiveLocation?(text: string, until: number): void;
  stopLiveLocation?(): void;
  updateWidget?(unread: number, birthdays: string, memory: string): void;
  setShortcuts?(list: { id: string; label: string; path: string }[]): boolean;
  addListener?(event: string, fn: (e: unknown) => void): EventSubscription;
};

export type SharedFile = { uri: string; mime: string; name: string; size: number };
/** What another app shared into Ember. */
export type SharedIn = { items: SharedFile[]; text: string | null; subject: string | null };

const native = requireOptionalNativeModule<EmberMediaNative>("EmberMedia");

/** Whether this build can trim (the web preview can't; it keeps the whole video). */
export const canTrim = !!native;

/** Cuts a local video to [startMs, endMs] without re-encoding; resolves with the new file's address. */
export async function trimVideo(uri: string, startMs: number, endMs: number): Promise<string> {
  if (!native) return uri;
  return native.trimVideo(uri, startMs, endMs);
}

/**
 * Shrinks a local video before upload: 720p (short side) at about 2.5 Mbit/s, H.264 and AAC,
 * usually 5 to 10 times smaller than a phone's own recording. A video that's already that
 * small, a build without the encoder, or any problem: the original goes up instead.
 */
/** 720p at 2.5 Mbit/s by default; stories use a lighter 1.5 Mbit/s, as WhatsApp's status does. */
export async function compressVideo(uri: string, bitrate = 2_500_000): Promise<string> {
  if (!native?.compressVideo) return uri;
  try {
    return await native.compressVideo(uri, 720, bitrate);
  } catch {
    return uri;
  }
}

/** Android's share sheet with a file (a content:// address). False when this build can't. */
export async function shareNative(contentUri: string, mime: string, text?: string): Promise<boolean> {
  if (!native?.shareFile) return false;
  return native.shareFile(contentUri, mime, text ?? null);
}

/** After signing in: lets Samsung Pass or Google offer to save the login. Nothing on older APKs. */
export function commitAutofill() {
  try {
    native?.commitAutofill?.();
  } catch {
    // Nothing to save.
  }
}

/** Whether this build can send a file straight to one app (WhatsApp Status). */
export const canShareTo = !!native?.shareFileTo;

/** Sends a file straight to one app by its package name. False when this build can't, or it isn't installed. */
export async function shareNativeTo(contentUri: string, mime: string, pkg: string, text?: string): Promise<boolean> {
  if (!native?.shareFileTo) return false;
  return native.shareFileTo(contentUri, mime, text ?? null, pkg);
}

/** Whether this build can put Ember's mark on saved reels. */
export const canBrand = !!native?.brandVideo;

/**
 * A copy of a reel with "ember." and the poster's name in the corner, like TikTok's saved
 * videos, made on the phone with its own video encoder. Any problem: the plain video.
 */
export async function brandVideo(uri: string, name: string): Promise<string> {
  if (!native?.brandVideo) return uri;
  try {
    return await native.brandVideo(uri, name);
  } catch {
    return uri;
  }
}

/** Something shared into Ember that opened it, once. */
export async function takeShared(): Promise<SharedIn | null> {
  if (!native?.takeShared) return null;
  try {
    return await native.takeShared();
  } catch {
    return null;
  }
}

/** Something shared into Ember while it was open. */
export function onShared(fn: (s: SharedIn) => void) {
  return native?.addListener?.("onShare", (e) => fn(e as SharedIn)) ?? { remove() {} };
}

export const transfers = {
  start: (title: string, text: string, pct: number) => native?.startTransfer?.(title, text, pct),
  update: (title: string, text: string, pct: number) => native?.updateTransfer?.(title, text, pct),
  stop: () => native?.stopTransfer?.(),
};

export const liveLocation = {
  start: (text: string, until: number) => native?.startLiveLocation?.(text, until),
  stop: () => native?.stopLiveLocation?.(),
  /** "Stop sharing" pressed on the notification. */
  onStop: (fn: () => void) => native?.addListener?.("onLiveStop", () => fn()) ?? { remove() {} },
};

export const updateWidget = (unread: number, birthdays: string, memory: string) => {
  try {
    native?.updateWidget?.(unread, birthdays, memory);
  } catch {
    // Older build.
  }
};

export const setShortcuts = (list: { id: string; label: string; path: string }[]) => {
  try {
    native?.setShortcuts?.(list);
  } catch {
    // Older build.
  }
};
