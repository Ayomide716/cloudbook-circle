// /download → a redirect to the newest APK, so the button never needs editing.
import { findLatestApk } from "../lib/release.js";

export default async function handler(req, res) {
  try {
    const apk = await findLatestApk();
    if (!apk) throw new Error("No APK release found");
    res.statusCode = 302;
    res.setHeader("Location", apk.url);
    // Vercel's edge keeps the answer for 5 minutes, so GitHub is asked rarely.
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=600, stale-while-revalidate=86400");
    res.end();
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ember</title><body style="font:17px/1.5 system-ui,sans-serif;background:#f6f3ec;color:#211e1b;padding:48px 24px;max-width:480px;margin:auto"><p>The download isn\'t available right now. Please try again in a minute.</p><p><a href="/" style="color:#a6502f">Back to Ember</a></p></body>');
  }
}
