/**
 * Which part of a video a reel keeps (the web's rules): at most REEL_MAX_SECONDS, at least
 * MIN_REEL_SECONDS; a longer video starts with its first minute.
 */
export const REEL_MAX_SECONDS = 60;
export const MIN_REEL_SECONDS = 1;
/** The longest video the composer takes (it's trimmed down to a reel). */
export const REEL_PICK_MAX_SECONDS = 10 * 60;

export type TrimRange = { start: number; end: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function initialTrim(duration: number): TrimRange {
  return { start: 0, end: Math.min(duration, REEL_MAX_SECONDS) };
}

export function moveStart(trim: TrimRange, t: number): TrimRange {
  "worklet";
  const min = Math.min(MIN_REEL_SECONDS, trim.end);
  return { start: clamp(t, Math.max(0, trim.end - REEL_MAX_SECONDS), trim.end - min), end: trim.end };
}

export function moveEnd(trim: TrimRange, t: number, duration: number): TrimRange {
  "worklet";
  const min = Math.min(MIN_REEL_SECONDS, duration - trim.start);
  return { start: trim.start, end: clamp(t, trim.start + min, Math.min(duration, trim.start + REEL_MAX_SECONDS)) };
}

export function shiftTrim(trim: TrimRange, delta: number, duration: number): TrimRange {
  "worklet";
  const length = trim.end - trim.start;
  const start = clamp(trim.start + delta, 0, Math.max(0, duration - length));
  return { start, end: start + length };
}

/** "12.4s" or "1:05". */
export function formatSeconds(s: number): string {
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
