// app.json, plus what each build adds:
// - Firebase, when the APK workflow wrote google-services.json from the GOOGLE_SERVICES_JSON secret.
// - Over-the-air updates, when `eas init` (run in the workflow with the EXPO_TOKEN secret) has
//   put the Expo project's id in app.json. The APK then asks Expo for updates on the
//   "production" channel, for its runtimeVersion. Bump runtimeVersion in app.json whenever the
//   native side changes (a new native package, permission or plugin), so an update made for a
//   newer APK never reaches an older one.
// Neither file nor id is committed.
const fs = require("fs");
const path = require("path");
const { withAndroidManifest } = require("expo/config-plugins");

// Picture in picture resizes the screen; these keep Ember from restarting the screen (and the
// call) when that happens.
const PIP_CHANGES = ["screenSize", "smallestScreenSize", "screenLayout", "orientation"];
const withPipConfigChanges = (config) =>
  withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application?.[0];
    const main = app?.activity?.find((a) => a.$["android:name"] === ".MainActivity");
    if (main) {
      const now = (main.$["android:configChanges"] || "").split("|").filter(Boolean);
      main.$["android:configChanges"] = [...new Set([...now, ...PIP_CHANGES])].join("|");
      main.$["android:supportsPictureInPicture"] = "true";
    }
    return c;
  });

module.exports = ({ config }) => {
  const out = { ...config, android: { ...config.android } };
  if (fs.existsSync(path.join(__dirname, "google-services.json"))) out.android.googleServicesFile = "./google-services.json";
  const projectId = config.extra?.eas?.projectId;
  if (projectId) {
    out.updates = {
      ...config.updates,
      url: `https://u.expo.dev/${projectId}`,
      requestHeaders: { "expo-channel-name": "production" },
      // Checked from the app instead (src/lib/updates.ts): Wi-Fi only unless Settings allows mobile data.
      checkAutomatically: "NEVER",
      fallbackToCacheTimeout: 0,
    };
  } else {
    out.updates = { ...config.updates, enabled: false };
  }
  return withPipConfigChanges(out);
};
