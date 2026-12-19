// Group calls through Cloudflare's SFU (Cloudflare Realtime): each person sends their sound and
// video up once and pulls everyone else's, instead of one connection per pair of people. This
// function holds the app secret and passes each call's requests on to Cloudflare.
//
// Secrets (Supabase → Edge Functions → Secrets, or `supabase secrets set`):
//   CLOUDFLARE_SFU_APP_ID, CLOUDFLARE_SFU_APP_TOKEN
//       Cloudflare dashboard → Realtime → Serverless SFU → Create application. 1,000 GB a month free
//       (shared with the TURN relay).
//
// Body: { action: "status" }                         → { ready }
//       { action: "new" }                            → { sessionId, key }
//       { action: "tracks" | "renegotiate" | "close", sessionId, key, body } → Cloudflare's answer
// `key` proves the session was made for this person, so nobody else can change it. Pulling
// someone else's tracks names their session inside `body`, which Cloudflare allows by design.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function sign(secret: string, text: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(mac))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
}

const PATHS = {
  tracks: { method: "POST", path: "tracks/new" },
  renegotiate: { method: "PUT", path: "renegotiate" },
  close: { method: "PUT", path: "tracks/close" },
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  const userRes = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json({ error: "Please sign in." }, 401);
  const user = (await userRes.json()) as { id: string };

  const appId = Deno.env.get("CLOUDFLARE_SFU_APP_ID");
  const appToken = Deno.env.get("CLOUDFLARE_SFU_APP_TOKEN");
  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    sessionId?: string;
    key?: string;
    body?: unknown;
  };
  if (body.action === "status") return json({ ready: !!(appId && appToken) });
  if (!appId || !appToken) return json({ error: "Group calls aren't set up yet." }, 503);

  const base = `https://rtc.live.cloudflare.com/v1/apps/${appId}`;
  const headers = { Authorization: `Bearer ${appToken}`, "Content-Type": "application/json" };

  if (body.action === "new") {
    const res = await fetch(`${base}/sessions/new`, { method: "POST", headers });
    const data = (await res.json().catch(() => ({}))) as { sessionId?: string; errorDescription?: string };
    if (!res.ok || !data.sessionId) return json({ error: data.errorDescription ?? "Couldn't start the call." }, 502);
    return json({ sessionId: data.sessionId, key: await sign(appToken, `${user.id}:${data.sessionId}`) });
  }

  const route = PATHS[body.action as keyof typeof PATHS];
  if (!route || !body.sessionId || !/^[\w-]+$/.test(body.sessionId)) return json({ error: "Unknown request." }, 400);
  if (body.key !== (await sign(appToken, `${user.id}:${body.sessionId}`))) return json({ error: "Not your call." }, 403);

  const res = await fetch(`${base}/sessions/${body.sessionId}/${route.path}`, {
    method: route.method,
    headers,
    body: JSON.stringify(body.body ?? {}),
  });
  const text = await res.text();
  return new Response(text || "{}", {
    status: res.status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
});
