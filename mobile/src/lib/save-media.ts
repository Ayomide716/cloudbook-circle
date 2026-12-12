/**
 * Saves a photo or video to the phone's gallery, in an "Ember" album: downloaded to the app's
 * cache first, then handed to the gallery. Asks for permission to add to the gallery once.
 */
import * as FS from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";
import { brandVideo } from "../../modules/ember-media";
import { transferEnd, transferProgress, transferStart } from "./transfers";

export async function saveToPhone(url: string, video = false): Promise<"saved" | "denied"> {
  const perm = await MediaLibrary.requestPermissionsAsync(true, video ? ["video"] : ["photo"]);
  if (!perm.granted) return "denied";
  const clean = url.split("#")[0].split("?")[0];
  const ext = (clean.match(/\.(jpe?g|png|webp|gif|heic|mp4|mov|m4v|webm)$/i)?.[1] ?? (video ? "mp4" : "jpg")).toLowerCase();
  const local = `${FS.cacheDirectory}ember-save-${Date.now()}.${ext}`;
  const got = await FS.downloadAsync(url.split("#")[0], local);
  if (got.status >= 400) throw new Error("Ember couldn't download that to save it.");
  try {
    const asset = await MediaLibrary.createAssetAsync(got.uri);
    const album = await MediaLibrary.getAlbumAsync("Ember").catch(() => null);
    if (album) await MediaLibrary.addAssetsToAlbumAsync([asset], album, false).catch(() => {});
    else await MediaLibrary.createAlbumAsync("Ember", asset, false).catch(() => {});
  } finally {
    FS.deleteAsync(got.uri, { idempotent: true }).catch(() => {});
  }
  return "saved";
}

/**
 * A reel saved to the phone with Ember's mark ("ember." and the poster's name), as TikTok
 * does: downloaded (it keeps going in the background), marked on the phone, then added to the
 * gallery's Ember album. onProgress runs from 0 to 1.
 */
export async function saveReelToPhone(url: string, poster: string, onProgress?: (p: number) => void): Promise<"saved" | "denied"> {
  const perm = await MediaLibrary.requestPermissionsAsync(true, ["video"]);
  if (!perm.granted) return "denied";
  const key = `reel-${url}`;
  const local = `${FS.cacheDirectory}ember-reel-src-${Date.now()}.mp4`;
  transferStart(key, "down");
  let branded: string | null = null;
  try {
    const task = FS.createDownloadResumable(url.split("#")[0], local, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) {
        const f = p.totalBytesWritten / p.totalBytesExpectedToWrite;
        transferProgress(key, f);
        onProgress?.(f * 0.7);
      }
    });
    const got = await task.downloadAsync();
    if (!got || got.status >= 400) throw new Error("Ember couldn't download that reel.");
    onProgress?.(0.75);
    branded = await brandVideo(got.uri, poster);
    onProgress?.(0.95);
    const asset = await MediaLibrary.createAssetAsync(branded);
    const album = await MediaLibrary.getAlbumAsync("Ember").catch(() => null);
    if (album) await MediaLibrary.addAssetsToAlbumAsync([asset], album, false).catch(() => {});
    else await MediaLibrary.createAlbumAsync("Ember", asset, false).catch(() => {});
    onProgress?.(1);
    return "saved";
  } finally {
    transferEnd(key);
    FS.deleteAsync(local, { idempotent: true }).catch(() => {});
    if (branded && branded !== local) FS.deleteAsync(branded, { idempotent: true }).catch(() => {});
  }
}
