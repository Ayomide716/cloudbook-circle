/**
 * Crash and error reports go to Sentry ("Ember Mobile"). "Report a problem" is Ember's own sheet
 * (components/ReportSheet), opened from Settings or by shaking the phone (on by default, switch
 * in Settings). It sends through Sentry with an optional screenshot. Off in development.
 *
 * Reports carry no names, emails or IP addresses; a screenshot is sent only when the person
 * leaves it on the report.
 */
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";
import { NativeEventEmitter, NativeModules, TurboModuleRegistry } from "react-native";
import { CURRENT_UPDATE } from "./releases";

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

export function initSentry() {
  if (!DSN) return;
  Sentry.init({
    dsn: DSN,
    enabled: !__DEV__,
    sendDefaultPii: false,
    attachScreenshot: false,
    tracesSampleRate: 0,
  });
  Sentry.setTag("ember_update", String(CURRENT_UPDATE));
  if (Updates.updateId) Sentry.setTag("update_id", Updates.updateId);
}

export const wrapRoot = Sentry.wrap;

/* ------------------------------------------------------------ the report sheet */

type Opener = (screenshot: string | null) => void;
let opener: Opener | null = null;
/** ReportSheet registers itself here. */
export function setReportOpener(fn: Opener | null) {
  opener = fn;
}
/** Opens "Report a problem" (from Settings: no screenshot, you can add one). */
export const reportProblem = () => opener?.(null);

/** Sends a report to Sentry, with the screenshot as an attachment when there is one. */
export async function sendReport(message: string, screenshot: Uint8Array | null) {
  Sentry.captureFeedback(
    { message, source: "ember_report_sheet", tags: { ember_update: String(CURRENT_UPDATE) } },
    screenshot ? { attachments: [{ filename: "screenshot.jpg", data: screenshot, contentType: "image/jpeg" }] } : undefined
  );
  await Sentry.flush().catch(() => false);
}

/* -------------------------------------------------------------------- shaking */

// Sentry's own native shake detector (already in the app), listened to directly so the sheet
// that opens is Ember's.
const sentryModule = (): { enableShakeDetection?: () => void; disableShakeDetection?: () => void } | null => {
  try {
    return (TurboModuleRegistry.get("RNSentry") as never) ?? NativeModules.RNSentry ?? null;
  } catch {
    return NativeModules.RNSentry ?? null;
  }
};
let shakeSub: { remove: () => void } | null = null;

export function listenForShake(onShake: () => void) {
  stopShakeListening();
  const mod = sentryModule();
  if (!mod) return;
  try {
    shakeSub = new NativeEventEmitter(mod as never).addListener("rn_sentry_on_shake", onShake);
    mod.enableShakeDetection?.();
  } catch {
    shakeSub = null;
  }
}

export function stopShakeListening() {
  shakeSub?.remove();
  shakeSub = null;
  try {
    sentryModule()?.disableShakeDetection?.();
  } catch {
    // Nothing was listening.
  }
}
