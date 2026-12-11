import "./demo/boot";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/figtree";
import "@fontsource-variable/newsreader/opsz.css";
import "./index.css";
import { reloadOnNewVersion, watchForUpdates } from "./lib/app-updates";
import { isNative } from "./lib/native/platform";
import { initNative } from "./lib/native";
import { captureReferral } from "./lib/referral";
import { installBrokenImageFallback } from "./lib/broken-images";
import { installTapOrigin } from "./lib/tap-origin";
import { installRipple } from "./lib/ripple";
import { installTapTicks } from "./lib/haptics";
import { installOfflineQueue } from "./lib/offline-queue";
import { prepareDbUpdates } from "./lib/db-updates";

// Opened from someone's invite link (?ref=…): remember who, for after sign-up.
captureReferral();

if (isNative) {
  // The Android app: its updates come over the air (src/lib/native/ota.ts), not from the
  // website's service worker.
  initNative();
} else {
  // Register service worker for offline caching
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      // updateViaCache "none": always fetch sw.js fresh, so a new release is noticed right away.
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then(reloadOnNewVersion).catch(() => {
        // SW registration failed silently
      });
    });
  }

  watchForUpdates();
}

// Photos that fail to load show a grey placeholder (tap to retry), not a broken-image mark.
installBrokenImageFallback();
// Photo viewers grow the photo out of where you tapped it.
installTapOrigin();
// Android's touch ripple on buttons and rows.
installRipple();
// Tabs, chips, radios and menu items tick under your finger.
installTapTicks();
// Comments and reactions made offline are sent once you're back online.
installOfflineQueue();

// Which database updates are there decides which features show (lib/features), so the app
// loads once that's known (straight away after the first time; see lib/db-updates).
void prepareDbUpdates().then(() => import("./App.tsx")).then(({ default: App }) => {
  createRoot(document.getElementById("root")!).render(<App />);
  void import("./demo/CallPreview").then((m) => m.mountCallPreview());
  // The installed app's "ember." splash (index.html) fades once the first screen has painted.
  requestAnimationFrame(() => setTimeout(() => (window as Window & { __hideSplash?: () => void }).__hideSplash?.(), 0));
});
