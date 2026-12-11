import * as ImagePicker from "expo-image-picker";
import type { PickedPhoto } from "./compose-store";

/** The phone's own photo picker (no permission prompt needed on Android 13+). Up to `limit` photos. */
export async function pickPhotos(limit = 10): Promise<PickedPhoto[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    quality: 1,
    orderedSelection: true,
  });
  if (res.canceled) return null;
  return res.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

export type PickedMedia = { uri: string; width: number; height: number; video: boolean; duration: number | null; mime: string | null };

/** Photos and videos together, for a chat. */
export async function pickMedia(limit = 10): Promise<PickedMedia[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    selectionLimit: limit,
    quality: 1,
    orderedSelection: true,
  });
  if (res.canceled) return null;
  return res.assets.map((a) => ({
    uri: a.uri,
    width: a.width,
    height: a.height,
    video: a.type === "video",
    duration: a.duration ?? null,
    mime: a.mimeType ?? null,
  }));
}
