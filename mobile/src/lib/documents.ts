/**
 * Documents in chats: which kinds can be sent (the same list the server accepts), and a safe
 * type for each file even when the phone reports none, a generic one, or one with extras
 * ("text/plain; charset=utf-8"). Files come from anywhere (Drive, WhatsApp, Downloads), so the
 * name's extension decides when the reported type isn't useful.
 */

export const MAX_DOC_MB = 100;

/** Extension → type, for every kind the server takes. */
const BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  dot: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  dotx: "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pps: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ppsx: "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  zip: "application/zip",
  epub: "application/epub+zip",
  txt: "text/plain",
  csv: "text/csv",
};

/** The prefixes the server accepts for chat files (supabase/functions/_shared/media-rules.ts). */
const ALLOWED = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.",
  "application/vnd.ms-",
  "application/vnd.oasis.opendocument.",
  "application/rtf",
  "application/zip",
  "application/x-zip-compressed",
  "application/epub+zip",
  "text/plain",
  "text/csv",
];

export const extOf = (name: string) => {
  const m = name.trim().toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : "";
};

/** The plain type ("text/plain; charset=utf-8" → "text/plain"), lower case. */
const plain = (t: string | null | undefined) => (t ?? "").split(";")[0].trim().toLowerCase();

const accepted = (t: string) => /^[a-z]+\/[a-z0-9.+-]+$/.test(t) && ALLOWED.some((a) => t.startsWith(a));

export type DocCheck = { ok: true; type: string; ext: string } | { ok: false; reason: string };

/** Whether a picked file can be sent, and the type to send it as. */
export function checkDocument(name: string, reported: string | null | undefined, size: number): DocCheck {
  const ext = extOf(name);
  if (size > MAX_DOC_MB * 1024 * 1024) {
    return { ok: false, reason: `Files up to ${MAX_DOC_MB} MB can be sent. This one is ${Math.round(size / 1048576)} MB.` };
  }
  if (ext === "apk" || ext === "exe" || ext === "bat" || ext === "msi" || ext === "js" || ext === "html" || ext === "htm" || ext === "svg") {
    return {
      ok: false,
      reason:
        ext === "apk"
          ? "Apps (APK files) can't be sent in Ember, to keep chats safe from harmful apps. Put it in a zip file to send it."
          : "That kind of file can't be sent in Ember, to keep chats safe.",
    };
  }
  const t = plain(reported);
  if (t.startsWith("image/") || t.startsWith("video/")) {
    return { ok: false, reason: "Photos and videos go from Gallery or Camera in the paperclip, so they show in the chat." };
  }
  // The extension is the more reliable of the two when the phone's guess is generic.
  const byExt = BY_EXT[ext];
  if (byExt && (!t || t === "application/octet-stream" || t === "binary/octet-stream" || !accepted(t))) return { ok: true, type: byExt, ext };
  if (accepted(t)) return { ok: true, type: t, ext: ext || (Object.entries(BY_EXT).find(([, v]) => v === t)?.[0] ?? "") };
  return {
    ok: false,
    reason: "That kind of file can't be sent yet. You can send PDFs, Word, Excel, PowerPoint, text, CSV and zip files.",
  };
}

/** A type to open a received file with, from its name when the saved type is missing or generic. */
export function openType(name: string, saved: string) {
  const t = plain(saved);
  if (t && t !== "application/octet-stream") return t;
  return BY_EXT[extOf(name)] ?? "*/*";
}

/** A name that's safe as a file on the phone, keeping letters in any language and the extension. */
export function safeFileName(name: string) {
  const ext = extOf(name);
  const base = (ext ? name.slice(0, -(ext.length + 1)) : name)
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}
