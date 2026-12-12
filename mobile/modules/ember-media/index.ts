import { requireOptionalNativeModule } from "expo-modules-core";

type EmberMediaNative = {
  trimVideo(uri: string, startMs: number, endMs: number): Promise<string>;
  compressVideo?(uri: string, shortSide: number, bitrate: number): Promise<string>;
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
