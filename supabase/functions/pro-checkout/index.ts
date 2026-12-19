// Ember Pro (no ads): starts a card payment through Flutterwave for a month or a year, and checks
// one when you come back from Flutterwave's page. The price is read from ad_settings on the
// server (set in Admin), never taken from the app. Pro is given only after Flutterwave itself
// confirms a successful naira payment of at least that price (here, or in flutterwave-webhook).
//
// Secrets (Supabase → Edge Functions → Secrets): FLW_SECRET_KEY, already set for ad payments.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are there already.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const secret = Deno.env.get("FLW_SECRET_KEY");
  if (!secret) return json({ error: "Card payments aren't set up yet." }, 503);

  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in." }, 401);
  const userRes = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return json({ error: "Please sign in." }, 401);
  const user = (await userRes.json()) as { id: string; email?: string };

  let plan = "";
  let check = "";
  try {
    const body = (await req.json()) as { plan?: unknown; check?: unknown };
    plan = String(body.plan ?? "");
    check = String(body.check ?? "");
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  const db = (path: string, init: RequestInit = {}) =>
    fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });

  // Back from Flutterwave's page: check the last payment started, in case the webhook hasn't come.
  if (check) {
    if (!UUID_RE.test(check)) return json({ error: "Bad request" }, 400);
    const [pay] = (await (await db(`pro_payments?id=eq.${check}&select=id,user_id,amount,tx_ref,paid_at`)).json()) as {
      id: string;
      user_id: string;
      amount: number;
      tx_ref: string | null;
      paid_at: string | null;
    }[];
    if (!pay || pay.user_id !== user.id) return json({ error: "Payment not found" }, 404);
    if (pay.paid_at) return json({ paid: true });
    if (!pay.tx_ref) return json({ paid: false });
    const v = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(pay.tx_ref)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const tx = (await v.json().catch(() => null)) as {
      status?: string;
      data?: { status?: string; currency?: string; amount?: number; tx_ref?: string };
    } | null;
    const d = tx?.data;
    const good = v.ok && tx?.status === "success" && d?.status === "successful" && d.currency === "NGN" && d.tx_ref === pay.tx_ref;
    if (!good) return json({ paid: false, state: d?.status ?? null });
    await db("rpc/grant_pro", { method: "POST", body: JSON.stringify({ _payment: pay.id, _amount: Number(d.amount ?? 0), _ref: pay.tx_ref }) });
    const [again] = (await (await db(`pro_payments?id=eq.${pay.id}&select=paid_at`)).json()) as { paid_at: string | null }[];
    return json({ paid: !!again?.paid_at });
  }

  if (plan !== "month" && plan !== "year") return json({ error: "Bad request" }, 400);
  const [settings] = (await (await db("ad_settings?id=eq.1&select=pro_month_price,pro_year_price,card_payments")).json()) as {
    pro_month_price: number | null;
    pro_year_price: number | null;
    card_payments: boolean;
  }[];
  const price = plan === "year" ? settings?.pro_year_price : settings?.pro_month_price;
  if (!price || !Number.isInteger(price) || price < 100) return json({ error: "Ember Pro isn't on sale yet." }, 409);

  const made = await db("pro_payments", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ user_id: user.id, plan, amount: price }),
  });
  const [pay] = (await made.json().catch(() => [])) as { id: string }[];
  if (!made.ok || !pay?.id) return json({ error: "Couldn't start the payment. Please try again." }, 500);

  const txRef = `ember-pro-${pay.id}-${Date.now()}`;
  const fw = await fetch("https://api.flutterwave.com/v3/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      tx_ref: txRef,
      amount: price,
      currency: "NGN",
      redirect_url: `${url}/functions/v1/flutterwave-webhook?pro=${pay.id}`,
      customer: { email: user.email ?? `${user.id}@users.ember.app` },
      customizations: { title: "Ember Pro", description: plan === "year" ? "One year of Ember with no ads" : "One month of Ember with no ads" },
      meta: { pro_payment_id: pay.id },
    }),
  });
  const out = (await fw.json().catch(() => null)) as { status?: string; message?: string; data?: { link?: string } } | null;
  const link = out?.data?.link;
  if (!fw.ok || out?.status !== "success" || !link) {
    console.error("Flutterwave /payments failed", fw.status, out?.message);
    return json({ error: `Flutterwave said: ${String(out?.message ?? `error ${fw.status}`).slice(0, 160)}` }, 502);
  }
  await db(`pro_payments?id=eq.${pay.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tx_ref: txRef }) });
  return json({ link, payment: pay.id });
});
