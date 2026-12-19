import { uploadMedia, type MediaFolder } from "@/lib/media-upload";
import { makePreview, rememberPreview } from "@/lib/photo-previews";
import { shrinkImage } from "@/lib/image-compress";
import { SMALL_PHOTO, withSmall } from "@/lib/photo-sizes";

/**
 * Shrinks a photo, uploads it and keeps its blurred preview; returns its address. With `small`,
 * a feed-size copy goes up beside it and its address is saved after # (see photo-sizes), so
 * feeds and grids download a fraction of the photo.
 */
export async function uploadPhoto(bucket: string, userId: string, picked: File, opts: { small?: boolean } = {}) {
  const file = await shrinkImage(picked);
  const name = () => `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const fileExt = file.name.split(".").pop();
  const copy = opts.small ? await shrinkImage(file, SMALL_PHOTO, 0.75).catch(() => null) : null;
  const useCopy = copy && copy.size < file.size * 0.8 ? copy : null;
  const [url, preview, smallUrl] = await Promise.all([
    uploadMedia(bucket as MediaFolder, `${name()}.${fileExt}`, file),
    makePreview(file),
    useCopy
      ? uploadMedia(bucket as MediaFolder, `${name()}-s.${useCopy.name.split(".").pop()}`, useCopy).catch(() => null)
      : Promise.resolve(null),
  ]);
  const full = withSmall(url, smallUrl);
  rememberPreview(full, preview);
  return full;
}

