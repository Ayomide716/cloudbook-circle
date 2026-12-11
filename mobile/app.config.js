// app.json, plus Firebase when the build has it: the APK workflow writes google-services.json
// from the GOOGLE_SERVICES_JSON secret. The file is never committed.
const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const file = path.join(__dirname, "google-services.json");
  if (!fs.existsSync(file)) return config;
  return { ...config, android: { ...config.android, googleServicesFile: "./google-services.json" } };
};
