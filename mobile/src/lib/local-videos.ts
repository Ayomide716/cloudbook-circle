/**
 * Videos you sent, by their address once uploaded, with the copy still on your phone, so they
 * play at once from the phone instead of downloading again (as stories do).
 */
const copies = new Map<string, string>();

export function rememberLocalVideo(url: string, localUri: string) {
  if (url && localUri.startsWith("file:")) copies.set(url, localUri);
}

export function localVideoFor(url: string): string | undefined {
  return copies.get(url);
}
