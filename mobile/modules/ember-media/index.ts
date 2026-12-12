import { requireOptionalNativeModule } from "expo-modules-core";

type EmberMediaNative = {
  trimVideo(uri: string, startMs: number, endMs: number): Promise<string>;
  compressVideo?(uri: string, shortSide: number, bitrate: number): Promise<string>;
  shareFile?(contentUri: string, mime: string, text: string | null): Promise<boolean>;
  brandVideo?(uri: string, name: string): Promise<string>;
};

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
