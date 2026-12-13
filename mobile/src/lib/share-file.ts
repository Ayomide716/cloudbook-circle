/** Saving a file Ember made (a Wrapped card, a branded reel) to the gallery, or sending it to another app. */
import * as FS from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";
import { Share } from "react-native";
import { shareNative, shareNativeTo } from "../../modules/ember-media";

export async function saveLocalToPhone(uri: string, video = false): Promise<"saved" | "denied"> {
  const perm = await MediaLibrary.requestPermissionsAsync(true, video ? ["video"] : ["photo"]);
  if (!perm.granted) return "denied";
  const asset = await MediaLibrary.createAssetAsync(uri);
  const album = await MediaLibrary.getAlbumAsync("Ember").catch(() => null);
  if (album) await MediaLibrary.addAssetsToAlbumAsync([asset], album, false).catch(() => {});
  else await MediaLibrary.createAlbumAsync("Ember", asset, false).catch(() => {});
  return "saved";
}

/** Opens Android's share sheet with the file (WhatsApp, Instagram, X…). */
export async function shareLocalFile(uri: string, mime: string, text?: string) {
  const content = uri.startsWith("content://") ? uri : await FS.getContentUriAsync(uri);
  if (await shareNative(content, mime, text)) return;
  // A build without the helper: share the words at least.
  if (text) await Share.share({ message: text });
}

/** Sends the file straight to WhatsApp, where "My status" sits at the top. False if WhatsApp isn't there. */
export async function shareToWhatsApp(uri: string, mime: string, text?: string) {
  const content = uri.startsWith("content://") ? uri : await FS.getContentUriAsync(uri);
  if (await shareNativeTo(content, mime, "com.whatsapp", text)) return true;
  return shareNativeTo(content, mime, "com.whatsapp.w4b", text);
}
