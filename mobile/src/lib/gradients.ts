import { POST_BACKGROUNDS } from "@shared/post-backgrounds";

/** A post background's CSS gradient as LinearGradient colours and stops. */
export function gradientOf(key: string | null) {
  const css = POST_BACKGROUNDS.find((b) => b.key === key)?.css;
  if (!css) return null;
  const stops = [...css.matchAll(/(#[0-9a-fA-F]{6})\s+(\d+)%/g)];
  return {
    colors: stops.map((s) => s[1]) as [string, string, ...string[]],
    locations: stops.map((s) => Number(s[2]) / 100) as [number, number, ...number[]],
  };
}
