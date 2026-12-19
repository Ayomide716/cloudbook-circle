/**
 * Android's "Ember is running" notice belongs to the jobs that keep Ember going in the background:
 * uploads and downloads, live location and calls. Each stops its own service when it ends, but a
 * service can outlive what started it (Ember restarting for an update, a job that failed quietly).
 * So whenever Ember opens or comes back to the screen, anything that's no longer happening is
 * stopped here. Calls are checked in ActiveCallHost, which knows whether one is on.
 */
import { AppState } from "react-native";
import { liveLocation } from "../../modules/ember-media";
import { isSharingLive } from "./live-location";
import { sweepTransfers } from "./transfers";

function sweep() {
  try {
    sweepTransfers();
    if (!isSharingLive()) liveLocation.stop();
  } catch {
    // Nothing running to stop.
  }
}

let wired = false;
export function startBackgroundSweep() {
  if (wired) return;
  wired = true;
  // A moment after launch, so a job that's starting right now gets its turn first.
  setTimeout(sweep, 3000);
  AppState.addEventListener("change", (s) => {
    if (s === "active") setTimeout(sweep, 1500);
  });
}
