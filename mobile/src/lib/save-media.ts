/**
 * Saves a photo or video to the phone's gallery, in an "Ember" album: downloaded to the app's
 * cache first, then handed to the gallery. Asks for permission to add to the gallery once.
 */
import * as FS from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";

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
