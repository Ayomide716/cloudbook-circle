import { requireOptionalNativeModule } from "expo-modules-core";

type EmberMediaNative = { trimVideo(uri: string, startMs: number, endMs: number): Promise<string> };

const native = requireOptionalNativeModule<EmberMediaNative>("EmberMedia");

/** Whether this build can trim (the web preview can't; it keeps the whole video). */
export const canTrim = !!native;

/** Cuts a local video to [startMs, endMs] without re-encoding; resolves with the new file's address. */
export async function trimVideo(uri: string, startMs: number, endMs: number): Promise<string> {
  if (!native) return uri;
  return native.trimVideo(uri, startMs, endMs);
}
