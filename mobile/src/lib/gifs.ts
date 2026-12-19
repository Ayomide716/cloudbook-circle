/**
 * GIFs and animated stickers for chat, from GIPHY with Tenor as a fallback: the same services
 * and public app keys as the web app (src/lib/giphy.ts).
 */
const GIPHY_API_KEY = process.env.EXPO_PUBLIC_GIPHY_API_KEY || "0UTRbFtkMxAplrohufYco5IY74U8hOes";
const TENOR_API_KEY = process.env.EXPO_PUBLIC_TENOR_API_KEY || "AIzaSyAyimkuYQYF_FXVALexPuGQctUWRURdCYQ";

export type GifResult = { id: string; preview: string; url: string; title: string };
type GiphyImage = { url?: string; webp?: string };
type GiphyItem = {
  id: string;
  title?: string;
  images: { fixed_width_small?: GiphyImage; fixed_width?: GiphyImage; fixed_height?: GiphyImage };
};
type TenorFormat = { url?: string };
type TenorItem = {
  id: string;
  content_description?: string;
  media_formats?: { gif?: TenorFormat; tinygif?: TenorFormat; gif_transparent?: TenorFormat; tinygif_transparent?: TenorFormat };
};

/** Only GIPHY's and Tenor's own media hosts count as animated stickers in a chat. */
export const isGiphyMedia = (url: string | null | undefined) => !!url && /^https:\/\/(media\d*\.giphy\.com|media\.tenor\.com)\//.test(url);

const cache = new Map<string, { at: number; results: GifResult[] }>();

async function giphy(kind: "gifs" | "stickers", q: string): Promise<GifResult[]> {
  const path = q ? `search?q=${encodeURIComponent(q)}&` : "trending?";
  const res = await fetch(`https://api.giphy.com/v1/${kind}/${path}api_key=${GIPHY_API_KEY}&limit=24&rating=pg-13`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { data?: GiphyItem[] };
  return (data.data ?? [])
    .map((g) => {
      const url = g.images.fixed_height?.url || g.images.fixed_width?.url;
      const preview = g.images.fixed_width_small?.webp || g.images.fixed_width_small?.url || g.images.fixed_width?.webp || url;
      return url && preview ? { id: g.id, url, preview, title: g.title || "GIF" } : null;
    })
    .filter((g): g is GifResult => !!g);
}

async function tenor(kind: "gifs" | "stickers", q: string): Promise<GifResult[]> {
  const path = q ? `search?q=${encodeURIComponent(q)}&` : "featured?";
  const stickers = kind === "stickers";
  const res = await fetch(
    `https://tenor.googleapis.com/v2/${path}key=${TENOR_API_KEY}&client_key=ember&limit=24&contentfilter=medium` +
      (stickers ? "&searchfilter=sticker&media_filter=gif_transparent,tinygif_transparent" : "&media_filter=gif,tinygif")
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { results?: TenorItem[] };
  return (data.results ?? [])
    .map((t) => {
      const f = t.media_formats ?? {};
      const url = stickers ? f.gif_transparent?.url || f.tinygif_transparent?.url : f.gif?.url || f.tinygif?.url;
      const preview = (stickers ? f.tinygif_transparent?.url : f.tinygif?.url) || url;
      return url && preview ? { id: t.id, url, preview, title: t.content_description || (stickers ? "Sticker" : "GIF") } : null;
    })
    .filter((g): g is GifResult => !!g);
}

/** Trending (no query) or a search; GIPHY first, then Tenor; kept for 15 minutes. */
export async function findMedia(kind: "gifs" | "stickers", query: string): Promise<GifResult[]> {
  const q = query.trim();
  const key = `${kind}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.results;
  let results: GifResult[] = [];
  try {
    results = await giphy(kind, q);
  } catch {
    // Falls through to Tenor.
  }
  if (!results.length) results = await tenor(kind, q).catch(() => []);
  if (results.length) cache.set(key, { at: Date.now(), results });
  return results;
}
