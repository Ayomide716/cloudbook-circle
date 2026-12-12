/**
 * One sound at a time, as on WhatsApp: whatever starts playing asks the one before it to stop.
 */
let current: { id: string; stop: () => void } | null = null;

/** Call when something starts playing; the thing that was playing before is stopped. */
export function nowPlaying(id: string, stop: () => void) {
  if (current && current.id !== id) current.stop();
  current = { id, stop };
}

/** A video started: whatever sound was playing (a voice note) stops, so only one thing plays. */
export function stopAnySound() {
  const c = current;
  current = null;
  c?.stop();
}

/** Call when it stops on its own or goes away. */
export function stoppedPlaying(id: string) {
  if (current?.id === id) current = null;
}
