import { flushSync } from "react-dom";

type DocWithTransitions = Document & { startViewTransition?: (update: () => void) => unknown };

/**
 * Switch between light and dark with one quick cross-fade of the whole screen. The browser
 * fades a snapshot of the old colours into the new ones on the graphics card (the View
 * Transitions API), so it stays smooth however long the page is. Where that isn't available,
 * or for people who ask for less motion, it simply switches.
 */
export function fadeTheme(change: () => void) {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const doc = document as DocWithTransitions;
  if (reduce || typeof doc.startViewTransition !== "function") return change();
  doc.startViewTransition(() => flushSync(change));
}
