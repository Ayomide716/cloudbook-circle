/**
 * Crash and error reports go to Sentry ("Ember Mobile"), and shaking the phone opens a short
 * "Report a problem" form with a screenshot of the screen you were on. Off in development.
 *
 * Reports carry no names, emails or IP addresses; a screenshot is sent only when the person
 * taking it chooses to.
 */
import * as Sentry from "@sentry/react-native";
import * as ImagePicker from "expo-image-picker";
import { launch } from "@/theme/tokens";

const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

export function initSentry() {
  if (!DSN) return;
  Sentry.init({
    dsn: DSN,
    enabled: !__DEV__,
    sendDefaultPii: false,
    attachScreenshot: false,
    tracesSampleRate: 0,
    integrations: [
      Sentry.feedbackIntegration({
        enableShakeToReport: true,
        enableTakeScreenshot: true,
        enableScreenshot: true,
        // The picker's types differ only in null versus undefined for a file name.
        imagePicker: ImagePicker as never,
        showName: false,
        showEmail: false,
        showBranding: false,
        formTitle: "Report a problem",
        messageLabel: "What happened?",
        messagePlaceholder: "Tell us what went wrong, and what you expected.",
        isRequiredLabel: "",
        submitButtonLabel: "Send report",
        cancelButtonLabel: "Cancel",
        captureScreenshotButtonLabel: "Take a screenshot",
        addScreenshotButtonLabel: "Add a picture",
        removeScreenshotButtonLabel: "Remove screenshot",
        successMessageText: "Thanks. Your report was sent.",
        colorScheme: "system",
        themeLight: {
          background: launch.light,
          foreground: launch.ink.light,
          accentBackground: launch.ink.light,
          accentForeground: launch.light,
          border: "hsl(40, 24%, 85%)",
        },
        themeDark: {
          background: launch.dark,
          foreground: launch.ink.dark,
          accentBackground: launch.ink.dark,
          accentForeground: launch.dark,
          border: "hsl(40, 6%, 20%)",
        },
      }),
    ],
  });
}

export const wrapRoot = Sentry.wrap;
export const reportProblem = () => Sentry.showFeedbackWidget();
