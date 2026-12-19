/**
 * Admin tools that used to open the website, now run in the app: the photo storage test
 * (Cloudflare R2) and moving old media from Supabase Storage to R2.
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius } from "@/theme/tokens";
import { testPush } from "@/lib/push-test";

type Step = { ok: boolean; text: string };

const r2Failure = (status: number) =>
  status === 403
    ? "Cloudflare refused the key (403). Check R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and that the token has Object Read & Write on this bucket."
    : status === 404
      ? "Cloudflare couldn't find the bucket (404). Check R2_BUCKET and R2_ACCOUNT_ID."
      : status === 0
        ? "The phone couldn't reach Cloudflare. Check your connection and R2_ACCOUNT_ID."
        : `Cloudflare answered ${status}.`;

/** The same checks as the web's Photo storage test, step by step. */
async function testStorage(): Promise<Step[]> {
  const steps: Step[] = [];
  const { data, error } = await supabase.functions.invoke<{
    server: { ok: boolean; status: number; code?: string };
    bucket: string;
    uploadUrl: string;
    headers: Record<string, string>;
    publicUrl: string;
  }>("media-upload", { body: { check: true } });
  if (error || !data?.server) {
    const ctx = (error as { context?: Response } | null)?.context;
    let detail = "";
    try {
      const body = await ctx?.json();
      if (body?.missing?.length) detail += ` Missing secrets: ${body.missing.join(", ")}.`;
      if (body?.bad?.length) detail += ` These don't look right: ${body.bad.join(", ")}.`;
    } catch {
      // No details.
    }
    const status = ctx?.status;
    steps.push({
      ok: false,
      text:
        status === 503
          ? `R2 isn't set up.${detail}`
          : status === 404
            ? "The media-upload function isn't deployed."
            : `The media-upload function failed (${status ?? "no answer"}). If it's old, deploy the latest version.`,
    });
    return steps;
  }
  steps.push({ ok: true, text: "media-upload function and secrets found." });
  const { server } = data;
  steps.push(
    server.ok
      ? { ok: true, text: `The R2 key works (wrote a test file to "${data.bucket}").` }
      : { ok: false, text: `${r2Failure(server.status)}${server.code ? ` (${server.code})` : ""}` }
  );
  if (!server.ok) return steps;
  try {
    const res = await fetch(data.uploadUrl, { method: "PUT", headers: { "Content-Type": "text/plain", ...data.headers }, body: "ok" });
    steps.push(res.ok ? { ok: true, text: "Uploading from this phone works." } : { ok: false, text: r2Failure(res.status) });
    if (!res.ok) return steps;
  } catch {
    steps.push({ ok: false, text: r2Failure(0) });
    return steps;
  }
  try {
    const res = await fetch(`${data.publicUrl}?t=${Date.now()}`, { headers: { "Cache-Control": "no-cache" } });
    steps.push(
      res.ok
        ? { ok: true, text: "Files open from R2_PUBLIC_URL." }
        : { ok: false, text: `R2_PUBLIC_URL answered ${res.status}: check it's the bucket's public address and public access is on.` }
    );
  } catch {
    steps.push({ ok: false, text: "Couldn't open a file from R2_PUBLIC_URL: check the address and that public access is on." });
  }
  return steps;
}

export function StorageTestCard() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const run = async () => {
    setBusy(true);
    setSteps(null);
    try {
      setSteps(await testStorage());
    } catch {
      setSteps([{ ok: false, text: "The test couldn't run. Check your connection." }]);
    }
    setBusy(false);
  };
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="name" style={{ fontSize: 15 }}>
            Photo storage
          </Text>
          <Text variant="second" tone="muted">
            Checks that photos and videos upload to Cloudflare R2.
          </Text>
        </View>
        <Button label="Test" variant="soft" loading={busy} onPress={run} />
      </View>
      {steps && (
        <View style={{ gap: 6, marginTop: 10 }}>
          {steps.map((s, i) => (
            <View key={i} style={styles.step}>
              <Icon name={s.ok ? "CheckCircle" : "XCircle"} size={16} color={s.ok ? colors.primary : colors.destructive} />
              <Text variant="second" style={{ flex: 1 }}>
                {s.text}
              </Text>
            </View>
          ))}
          {steps.every((s) => s.ok) && (
            <Text variant="second" style={{ fontFamily: "Figtree-SemiBold" }}>
              All good: new uploads go to Cloudflare R2.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

/** Sends you a test notification and says which step fails, if one does (lib/push-test). */
export function PushTestCard() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const run = async () => {
    setBusy(true);
    setSteps(null);
    try {
      setSteps((await testPush()).steps);
    } catch {
      setSteps([{ ok: false, text: "The test couldn't run. Check your connection." }]);
    }
    setBusy(false);
  };
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="name" style={{ fontSize: 15 }}>
            Push notifications
          </Text>
          <Text variant="second" tone="muted">
            Sends a test notification to you, on this phone.
          </Text>
        </View>
        <Button label="Test" variant="soft" loading={busy} onPress={run} />
      </View>
      {steps && (
        <View style={{ gap: 6, marginTop: 10 }}>
          {steps.map((s, i) => (
            <View key={i} style={styles.step}>
              <Icon name={s.ok ? "CheckCircle" : "XCircle"} size={16} color={s.ok ? colors.primary : colors.destructive} />
              <Text variant="second" style={{ flex: 1 }}>
                {s.text}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const CHECKED: { table: "posts" | "profiles" | "reels" | "stories"; columns: string[] }[] = [
  { table: "posts", columns: ["image_url", "video_url"] },
  { table: "profiles", columns: ["avatar_url", "cover_url"] },
  { table: "reels", columns: ["video_url", "thumbnail_url"] },
  { table: "stories", columns: ["media_url"] },
];

async function countOnSupabase(): Promise<number | null> {
  const counts = await Promise.all(
    CHECKED.map(async ({ table, columns }) => {
      const { count, error } = await supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .or(columns.map((c) => `${c}.like.*/storage/v1/object/public/*`).join(","));
      return error ? null : (count ?? 0);
    })
  );
  return counts.some((c) => c === null) ? null : counts.reduce<number>((a, c) => a + (c ?? 0), 0);
}

/** Moves photos and videos from before Cloudflare R2 out of Supabase Storage, in batches. */
export function MoveMediaCard() {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    countOnSupabase().then(setLeft).catch(() => setLeft(null));
  }, []);
  const run = async () => {
    setBusy(true);
    let total = 0;
    const skip: string[] = [];
    try {
      for (;;) {
        setStatus(`Moving… ${total} moved so far. Keep this screen open.`);
        const { data, error } = await supabase.functions.invoke<{ moved: number; failed: { url: string; reason: string }[]; remaining: number }>(
          "media-upload",
          { body: { migrate: true, skip } }
        );
        if (error || !data) throw new Error("The media-upload function failed. Make sure the latest version is deployed.");
        total += data.moved;
        skip.push(...data.failed.map((f) => f.url));
        if (data.remaining - data.failed.length <= 0 || (data.moved === 0 && data.failed.length === 0)) {
          setStatus(`Done: ${total} moved.${skip.length ? ` ${skip.length} couldn't be moved and still load from Supabase.` : ""}`);
          break;
        }
      }
    } catch (e) {
      setStatus(`${(e as Error).message} (${total} moved; tap again to carry on)`);
    }
    setBusy(false);
    countOnSupabase().then(setLeft).catch(() => setLeft(null));
  };
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="name" style={{ fontSize: 15 }}>
            Move old media to Cloudflare
          </Text>
          <Text variant="second" tone="muted">
            {left === null ? "Photos and videos from before the switch still load from Supabase." : left === 0 ? "Nothing left on Supabase Storage." : `${left} posts, profiles, reels or stories still load from Supabase.`}
          </Text>
        </View>
        <Button label="Move" variant="soft" loading={busy} disabled={left === 0} onPress={run} />
      </View>
      {!!status && (
        <Text variant="second" style={{ marginTop: 10 }}>
          {status}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 14, marginTop: 10 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  step: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
});
