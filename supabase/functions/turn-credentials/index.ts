// Hands the TURN relay login to signed-in users when they start a call, so the
// password lives in the project's secrets instead of the website's code.
//
// Secrets (Supabase → Edge Functions → Secrets, or `supabase secrets set`):
//   CLOUDFLARE_TURN_KEY_ID, CLOUDFLARE_TURN_KEY_TOKEN   Cloudflare's relay (first choice):
//       Cloudflare dashboard → Realtime → TURN Server → Create. 1,000 GB a month free.
//   TURN_USERNAME, TURN_CREDENTIAL   Metered's relay, used when Cloudflare isn't set or fails
//   TURN_URLS                        optional, comma-separated; defaults to Metered's global relay

const DEFAULT_TURN_URLS = [
  "turn:global.relay.metered.ca:80",
  "turn:global.relay.metered.ca:80?transport=tcp",
  "turn:global.relay.metered.ca:443",
  "turns:global.relay.metered.ca:443?transport=tcp",
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const jsonResponse = (body: unknown, status: number, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extra },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Only signed-in users get the relay login (relay traffic is billed).
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return jsonResponse({ error: "Please sign in." }, 401);
  const userRes = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return jsonResponse({ error: "Please sign in." }, 401);

  // Cloudflare first: a short-lived login (a day) made fresh for this person.
  const cfId = Deno.env.get("CLOUDFLARE_TURN_KEY_ID");
  const cfToken = Deno.env.get("CLOUDFLARE_TURN_KEY_TOKEN");
  if (cfId && cfToken) {
    try {
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${cfId}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 86400 }),
      });
      if (res.ok) {
        const data = (await res.json()) as { iceServers?: { urls: string | string[]; username?: string; credential?: string }[] };
        // Browsers refuse port 53, so those addresses are left out (they'd only slow the call down).
        const iceServers = (data.iceServers ?? [])
          .map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => !/:53(\?|$)/.test(u)) }))
          .filter((s) => s.urls.length);
        if (iceServers.length) return jsonResponse({ iceServers }, 200, { "Cache-Control": "private, no-store" });
      }
    } catch {
      // Falls through to Metered.
    }
  }

  const username = Deno.env.get("TURN_USERNAME");
  const credential = Deno.env.get("TURN_CREDENTIAL");
  // Not configured: the app falls back to direct connections only.
  if (!username || !credential) return jsonResponse({ iceServers: [] }, 200);

  const urls = Deno.env.get("TURN_URLS")?.split(",").map((u) => u.trim()).filter(Boolean) ?? DEFAULT_TURN_URLS;
  return jsonResponse(
    {
      iceServers: [
        { urls: "stun:stun.relay.metered.ca:80" },
        { urls, username, credential },
      ],
    },
    200,
    // Never cache a credential in a shared cache.
    { "Cache-Control": "private, no-store" }
  );
});
