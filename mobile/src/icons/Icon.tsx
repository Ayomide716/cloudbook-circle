/**
 * Ember's icons: the web app's Solar line icons at a 1.9 line, switching to the solid body for
 * the selected tab or a liked state. Search is Phosphor Bold's magnifier, and a few small
 * utility glyphs (chevrons, close, plus, check) match lucide's line, as on the web.
 */
import { memo } from "react";
import { SvgXml } from "react-native-svg";
import { SOLAR, type SolarName } from "./solar-data";

export const ICON_STROKE = 1.9;

const GLYPHS = {
  ChevronLeft:
    '<path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ChevronRight:
    '<path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ChevronUp: '<path d="m18 15-6-6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  ChevronDown: '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  X: '<path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  Plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  Check: '<path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  Search:
    '<svg viewBox="0 0 256 256"><path fill="currentColor" d="M232.49 215.51 185 168a92.12 92.12 0 1 0-17 17l47.53 47.54a12 12 0 0 0 17-17ZM44 112a68 68 0 1 1 68 68 68.07 68.07 0 0 1-68-68"/></svg>',
} as const;

export type { SolarName };
export type IconName = SolarName | keyof typeof GLYPHS;

type Props = { name: IconName; size?: number; color: string; solid?: boolean; strokeWidth?: number };

function build(name: IconName, solid: boolean, strokeWidth: number) {
  if (name in GLYPHS) {
    const g = GLYPHS[name as keyof typeof GLYPHS];
    return g.startsWith("<svg") ? g : `<svg viewBox="0 0 24 24">${g}</svg>`;
  }
  const [line, fill] = SOLAR[name as SolarName];
  // A filled shape gets its colour on the shape itself: react-native-svg doesn't pass the root's
  // fill="currentColor" down, and filled icons came out black.
  const body = solid
    ? fill.replace(/<(path|circle|rect|ellipse|polygon)(?![^>]*\sfill=)/g, '<$1 fill="currentColor"')
    : line.replace(/stroke-width="[\d.]+"/g, `stroke-width="${strokeWidth}"`);
  return `<svg viewBox="0 0 24 24" fill="${solid ? "currentColor" : "none"}">${body}</svg>`;
}

export const Icon = memo(function Icon({ name, size = 24, color, solid = false, strokeWidth = ICON_STROKE }: Props) {
  return <SvgXml xml={build(name, solid, strokeWidth)} width={size} height={size} color={color} />;
});
