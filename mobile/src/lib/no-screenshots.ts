/**
 * While a view-once photo, video, voice message or text is open, Android blocks screenshots and
 * screen recording of Ember (what's captured comes out black), as WhatsApp does. Only in APKs
 * that have the screen-capture part built in; older ones skip it quietly.
 */
import { requireOptionalNativeModule } from "expo";
import { useEffect } from "react";

const available = !!requireOptionalNativeModule("ExpoScreenCapture");
let count = 0;

export function useNoScreenshots(on: boolean) {
  useEffect(() => {
    if (!on || !available) return;
    // Loaded only where the native part exists, so an older APK never touches it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const capture = require("expo-screen-capture") as typeof import("expo-screen-capture");
    const key = `view-once-${++count}`;
    capture.preventScreenCaptureAsync(key).catch(() => {});
    return () => {
      capture.allowScreenCaptureAsync(key).catch(() => {});
    };
  }, [on]);
}
