// The app shares a few plain-logic files with the web app (../src/lib), so both say "5m" and
// check names the same way. Only files with no imports of their own are shared.
// Sentry's version of Expo's config adds a debug ID to each bundle, so crash reports from an
// over-the-air update can be read against its uploaded source map.
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const path = require("path");

const config = getSentryExpoConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "../src/lib")];
module.exports = config;
