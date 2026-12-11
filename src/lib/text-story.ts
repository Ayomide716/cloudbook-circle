/** Text stories: their colours, fonts, and the picture that gets shared. */

/** Calm, solid backgrounds in the app's own palette (clay first). */
export const TEXT_STORY_COLORS = ["#B5593A", "#22201C", "#4F6B4A", "#3E5566", "#6B4A5E", "#A27B4F", "#2F6F73", "#8C3B3B"];

/** The fonts a text story can use: tap the T to go to the next one, as on WhatsApp. */
export const TEXT_STORY_FONTS = [
  { label: "Sans", css: '"Figtree Variable", Figtree, system-ui, sans-serif', weight: 600, style: "normal" },
  { label: "Serif", css: '"Newsreader Variable", Newsreader, Georgia, serif', weight: 500, style: "normal" },
  { label: "Italic", css: '"Newsreader Variable", Newsreader, Georgia, serif', weight: 400, style: "italic" },
  { label: "Mono", css: 'ui-monospace, "SF Mono", "Roboto Mono", Menlo, monospace', weight: 500, style: "normal" },
] as const;

const OUT_W = 1080;
const OUT_H = 1920;

/** Draws the story at full size (1080 × 1920): the colour, and the words centred and wrapped. */
export async function paintTextStory(text: string, bg: string, fontIndex: number): Promise<File> {
  const f = TEXT_STORY_FONTS[fontIndex] ?? TEXT_STORY_FONTS[0];
  const canvas = document.createElement("canvas");
  canvas.width = OUT_W;
  canvas.height = OUT_H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, OUT_W, OUT_H);
  try { await document.fonts?.load(`${f.style} ${f.weight} 80px ${f.css}`); } catch { /* falls back */ }

  const maxW = OUT_W * 0.82;
  const maxH = OUT_H * 0.72;
  let size = 120;
  let lines: string[] = [];
  for (; size >= 36; size -= 4) {
    ctx.font = `${f.style} ${f.weight} ${size}px ${f.css}`;
    lines = wrap(ctx, text, maxW);
    if (lines.length * size * 1.22 <= maxH) break;
  }
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lineH = size * 1.22;
  const top = OUT_H / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => ctx.fillText(line, OUT_W / 2, top + i * lineH));

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Couldn't make the story picture");
  return new File([blob], `story-${Date.now()}.jpg`, { type: "image/jpeg" });
}

/** Breaks text into lines that fit `maxW`, keeping the line breaks you typed. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxW) { line = next; continue; }
      if (line) out.push(line);
      // A single word wider than the line: break it by letters.
      if (ctx.measureText(word).width > maxW) {
        let part = "";
        for (const ch of word) {
          if (ctx.measureText(part + ch).width > maxW) { out.push(part); part = ch; } else part += ch;
        }
        line = part;
      } else line = word;
    }
    out.push(line);
  }
  return out;
}

