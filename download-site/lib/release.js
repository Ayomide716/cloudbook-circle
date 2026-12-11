// Finds the newest Ember APK on the repo's GitHub Releases.
// The native app's releases (tags "native-v…") win; until the first one exists,
// the newest "android-v…" release (the older app) is used, so the button always works.
// It asks GitHub's API first. If the API refuses (it allows 60 calls an hour per address
// without a token), it reads the public releases feed and assets page instead.
const REPO = process.env.APK_REPO || "Ayomide716/cloudbook-circle";
const PREFIXES = (process.env.APK_TAG_PREFIXES || "native-v,android-v")
  .split(",").map((p) => p.trim()).filter(Boolean);
const UA = { "User-Agent": "ember-download-site" };

async function fromApi() {
  const headers = { ...UA, Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=50`, { headers });
  if (!res.ok) throw new Error(`GitHub API answered ${res.status}`);
  const releases = (await res.json())
    .filter((r) => !r.draft && !r.prerelease)
    .sort((a, b) => new Date(b.published_at) - new Date(a.published_at));
  for (const prefix of PREFIXES) {
    for (const r of releases) {
      if (!r.tag_name.startsWith(prefix)) continue;
      const apk = r.assets.find((a) => a.name.toLowerCase().endsWith(".apk"));
      if (!apk) continue;
      return { version: r.tag_name.slice(prefix.length), tag: r.tag_name, bytes: apk.size, published: r.published_at, url: apk.browser_download_url };
    }
  }
  return null;
}

async function fromFeed() {
  const feed = await fetch(`https://github.com/${REPO}/releases.atom`, { headers: UA });
  if (!feed.ok) throw new Error(`Releases feed answered ${feed.status}`);
  const xml = await feed.text();
  // Newest first, as the feed lists them.
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const tag = (m[1].match(/\/releases\/tag\/([^"<\s]+)/) || [])[1];
    const updated = (m[1].match(/<updated>([^<]+)<\/updated>/) || [])[1];
    return tag ? { tag: decodeURIComponent(tag), updated } : null;
  }).filter(Boolean);
  for (const prefix of PREFIXES) {
    for (const e of entries) {
      if (!e.tag.startsWith(prefix)) continue;
      const page = await fetch(`https://github.com/${REPO}/releases/expanded_assets/${encodeURIComponent(e.tag)}`, { headers: UA });
      if (!page.ok) continue;
      const html = await page.text();
      const href = (html.match(/href="([^"]+\/releases\/download\/[^"]+\.apk)"/i) || [])[1];
      if (!href) continue;
      const mb = (html.match(/([\d.]+)\s*MB/) || [])[1];
      return { version: e.tag.slice(prefix.length), tag: e.tag, bytes: mb ? Math.round(parseFloat(mb) * 1048576) : null, published: e.updated || null, url: new URL(href, "https://github.com").toString() };
    }
  }
  return null;
}

async function findLatestApk() {
  try {
    const apk = await fromApi();
    if (apk) return apk;
  } catch (err) {
    console.warn(err.message);
  }
  return fromFeed();
}

module.exports = { findLatestApk };
