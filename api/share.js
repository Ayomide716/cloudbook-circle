// Link previews for WhatsApp, X, Telegram and other apps: when they fetch a link to a public post,
// a reel or a Watch video, the page they get names the author and shows the words and the picture,
// instead of the plain "Ember" card. Only those apps' preview fetchers are sent here (vercel.json
// matches their user agents); people opening the link get the normal site as before.
// The database's share_preview function only answers for public posts, reels and Watch videos.

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Puts `value` into the content of the <meta> with this property or name. */
function setMeta(html, attr, key, value) {
  const re = new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`, "i");
  return html.replace(re, (_, a, b) => a + esc(value) + b);
}

export default async function handler(req, res) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const origin = `https://${host}`;
  const { kind, id } = req.query ?? {};
  let html;
  try {
    html = await (await fetch(`${origin}/index.html`)).text();
  } catch {
    res.status(502).send("");
    return;
  }

  const send = (page) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=86400");
    res.status(200).send(page);
  };

  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !["post", "reel", "watch"].includes(kind) || !ID.test(String(id ?? ""))) return send(html);

  let found = null;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/share_preview`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ _kind: kind, _id: id }),
    });
    if (r.ok) found = (await r.json())[0] ?? null;
  } catch {
    // The plain card, as before.
  }
  if (!found) return send(html);

  const path = kind === "post" ? `/post/${id}` : kind === "reel" ? `/reels/${id}` : `/watch?v=${id}`;
  const title = found.title || "Ember";
  const description = found.description || (kind === "post" ? "See it on Ember." : "Watch it on Ember.");
  let page = html.replace(/<title>[^<]*<\/title>/i, `<title>${esc(title)}</title>`);
  page = setMeta(page, "property", "og:title", title);
  page = setMeta(page, "property", "og:description", description);
  page = setMeta(page, "property", "og:url", origin + path);
  page = setMeta(page, "property", "og:type", kind === "post" ? "article" : "video.other");
  page = setMeta(page, "name", "twitter:title", title);
  page = setMeta(page, "name", "twitter:description", description);
  // Without the "#s=…" note Ember adds to a photo's address (the size it was saved at).
  const image = String(found.image ?? "").split("#")[0];
  if (/^https:\/\//i.test(image)) {
    page = setMeta(page, "property", "og:image", image);
    page = setMeta(page, "name", "twitter:image", image);
  }
  send(page);
}
