// The app shares a few plain-logic files with the web app (../src/lib), so both say "5m" and
// check names the same way. Only files with no imports of their own are shared.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "../src/lib")];
module.exports = config;
