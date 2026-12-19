// Flutterwave tells Ember here when a payment goes through. Nothing in the message is trusted on
// its own: the secret word in its verif-hash header must match FLW_WEBHOOK_HASH, and the payment
// is then looked up again with Flutterwave's own API. Only a successful payment in naira, of at
// least the ad's price, for a payment started for this ad, marks the ad paid, and it starts
// running at once (only bank transfers to Ember's own account wait for an admin).
//
// Deploy with "Verify JWT" off (Flutterwave doesn't sign in): supabase functions deploy
// flutterwave-webhook --no-verify-jwt
//
// Secrets (Supabase → Edge Functions → Secrets):
//   FLW_SECRET_KEY     Flutterwave → Settings → API keys → Secret key (live)
//   FLW_WEBHOOK_HASH   the secret word you type in Flutterwave → Settings → Webhooks → Secret hash

const ok = (status = 200) => new Response(null, { status });

/** Compares two strings in the same time whatever they hold. */
function same(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The Ember app's own address for "back from paying": the app closes the payment window there.
const APP_RETURN = "ember://pay-return";

/**
 * Checks one payment with Flutterwave itself and, if it really succeeded in naira for at least
 * the ad's price, marks that ad paid. Used by the webhook and by the return from the payment page.
 */
async function settle(secret: string, id: string | number, ref: string): Promise<void> {
  if (/^ember-pro-[0-9a-f-]{36}-\d+$/i.test(ref)) return settlePro(secret, id, ref);
  if (!/^ember-ad-[0-9a-f-]{36}-\d+$/i.test(ref)) return;
  const check = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(id))}/verify`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const tx = (await check.json().catch(() => null)) as {
    status?: string;
    data?: { status?: string; currency?: string; amount?: number; tx_ref?: string };
  } | null;
  const d = tx?.data;
  if (!check.ok || tx?.status !== "success" || d?.status !== "successful" || d.currency !== "NGN" || d.tx_ref !== ref) return;

  const adId = ref.slice("ember-ad-".length, "ember-ad-".length + 36);
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = (path: string, init: RequestInit = {}) =>
    fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
  const [ad] = (await (await db(`ads?id=eq.${adId}&select=id,price,paid_at,status`)).json()) as {
    id: string;
    price: number;
    paid_at: string | null;
    status: string;
  }[];
  // Any payment started for this ad counts (tapping Pay twice makes a new one each time); the
  // amount and currency were just checked with Flutterwave itself.
  if (!ad || ad.paid_at) return;
  if (Number(d.amount ?? 0) < ad.price) return;
  await db(`ads?id=eq.${ad.id}&paid_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      paid_at: new Date().toISOString(),
      payment_method: "card",
      payment_ref: ref,
      // Paid through Flutterwave and confirmed with Flutterwave: it runs straight away (only bank
      // transfers to Ember's own account wait for an admin to check the money arrived).
      status: ad.status === "pending_payment" || ad.status === "in_review" ? "active" : ad.status,
      reviewed_at: new Date().toISOString(),
    }),
  });
}

/**
 * Ember Pro: checks the payment with Flutterwave itself, then grant_pro (in the database) adds the
 * month or year, only if the amount covers that payment's price and it wasn't counted before.
 */
async function settlePro(secret: string, id: string | number, ref: string): Promise<void> {
  const check = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(id))}/verify`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const tx = (await check.json().catch(() => null)) as {
    status?: string;
    data?: { status?: string; currency?: string; amount?: number; tx_ref?: string };
  } | null;
  const d = tx?.data;
  if (!check.ok || tx?.status !== "success" || d?.status !== "successful" || d.currency !== "NGN" || d.tx_ref !== ref) return;
  const payment = ref.slice("ember-pro-".length, "ember-pro-".length + 36);
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  await fetch(`${url}/rest/v1/rpc/grant_pro`, {
    method: "POST",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
    body: JSON.stringify({ _payment: payment, _amount: Number(d.amount ?? 0), _ref: ref }),
  });
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("FLW_SECRET_KEY");

  // Back from Flutterwave's payment page (?back=<ad>&status=…&tx_ref=…&transaction_id=…):
  // check the payment now, then hand straight back to the app.
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    const pro = q.get("pro") ?? "";
    if (UUID_RE.test(pro)) {
      const id = q.get("transaction_id");
      const ref = q.get("tx_ref") ?? "";
      if (secret && id && /^\d+$/.test(id) && ref.startsWith(`ember-pro-${pro}-`)) await settlePro(secret, id, ref).catch(() => {});
      const status = (q.get("status") ?? "").replace(/[^a-z_]/gi, "").slice(0, 20);
      return new Response(null, { status: 302, headers: { Location: `${APP_RETURN}?pro=${pro}&status=${status}` } });
    }
    const back = q.get("back") ?? "";
    if (!UUID_RE.test(back)) return ok(404);
    const id = q.get("transaction_id");
    const ref = q.get("tx_ref") ?? "";
    if (secret && id && /^\d+$/.test(id) && ref.startsWith(`ember-ad-${back}-`)) await settle(secret, id, ref).catch(() => {});
    const status = (q.get("status") ?? "").replace(/[^a-z_]/gi, "").slice(0, 20);
    return new Response(null, { status: 302, headers: { Location: `${APP_RETURN}?ad=${back}&status=${status}` } });
  }

  if (req.method !== "POST") return ok(405);
  const hash = Deno.env.get("FLW_WEBHOOK_HASH");
  if (!hash || !secret) {
    console.error("flutterwave-webhook: secrets missing", { hash: !!hash, secret: !!secret });
    return ok(503);
  }
  const given = req.headers.get("verif-hash") ?? "";
  if (!same(given, hash)) {
    console.error("flutterwave-webhook: verif-hash didn't match the FLW_WEBHOOK_HASH secret");
    return ok(401);
  }

  // Flutterwave sends { event, data: { id, tx_ref } }; accounts on its older webhook format send
  // the payment itself ({ id, txRef }). Both are read.
  let event: { event?: string; data?: { id?: number; tx_ref?: string }; id?: number; txRef?: string; tx_ref?: string } | null = null;
  try {
    event = await req.json();
  } catch {
    return ok(400);
  }
  const id = event?.data?.id ?? event?.id;
  const ref = event?.data?.tx_ref ?? event?.tx_ref ?? event?.txRef ?? "";
  if (!id) return ok(200);
  await settle(secret, id, ref);
  return ok(200);
});
