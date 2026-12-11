/**
 * The trim bar in the reel composer: which part of a video is kept. A reel is at most
 * REEL_MAX_SECONDS long and at least MIN_REEL_SECONDS; a longer video starts with its first minute.
 */
import { REEL_MAX_SECONDS, type TrimRange } from "./video-compress";

export const MIN_REEL_SECONDS = 1;
/** The longest video the composer takes (it's trimmed down to a reel). */
export const REEL_PICK_MAX_SECONDS = 10 * 60;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where the trim starts for a freshly picked video. */
export function initialTrim(duration: number, max = REEL_MAX_SECONDS): TrimRange {
  return { start: 0, end: Math.min(duration, max) };
}

/** The start handle moved to `t`: never past the end, never more than `max` before it. */
export function moveStart(trim: TrimRange, t: number, max = REEL_MAX_SECONDS): TrimRange {
  const min = Math.min(MIN_REEL_SECONDS, trim.end);
  return { start: clamp(t, Math.max(0, trim.end - max), trim.end - min), end: trim.end };
}

/** The end handle moved to `t`: never before the start, never more than `max` after it. */
export function moveEnd(trim: TrimRange, t: number, duration: number, max = REEL_MAX_SECONDS): TrimRange {
  const min = Math.min(MIN_REEL_SECONDS, duration - trim.start);
  return { start: trim.start, end: clamp(t, trim.start + min, Math.min(duration, trim.start + max)) };
}

/** The whole window dragged by `delta` seconds, keeping its length. */
export function shiftTrim(trim: TrimRange, delta: number, duration: number): TrimRange {
  const length = trim.end - trim.start;
  const start = clamp(trim.start + delta, 0, Math.max(0, duration - length));
  return { start, end: start + length };
}

/** "12.4s" or "1:05" for the label under the trim bar. */
export function formatSeconds(s: number): string {
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}
