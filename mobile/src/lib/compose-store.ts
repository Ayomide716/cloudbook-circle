import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Friend } from "./people";

/** Photos picked before the composer opens (the photo button opens the picker first). */
export type PickedPhoto = { uri: string; width: number; height: number };
let pending: PickedPhoto[] = [];
export const setPendingPhotos = (p: PickedPhoto[]) => {
  pending = p;
};
export const takePendingPhotos = () => {
  const p = pending;
  pending = [];
  return p;
};

// ── A post you started and kept for later (one per account, on this phone) ──────────────────

export type PostDraft = {
  text: string;
  bg: string | null;
  place: string;
  expiry: number;
  friendsOnly: boolean;
  poll: { question: string; options: string[] } | null;
  tagged: Friend[];
  /** Photos that had finished uploading. */
  photos: { uri: string; width: number; height: number; url: string; preview: string | null }[];
};

const draftKey = (me: string) => `ember-post-draft:${me}`;

export async function loadDraft(me: string): Promise<PostDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(draftKey(me));
    return raw ? (JSON.parse(raw) as PostDraft) : null;
  } catch {
    return null;
  }
}
export const saveDraft = (me: string, d: PostDraft) => AsyncStorage.setItem(draftKey(me), JSON.stringify(d)).catch(() => {});
export const clearDraft = (me: string) => AsyncStorage.removeItem(draftKey(me)).catch(() => {});
