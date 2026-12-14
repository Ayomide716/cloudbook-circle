/** Tapping the tab you're already on: the page scrolls to the top (and Home refreshes there). */
type Listener = (tab: string) => void;
const listeners = new Set<Listener>();

export function onTabReselect(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function emitTabReselect(tab: string) {
  listeners.forEach((l) => l(tab));
}
