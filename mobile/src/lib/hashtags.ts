/**
 * Hashtags across Ember: "#word" in a post, reel, Watch video, story caption or comment is a
 * link to the hashtag's page, which gathers everything that uses it. Letters, numbers and _ in
 * any language; matching ignores case.
 */
import { router } from "expo-router";

export const HASHTAG_RE = /(^|[^A-Za-z0-9_À-ɏͰ-ϿЀ-ӿ֐-ۿऀ-ॿ぀-ヿ一-鿿가-힯&#])#([A-Za-z0-9_À-ɏͰ-ϿЀ-ӿ֐-ۿऀ-ॿ぀-ヿ一-鿿가-힯]{1,50})/g;

/** Splits text into plain runs and hashtags, keeping everything in order. */
export function splitTags(text: string): ({ kind: "text"; text: string } | { kind: "tag"; tag: string })[] {
  const out: ({ kind: "text"; text: string } | { kind: "tag"; tag: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(HASHTAG_RE)) {
    const start = (m.index ?? 0) + m[1].length;
    // A tag made only of digits (#1) isn't a hashtag, as on the big apps.
    if (/^\d+$/.test(m[2])) continue;
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    out.push({ kind: "tag", tag: m[2] });
    last = start + 1 + m[2].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export const hasTags = (text: string | null | undefined) => !!text && splitTags(text).some((p) => p.kind === "tag");

export function openTag(tag: string) {
  router.push({ pathname: "/hashtag/[tag]", params: { tag: tag.toLowerCase() } });
}
