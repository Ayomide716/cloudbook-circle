// /api/latest → { version, bytes, published } for the line under the button.
import { findLatestApk } from "../lib/release.js";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const apk = await findLatestApk();
    if (!apk) throw new Error("No APK release found");
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600, stale-while-revalidate=86400");
    res.end(JSON.stringify({ version: apk.version, bytes: apk.bytes, published: apk.published }));
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ error: "unavailable" }));
  }
}
