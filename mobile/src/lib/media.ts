/**
 * Photos are shrunk on the phone before upload (longest side 1600 px, WebP), so a 6 MB camera
 * photo goes up as a couple of hundred KB, with a feed-size copy (720 px) beside it that the feed
 * and chats show (see @shared/photo-sizes). Every file goes to Cloudflare R2 through the same
 * media-upload function the web app uses.
 */
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { SMALL_PHOTO, withSmall } from "@shared/photo-sizes";
import * as FS from "expo-file-system/legacy";
import { supabase } from "./supabase";

export type MediaFolder =
  | "post-images"
  | "post-videos"
  | "avatars"
  | "chat-images"
  | "chat-files"
  | "voice-messages"
  | "marketplace"
  | "page-images"
  | "watch-videos";

type Ticket = { uploadUrl: string; headers: Record<string, string>; publicUrl: string };

export type PreparedPhoto = {
  uri: string;
  width: number;
  height: number;
  preview: string | null;
  /** The feed-size copy, when the photo is bigger than that. */
  small: string | null;
};

/** A smaller WebP copy for upload, a feed-size copy, and a tiny blurred preview saved with the post. */
export async function preparePhoto(uri: string, width: number, height: number, max = 1600, quality = 0.8): Promise<PreparedPhoto> {
  const scale = Math.min(1, max / Math.max(width, height));
  const ctx = ImageManipulator.manipulate(uri);
  if (scale < 1) ctx.resize({ width: Math.round(width * scale) });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: quality });
  let small: string | null = null;
  if (Math.max(out.width, out.height) > SMALL_PHOTO * 1.25) {
    try {
      const k = SMALL_PHOTO / Math.max(out.width, out.height);
      const copy = await (
        await ImageManipulator.manipulate(out.uri)
          .resize({ width: Math.round(out.width * k) })
          .renderAsync()
      ).saveAsync({ format: SaveFormat.WEBP, compress: 0.75 });
      small = copy.uri;
    } catch {
      // The full photo is enough.
    }
  }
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
  return { uri: out.uri, width: out.width, height: out.height, preview, small };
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
  // A file on the phone is sent straight from storage, never read into memory first: reading a
  // big video whole ran Ember out of memory and closed it.
  const local = uri.startsWith("file://");
  let blob: Blob | null = null;
  let size = 0;
  if (local) {
    const info = await FS.getInfoAsync(uri);
    size = info.exists ? info.size : 0;
  } else {
    blob = await (await fetch(uri)).blob();
    size = blob.size;
  }
  if (!size) throw new Error("Ember couldn't read that file from your phone.");
  if (contentType.startsWith("video/") && size > 100 * 1024 * 1024)
    throw new Error("That video is over 100 MB, too big to post. Try a shorter one.");
  const ext =
    extension ||
    contentType
      .split("/")[1]
      ?.replace(/[^a-z0-9]/g, "")
      .slice(0, 5) ||
    "bin";
  return withRetry(async () => {
    const { data, error } = await supabase.functions.invoke<Ticket>("media-upload", {
      body: { folder, contentType, size, ext },
    });
    if (error || !data?.uploadUrl) {
      // The server's own reason when it refuses the file (too big, a kind it doesn't take), which a retry won't change.
      const res = (error as { context?: Response } | null)?.context;
      if (res && (res.status === 413 || res.status === 415)) {
        const body = await res.json().catch(() => null);
        const err = new Error(body?.error ? `${body.error}.` : "That file can't be sent.") as Error & { final?: boolean };
        err.final = true;
        throw err;
      }
      throw new Error("Couldn't start the upload. Please try again.");
    }
    if (local) {
      const task = FS.createUploadTask(
        data.uploadUrl,
        uri,
        { httpMethod: "PUT", uploadType: FS.FileSystemUploadType.BINARY_CONTENT, headers: data.headers },
        (p) => p.totalBytesExpectedToSend > 0 && onProgress?.(p.totalBytesSent / p.totalBytesExpectedToSend)
      );
      let res: Awaited<ReturnType<typeof task.uploadAsync>>;
      try {
        res = await task.uploadAsync();
      } catch {
        throw new Error("Couldn't connect. Check your connection and try again.");
      }
      if (!res) throw new Error("The upload stopped. Please try again.");
      if (res.status < 200 || res.status >= 300) {
        const err = new Error(`Upload failed (${res.status}).`) as Error & { final?: boolean };
        err.final = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
        throw err;
      }
      return data.publicUrl;
    }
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

/**
 * Uploads a prepared photo and its feed-size copy, and resolves with the photo's address (the
 * copy's address saved after #). If the copy fails, the photo goes up on its own.
 */
export async function uploadPhoto(
  folder: MediaFolder,
  photo: Pick<PreparedPhoto, "uri" | "small">,
  onProgress?: (p: number) => void
): Promise<string> {
  const share = photo.small ? 0.85 : 1;
  const url = await uploadMedia(folder, photo.uri, "image/webp", (p) => onProgress?.(p * share));
  if (!photo.small) return url;
  const small = await uploadMedia(folder, photo.small, "image/webp", (p) => onProgress?.(share + p * (1 - share))).catch(() => null);
  return withSmall(url, small);
}

/**
 * What you just posted, kept by its new address for this session: your own story or post plays
 * from the file already on your phone instead of downloading it straight back.
 */
const localCopies = new Map<string, string>();
export function rememberLocal(url: string, localUri: string) {
  localCopies.set(url.split("#")[0], localUri);
}
export function localOf(url: string | null | undefined): string | null {
  return url ? (localCopies.get(url.split("#")[0]) ?? null) : null;
}
