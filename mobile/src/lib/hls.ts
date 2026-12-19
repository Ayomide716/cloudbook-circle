/**
 * Ember's video server (Oracle, Johannesburg) turns uploaded MP4s into HLS: smaller pieces in two
 * sizes, so videos start sooner and drop to 360p on a weak connection. The first time a video is
 * played, Ember asks the server to make its HLS and plays the MP4 as before; once the server says
 * it's ready, later plays use HLS. Empty HLS_BASE (until the server is up) leaves everything as is.
 */
const HLS_BASE = "";

const ready = new Map<string, string>();
const asked = new Set<string>();

const isMp4 = (url: string) => /^https:\/\/[^/]+\/.+\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(url);

/** The HLS address for a video when the server has made it, else null (and asks for it once). */
export function hlsFor(url: string | null | undefined): string | null {
  if (!HLS_BASE || !url || !isMp4(url)) return null;
  const src = url.split("#")[0];
  const known = ready.get(src);
  if (known) return known;
  if (!asked.has(src)) {
    asked.add(src);
    fetch(`${HLS_BASE}/hls?src=${encodeURIComponent(src)}`)
      .then((r) => r.json())
      .then((j: { url?: string }) => {
        if (j.url && j.url.startsWith(`${HLS_BASE}/h/`)) ready.set(src, j.url);
        // Not made yet: ask again on a later play, a minute from now at the soonest.
        else setTimeout(() => asked.delete(src), 60_000);
      })
      .catch(() => setTimeout(() => asked.delete(src), 60_000));
  }
  return null;
}
