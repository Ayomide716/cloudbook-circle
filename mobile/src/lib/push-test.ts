/**
 * Admin > Tools > Push notifications: sends you a test alert through the same path as real ones
 * and says which step is broken, if one is. Uses the database's push_test and push_test_result
 * (supabase/migrations/20261020100000_push_test.sql), as the website's Admin test does.
 */
import { registerPush } from "./push";
import { supabase } from "./supabase";

export type PushTestStep = { ok: boolean; text: string };

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;

type Setup = { setup: boolean; config?: boolean; fcm: number; web: number; push_enabled: boolean; request?: number; function_url?: string };
type Answer = { status: number | null; body: string | null; error: string | null; timed_out: boolean | null };
type Kind = { devices: number; sent: number; configured: boolean; error: string };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function testPush(): Promise<{ ok: boolean; steps: PushTestStep[] }> {
  const steps: PushTestStep[] = [];
  const fail = (text: string) => {
    steps.push({ ok: false, text });
    return { ok: false, steps };
  };
  const pass = (text: string) => steps.push({ ok: true, text });

  // 1. This phone: allowed, and saved for your account (saving again is harmless).
  const reg = await registerPush();
  if (reg === "denied") return fail("Notifications aren't allowed for Ember. Turn them on in your phone's Settings > Apps > Ember > Notifications.");
  if (reg === "unsupported") return fail("This phone couldn't get a notification address from Firebase. Check the phone has Google Play services and try again.");
  pass("Notifications are allowed, and this phone is saved for your account.");

  // 2. The database: is push set up?
  const { data, error } = await rpc("push_test");
  if (error) return fail(/push_test/.test(error.message) ? "The push test isn't installed in the database. Run the push test SQL in Supabase." : `The database said: ${error.message}`);
  const setup = data as Setup;
  if (!setup.setup) return fail("Push was never set up in the database (the web push SQL hasn't been run).");
  if (!setup.config) return fail("The database doesn't know where send-push is (private.push_config is empty).");
  pass("The database knows where send-push is.");
  if (setup.fcm === 0) return fail("No phone is saved for your account. Turn notifications off and on again in Settings.");
  if (!setup.push_enabled) return fail("Notifications are paused for your account. Turn them on in Settings > Notifications.");

  // 3. send-push's answer.
  let answer: Answer | null = null;
  for (let i = 0; i < 10 && !answer; i++) {
    await wait(1000);
    const res = await rpc("push_test_result", { _request: setup.request });
    answer = (res.data as Answer | null) ?? null;
  }
  const where = setup.function_url ?? "send-push";
  if (!answer) return fail(`send-push didn't answer within 10 seconds. Check the address in private.push_config (${where}).`);
  if (answer.timed_out || answer.error) return fail(`Couldn't reach send-push at ${where}: ${answer.error ?? "timed out"}.`);
  const body = answer.body ?? "";
  if (answer.status === 404) return fail("send-push isn't deployed (Supabase answered 404).");
  if (answer.status === 401) return fail("send-push refused the database: turn off \"Enforce JWT verification\" on send-push.");
  if (answer.status === 403) return fail("send-push refused the database's secret: PUSH_WEBHOOK_SECRET must match the secret in private.push_config.");
  if (answer.status !== 200) {
    if (/No push keys/.test(body)) return fail("send-push has no keys: add the FCM_SERVICE_ACCOUNT secret in Edge Functions > Secrets.");
    return fail(`send-push answered ${answer.status}: ${body.slice(0, 200)}`);
  }
  pass("send-push answered.");
  let result: { sent?: number; removed?: number; fcm?: Kind; web?: Kind } = {};
  try {
    result = JSON.parse(body);
  } catch {
    /* handled below */
  }
  if (!result.fcm) return fail("send-push is an older version. Paste the newest send-push code into Supabase and deploy it.");
  if (!result.fcm.configured) return fail("send-push has no Firebase key: add the FCM_SERVICE_ACCOUNT secret (the whole service account JSON), then test again.");
  if (result.fcm.sent === 0) {
    if (result.removed) return fail("Firebase says this phone's registration is gone. Turn notifications off and on again in Settings, then test again.");
    return fail(`Firebase didn't deliver to your phones. ${result.fcm.error || "Check send-push's Logs in Supabase."}`);
  }
  pass(`Firebase took it for ${result.fcm.sent} of your ${result.fcm.devices === 1 ? "phone" : `${result.fcm.devices} phones`}. It should arrive in a few seconds.`);
  return { ok: true, steps };
}
