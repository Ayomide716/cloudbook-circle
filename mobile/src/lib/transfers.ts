/**
 * Keeps uploads and downloads going when you leave Ember or lock the phone: while any are
 * running, Android shows one quiet "Uploading… 45%" notification and keeps the app alive.
 * Each kind of transfer reports here by its own key; the notification sums them up.
 */
import { transfers as native } from "../../modules/ember-media";

type Job = { kind: "up" | "down"; pct: number; at: number };
const jobs = new Map<string, Job>();
let running = false;
let last = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function render() {
  const list = [...jobs.values()];
  if (!list.length) {
    if (running) native.stop();
    running = false;
    return;
  }
  const ups = list.filter((j) => j.kind === "up").length;
  const downs = list.length - ups;
  const title =
    ups && downs
      ? `Uploading ${ups} and downloading ${downs}`
      : ups
        ? ups === 1
          ? "Uploading to Ember"
          : `Uploading ${ups} items`
        : downs === 1
          ? "Downloading"
          : `Downloading ${downs} items`;
  const pct = Math.round((list.reduce((s, j) => s + Math.max(0, j.pct), 0) / list.length) * 100);
  const text = `${pct}% · keeps going if you leave Ember`;
  if (!running) {
    native.start(title, text, pct);
    running = true;
  } else native.update(title, text, pct);
  last = Date.now();
}

/** Throttled to about twice a second, so the notification doesn't flicker. */
function schedule() {
  clearTimeout(timer);
  const wait = Math.max(0, 500 - (Date.now() - last));
  timer = setTimeout(render, wait);
}

export function transferStart(key: string, kind: "up" | "down") {
  jobs.set(key, { kind, pct: 0, at: Date.now() });
  // Start at once: Android only lets the service start while Ember is on screen.
  render();
}

export function transferProgress(key: string, pct: number) {
  const j = jobs.get(key);
  if (!j) return;
  j.pct = Math.min(1, Math.max(0, pct));
  j.at = Date.now();
  schedule();
}

export function transferEnd(key: string) {
  if (!jobs.delete(key)) return;
  schedule();
}

/** A job that hasn't moved for this long is taken as gone (its screen closed or it failed quietly). */
const STUCK_MS = 15 * 60_000;

/**
 * Makes sure Android's "keeps going" notice isn't left behind: when Ember opens, comes back to the
 * screen, or nothing is uploading or downloading, the background service is stopped. The service
 * can outlive what started it (Ember restarting for an update, a job that failed without saying).
 */
export function sweepTransfers() {
  const now = Date.now();
  for (const [key, j] of jobs) if (now - j.at > STUCK_MS) jobs.delete(key);
  if (!jobs.size) {
    running = false;
    native.stop();
  } else render();
}
