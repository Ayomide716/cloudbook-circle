// Starts a card payment for one of your ads through Flutterwave and hands back its payment page.
// The amount is the ad's own price from the database (worked out by the server when the ad was
// saved), never a number from the app. The ad is marked paid only by flutterwave-webhook, after
// it has checked the payment with Flutterwave; a confirmed card or transfer payment through
// Flutterwave starts the ad straight away.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   FLW_SECRET_KEY   Flutterwave → Settings → API keys → Secret key (live, not test)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are there already.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// After paying, Flutterwave sends the browser to flutterwave-webhook's return address: it checks
// the payment with Flutterwave and hands straight back to the Ember app (ember://pay-return), so
// the payment window closes into the app instead of landing on Ember's website.
const returnUrl = (base: string, adId: string) => `${base}/functions/v1/flutterwave-webhook?back=${adId}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const secret = Deno.env.get("FLW_SECRET_KEY");
  if (!secret) return json({ error: "Card payments aren't set up yet." }, 503);

  // Who's asking.
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  const userRes = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json({ error: "Please sign in." }, 401);
  const user = (await userRes.json()) as { id: string; email?: string };

  let adId = "";
  let checkOnly = false;
  try {
    const body = (await req.json()) as { ad_id?: unknown; check?: unknown };
    adId = String(body.ad_id ?? "");
    checkOnly = body.check === true;
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  if (!UUID_RE.test(adId)) return json({ error: "Bad request" }, 400);

  // The ad, read with the server's own key: it must be yours, unpaid, with a price.
  const db = (path: string, init: RequestInit = {}) =>
    fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
  const adRes = await db(`ads?id=eq.${adId}&select=id,owner_id,headline,price,status,paid_at,admin_free,payment_ref`);
  const [ad] = (await adRes.json()) as {
    id: string;
    owner_id: string;
    headline: string;
    price: number;
    status: string;
    paid_at: string | null;
    admin_free: boolean;
    payment_ref: string | null;
  }[];
  if (!ad || ad.owner_id !== user.id) return json({ error: "Ad not found" }, 404);

  // Back from Flutterwave's page: ask Flutterwave about the last payment started for this ad, in
  // case its webhook hasn't arrived (or was never set up). Marked paid only if Flutterwave says
  // it succeeded, in naira, for at least the ad's price.
  if (checkOnly) {
    if (ad.paid_at) return json({ paid: true });
    if (!ad.payment_ref) return json({ paid: false });
    const v = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(ad.payment_ref)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const tx = (await v.json().catch(() => null)) as {
      status?: string;
      data?: { status?: string; currency?: string; amount?: number; tx_ref?: string };
    } | null;
    const d = tx?.data;
    const good = v.ok && tx?.status === "success" && d?.status === "successful" && d.currency === "NGN" && d.tx_ref === ad.payment_ref && Number(d.amount ?? 0) >= ad.price;
    if (!good) return json({ paid: false, state: d?.status ?? null });
    await db(`ads?id=eq.${ad.id}&paid_at=is.null`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ paid_at: new Date().toISOString(), payment_method: "card", // Paid through Flutterwave and confirmed with Flutterwave: it runs straight away (only bank
      // transfers to Ember's own account wait for an admin to check the money arrived).
      status: ad.status === "pending_payment" || ad.status === "in_review" ? "active" : ad.status,
      reviewed_at: new Date().toISOString() }),
    });
    return json({ paid: true });
  }

  if (ad.admin_free || ad.paid_at || ad.status !== "pending_payment") return json({ error: "This ad doesn't need paying for." }, 409);
  if (!Number.isInteger(ad.price) || ad.price < 100) return json({ error: "This ad has no price yet." }, 409);

  const txRef = `ember-ad-${ad.id}-${Date.now()}`;
  const fw = await fetch("https://api.flutterwave.com/v3/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      tx_ref: txRef,
      amount: ad.price,
      currency: "NGN",
      redirect_url: returnUrl(url, ad.id),
      customer: { email: user.email ?? `${user.id}@users.ember.app` },
      customizations: { title: "Ember ad", description: ad.headline.slice(0, 80) },
      meta: { ad_id: ad.id },
    }),
  });
  const out = (await fw.json().catch(() => null)) as { status?: string; message?: string; data?: { link?: string } } | null;
  const link = out?.data?.link;
  if (!fw.ok || out?.status !== "success" || !link) {
    // Flutterwave's own reason (for example a key mix-up or an account not yet live), so it can be fixed.
    console.error("Flutterwave /payments failed", fw.status, out?.message);
    return json({ error: `Flutterwave said: ${String(out?.message ?? `error ${fw.status}`).slice(0, 160)}` }, 502);
  }

  // Remember which payment belongs to this ad, so the webhook can match it.
  await db(`ads?id=eq.${ad.id}`, { method: "PATCH", body: JSON.stringify({ payment_ref: txRef }), headers: { Prefer: "return=minimal" } });
  return json({ link });
});
