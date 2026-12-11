/**
 * Photos are shrunk on the phone before upload (longest side 1920 px, WebP), as on the web, so
 * a 6 MB camera photo goes up as a few hundred KB. Every file goes to Cloudflare R2 through the
 * same media-upload function the web app uses.
 */
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { supabase } from "./supabase";

export type MediaFolder =
  | "post-images"
  | "post-videos"
  | "avatars"
  | "chat-images"
  | "voice-messages"
  | "marketplace"
  | "page-images"
  | "watch-videos";

type Ticket = { uploadUrl: string; headers: Record<string, string>; publicUrl: string };

export type PreparedPhoto = { uri: string; width: number; height: number; preview: string | null };

/** A smaller WebP copy for upload, and a tiny blurred preview saved with the post. */
export async function preparePhoto(uri: string, width: number, height: number, max = 1920): Promise<PreparedPhoto> {
  const scale = Math.min(1, max / Math.max(width, height));
  const ctx = ImageManipulator.manipulate(uri);
  if (scale < 1) ctx.resize({ width: Math.round(width * scale) });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: 0.82 });
  let preview: string | null = null;
  try {
    const tiny = await (
      await ImageManipulator.manipulate(uri).resize({ width: 16 }).renderAsync()
    ).saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
    const url = `data:image/jpeg;base64,${tiny.base64}`;
    preview = url.length < 2000 ? url : null;
  } catch {
    // A preview is a nicety.
  }
  return { uri: out.uri, width: out.width, height: out.height, preview };
}

/** Uploads a local file and resolves with its public address, reporting progress from 0 to 1. */
/** Up to 3 tries, a second then three seconds apart, so a dropped connection doesn't lose it. */
async function withRetry<T>(run: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await run();
    } catch (e) {
      last = e;
      if ((e as { final?: boolean }).final) break;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, i === 0 ? 1000 : 3000));
    }
  }
  throw last;
}

export async function uploadMedia(
  folder: MediaFolder,
  uri: string,
  contentType: string,
  onProgress?: (p: number) => void,
  extension?: string
): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const ext =
    extension ||
    contentType
      .split("/")[1]
      ?.replace(/[^a-z0-9]/g, "")
      .slice(0, 5) ||
    "bin";
  return withRetry(async () => {
    const { data, error } = await supabase.functions.invoke<Ticket>("media-upload", {
      body: { folder, contentType, size: blob.size, ext },
    });
    if (error || !data?.uploadUrl) throw new Error("Couldn't start the upload. Please try again.");
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", data.uploadUrl);
      Object.entries(data.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        // A refusal (too big, wrong type) won't change on a second try.
        const err = new Error(`Upload failed (${xhr.status}).`) as Error & { final?: boolean };
        err.final = xhr.status >= 400 && xhr.status < 500 && xhr.status !== 408 && xhr.status !== 429;
        reject(err);
      };
      xhr.onerror = () => reject(new Error("Couldn't connect. Check your connection and try again."));
      xhr.ontimeout = xhr.onerror;
      xhr.send(blob);
    });
    return data.publicUrl;
  });
}
