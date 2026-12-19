/**
 * Ember's sticker pack (the web's src/lib/stickers.ts): a sticker message is "[sticker]:<id>",
 * shown large without a bubble; "[sticker]:giphy" with the GIPHY address as its image.
 */
import { STICKER_FILES } from "./sticker-files";

export { STICKER_PACKS, STICKER_PREFIX, stickerMessage, GIPHY_STICKER, stickerName } from "@shared/stickers";
import { STICKER_PREFIX } from "@shared/stickers";

export const stickerSource = (id: string) => STICKER_FILES[id] ?? null;

/** The Ember sticker in a message, or null. */
export function stickerOf(content: string | null | undefined): string | null {
  if (!content?.startsWith(STICKER_PREFIX)) return null;
  const id = content.slice(STICKER_PREFIX.length).trim();
  return STICKER_FILES[id] ? id : null;
}

export const isGiphySticker = (content: string | null | undefined) => content === `${STICKER_PREFIX}giphy`;
