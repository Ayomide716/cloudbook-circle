/**
 * Posting in the background, the way TikTok does it (and the web's video jobs): the video starts
 * shrinking and uploading as soon as it's picked, Post closes the composer at once, and a small
 * cover in the corner shows the progress until it's saved. Only closing Ember stops it.
 */
import type { VideoPlayer } from "expo-video";
import { useSyncExternalStore } from "react";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { compressVideo, trimVideo } from "../../modules/ember-media";
import { transferEnd, transferProgress, transferStart } from "./transfers";
import * as Sentry from "@sentry/react-native";
import { friendlyError } from "./errors";
import { uploadMedia, type MediaFolder } from "./media";

export type UploadState = "preparing" | "uploading" | "saving" | "done" | "failed";

export type Upload = {
  id: string;
  /** The cover shown in the corner (a local picture), if there is one. */
  cover: string | null;
  state: UploadState;
  /** 0 to 1 across the whole job. */
  progress: number;
  /** Set once Post was tapped; until then the job is quiet. */
  posting: boolean;
  /** Where a tap on the finished one goes. */
  open?: string;
  /** Why it failed, in words, when it did. */
  error?: string;
};

type Save = (videoUrl: string, coverUrl: string | null) => Promise<string | void>;

type Job = Upload & {
  uri: string;
  mime: string;
  folder: MediaFolder;
  /** Make the cover into a smaller picture and upload it with the video. */
  uploadCover: boolean;
  /** Keep only this part, in seconds. */
  trim?: { start: number; end: number };
  /** Bits a second for the shrunk video (stories use less). */
  bitrate?: number;
  file?: Promise<{ url: string; coverUrl: string | null }>;
  save?: Save;
};

const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
let all: Upload[] = [];
let snapshot: Upload[] = [];
const emit = () => {
  all = [...jobs.values()].map(({ id, cover, state, progress, posting, open, error }) => ({ id, cover, state, progress, posting, open, error }));
  snapshot = all.filter((j) => j.posting);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const set = (id: string, patch: Partial<Job>) => {
  const j = jobs.get(id);
  if (!j) return;
  Object.assign(j, patch);
  // Kept going in the background while it uploads (see transfers.ts).
  if (j.state === "preparing" || j.state === "uploading" || j.state === "saving") {
    if (patch.state === "preparing") transferStart(`post-${id}`, "up");
    else transferProgress(`post-${id}`, j.progress);
  } else transferEnd(`post-${id}`);
  emit();
};

/** Sends a failed upload to Sentry with the step it stopped at, so it can be found and fixed. */
function report(j: Job, step: string, e: unknown) {
  Sentry.captureException(e, {
    tags: { upload_step: step, upload_folder: j.folder },
    extra: { scheme: j.uri.split(":")[0], path: j.uri.replace(/^[a-z]+:\/\/[^/]*/, "").split("/").slice(0, 4).join("/"), mime: j.mime, trim: j.trim ?? null },
  });
}

async function work(j: Job) {
  set(j.id, { state: "preparing", progress: 0.03, error: undefined });
  let step = "trim";
  try {
    const cut = j.trim ? await trimVideo(j.uri, j.trim.start * 1000, j.trim.end * 1000) : j.uri;
    step = "compress";
    const small = await compressVideo(cut, j.bitrate);
    step = "upload";
    return await send(j, small);
  } catch (e) {
    report(j, step, e);
    set(j.id, { error: friendlyError(e) });
    throw e;
  }
}

async function send(j: Job, small: string) {
  set(j.id, { state: "uploading", progress: 0.12 });
  let coverUrl: string | null = null;
  if (j.uploadCover && j.cover) {
    try {
      const img = await ImageManipulator.manipulate(j.cover).resize({ width: 720 }).renderAsync();
      const out = await img.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 });
      coverUrl = await uploadMedia("post-images", out.uri, "image/webp");
    } catch {
      // It still posts; it shows its first frame until it plays.
    }
  }
  const url = await uploadMedia(j.folder, small, small !== j.uri ? "video/mp4" : j.mime, (p) => set(j.id, { progress: 0.12 + p * 0.83 }));
  return { url, coverUrl };
}

function begin(j: Job) {
  const file = work(j);
  // A failure before Post is shown when Post is tapped (and tried again then).
  file.catch(() => {
    if (jobs.get(j.id)?.file === file) set(j.id, { state: "failed" });
  });
  j.file = file;
}

async function finish(id: string) {
  const j = jobs.get(id);
  if (!j?.save || !j.file) return;
  try {
    const { url, coverUrl } = await j.file;
    set(id, { state: "saving", progress: 0.97 });
    const open = await j.save(url, coverUrl);
    set(id, { state: "done", progress: 1, open: open || undefined });
    setTimeout(() => {
      jobs.delete(id);
      emit();
    }, 2600);
  } catch (e) {
    if (j.state !== "failed" && !j.error) {
      report(j, "save", e);
      set(id, { error: friendlyError(e) });
    }
    set(id, { state: "failed" });
  }
}

/** Starts shrinking and uploading a picked video straight away. Returns the job's id. */
export function startUpload(opts: {
  uri: string;
  mime: string;
  folder: MediaFolder;
  cover?: string | null;
  uploadCover?: boolean;
  trim?: { start: number; end: number };
  bitrate?: number;
}) {
  const id = `u${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const j: Job = {
    id,
    uri: opts.uri,
    mime: opts.mime,
    folder: opts.folder,
    cover: opts.cover ?? null,
    uploadCover: !!opts.uploadCover,
    trim: opts.trim,
    bitrate: opts.bitrate,
    state: "preparing",
    progress: 0,
    posting: false,
  };
  jobs.set(id, j);
  begin(j);
  return id;
}

/** The corner's picture, when it's only known at Post (a still from the composer's player). */
export function setUploadCover(id: string, cover: string | null) {
  const j = jobs.get(id);
  if (j && cover) j.cover = cover;
}

/**
 * Post was tapped: show the progress in the corner and save the post once the video is up.
 * `save` gets the video's address (and the cover's) and may return a screen to open on tap.
 */
export function postUpload(id: string, save: Save) {
  const j = jobs.get(id);
  if (!j) return;
  j.save = save;
  j.posting = true;
  if (j.state === "failed") begin(j);
  emit();
  void finish(id);
}

/** Starts a failed one again from the top. */
export function retryUpload(id: string) {
  const j = jobs.get(id);
  if (!j) return;
  begin(j);
  emit();
  void finish(id);
}

/** Drops a job nobody posted (the composer was closed), or a failed one. */
export function cancelUpload(id: string) {
  const j = jobs.get(id);
  if (!j || (j.posting && j.state !== "failed")) return;
  jobs.delete(id);
  emit();
}

/** Posts that aren't up yet, for the corner. */
export function useUploads(): Upload[] {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** One job, posted or not (a composer shows its progress while you write). */
export function useUpload(id: string | null): Upload | null {
  const list = useSyncExternalStore(subscribe, () => all);
  return id ? (list.find((u) => u.id === id) ?? null) : null;
}

/** A still from the player (at `at` seconds) saved as a small picture, for the corner. */
export async function coverOf(player: VideoPlayer, at = 0.5, waitMs = 2500): Promise<string | null> {
  try {
    // Some phones never answer for some videos; posting mustn't wait on a picture for the corner.
    // (A video on the internet needs longer: its first moments have to download first.)
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("cover timed out")), waitMs));
    const [still] = await Promise.race([player.generateThumbnailsAsync([at], { maxWidth: 480 }), timeout]);
    if (!still) return null;
    const img = await ImageManipulator.manipulate(still).renderAsync();
    return (await img.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 })).uri;
  } catch {
    return null;
  }
}
