// Flutterwave tells Ember here when a payment goes through. Nothing in the message is trusted on
// its own: the secret word in its verif-hash header must match FLW_WEBHOOK_HASH, and the payment
// is then looked up again with Flutterwave's own API. Only a successful payment in naira, of at
// least the ad's price, for the payment this ad started, marks the ad paid (it then waits for an
// admin to approve it).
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

Deno.serve(async (req) => {
  if (req.method !== "POST") return ok(405);
  const hash = Deno.env.get("FLW_WEBHOOK_HASH");
  const secret = Deno.env.get("FLW_SECRET_KEY");
  if (!hash || !secret) return ok(503);
  const given = req.headers.get("verif-hash") ?? "";
  if (!same(given, hash)) return ok(401);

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
  if (!id || !/^ember-ad-[0-9a-f-]{36}-\d+$/i.test(ref)) return ok(200); // Not an Ember ad payment.

  // Ask Flutterwave what really happened.
  const check = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(id))}/verify`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const tx = (await check.json().catch(() => null)) as {
    status?: string;
    data?: { status?: string; currency?: string; amount?: number; charged_amount?: number; tx_ref?: string };
  } | null;
  const d = tx?.data;
  if (!check.ok || tx?.status !== "success" || d?.status !== "successful" || d.currency !== "NGN" || d.tx_ref !== ref) return ok(200);

  const adId = ref.slice("ember-ad-".length, "ember-ad-".length + 36);
  const url = Deno.env.get("SUPABASE_URL")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = (path: string, init: RequestInit = {}) =>
    fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
  const [ad] = (await (await db(`ads?id=eq.${adId}&select=id,price,paid_at,payment_ref,status`)).json()) as {
    id: string;
    price: number;
    paid_at: string | null;
    payment_ref: string | null;
    status: string;
  }[];
  // Any payment started for this ad counts (tapping Pay twice makes a new one each time); the
  // amount and currency were just checked with Flutterwave itself.
  if (!ad || ad.paid_at) return ok(200);
  if (Number(d.amount ?? 0) < ad.price) return ok(200);

  await db(`ads?id=eq.${ad.id}&paid_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      paid_at: new Date().toISOString(),
      payment_method: "card",
      payment_ref: ref,
      status: ad.status === "pending_payment" ? "in_review" : ad.status,
    }),
  });
  return ok(200);
});
