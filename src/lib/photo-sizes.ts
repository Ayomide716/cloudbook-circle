/**
 * Photos are saved twice: full size for the photo viewer, and a feed-size copy (about 720 px)
 * for the feed, chats and grids. The copy's address travels with the photo's address, after #
 * (which never reaches the server), so no table changes and older apps still show the full photo.
 * Photos from before this have no copy and show as they are.
 */

/** The longest side of the feed-size copy. */
export const SMALL_PHOTO = 720;

/** The photo's address with its feed-size copy's address saved after #. */
export function withSmall(url: string, small: string | null | undefined): string {
  if (!small) return url;
  const [base, hash = ""] = url.split("#");
  const params = new URLSearchParams(hash);
  // Same server as the full photo: keep only the path, so addresses stay short.
  let value = small.split("#")[0];
  try {
    const a = new URL(base);
    const b = new URL(value);
    if (a.origin === b.origin) value = b.pathname.replace(/^\//, "");
  } catch {
    // Not a full address: keep it as it is.
  }
  params.set("s", value);
  return `${base}#${params.toString()}`;
}

/** The feed-size copy of a photo if it has one, otherwise the photo itself. */
export function smallPhoto<T extends string | null | undefined>(url: T): T {
  if (!url || !url.includes("#")) return url;
  const [base, hash] = url.split("#");
  const s = new URLSearchParams(hash).get("s");
  if (!s) return url;
  if (/^https?:\/\//.test(s)) return s as T;
  try {
    return new URL(s, new URL(base).origin + "/").toString() as T;
  } catch {
    return url;
  }
}
