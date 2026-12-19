/**
 * Ember Pro: Ember with no ads, for a month or a year, paid by card through Flutterwave. The
 * server (pro-checkout and flutterwave-webhook) checks every payment with Flutterwave before Pro
 * starts; the app only reads your own Pro row. Prices are set by an admin (Admin, Ads, Settings).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { SUPPORT_EMAIL } from "./links";
import { supabase } from "./supabase";

export type ProPlan = "month" | "year";

/** When your Pro ends, or null when you don't have it. Quietly null until update 31's SQL is in. */
export function usePro(me: string | null) {
  return useQuery({
    queryKey: ["pro", me],
    enabled: !!me,
    staleTime: 60_000,
    queryFn: async (): Promise<Date | null> => {
      const { data, error } = await supabase
        .from("pro_members" as never)
        .select("until")
        .eq("user_id", me!)
        .maybeSingle();
      if (error || !data) return null;
      const until = new Date((data as { until: string }).until);
      return until.getTime() > Date.now() ? until : null;
    },
  });
}

export function useRefreshPro() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["pro"] });
    qc.invalidateQueries({ queryKey: ["ads-for-me"] });
  };
}

async function problem(error: unknown): Promise<string> {
  const res = (error as { context?: Response } | null)?.context;
  let said: string | null = null;
  try {
    said = res && typeof res.json === "function" ? (((await res.clone().json()) as { error?: string }).error ?? null) : null;
  } catch {
    said = null;
  }
  const code = res && typeof res.status === "number" ? res.status : 0;
  if (said) return `${said} If you were charged, email ${SUPPORT_EMAIL}.`;
  if (code === 404) return "Ember Pro isn't available yet. Please try again later.";
  if (code === 401) return "Please sign in again, then try.";
  return `Couldn't start the payment${code ? ` (error ${code})` : ""}. Please try again.`;
}

/** Checks a Pro payment with Ember's server after coming back from Flutterwave's page. */
export async function checkPro(payment: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    const { data } = await supabase.functions.invoke("pro-checkout", { body: { check: payment } });
    if ((data as { paid?: boolean } | null)?.paid) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

/** Opens Flutterwave's page for the plan; true once the payment is confirmed. */
export async function buyPro(plan: ProPlan): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("pro-checkout", { body: { plan } });
  if (error) throw new Error(await problem(error));
  const out = data as { link?: string; payment?: string } | null;
  if (!out?.link || !out.payment || !/^https:\/\/([a-z0-9-]+\.)*flutterwave\.com\//i.test(out.link))
    throw new Error("Couldn't start the payment. Please try again.");
  await WebBrowser.openAuthSessionAsync(out.link, "ember://pay-return");
  return checkPro(out.payment);
}

/**
 * Everyone with Pro now, by id and by profile photo address (for the ring around their photo and
 * the badge by their name). Small, so it's read in one go and kept for ten minutes.
 * Empty until update 32's SQL lets everyone read who has Pro.
 */
export function useProPeople() {
  return useQuery({
    queryKey: ["pro-people"],
    staleTime: 10 * 60_000,
    gcTime: 60 * 60_000,
    queryFn: async (): Promise<{ ids: Set<string>; photos: Set<string> }> => {
      const { data, error } = await supabase
        .from("pro_members" as never)
        .select("user_id, profiles(avatar_url)")
        .gt("until", new Date().toISOString())
        .limit(5000);
      const ids = new Set<string>();
      const photos = new Set<string>();
      if (error || !data) return { ids, photos };
      for (const row of data as { user_id: string; profiles: { avatar_url: string | null } | null }[]) {
        ids.add(row.user_id);
        if (row.profiles?.avatar_url) photos.add(row.profiles.avatar_url);
      }
      return { ids, photos };
    },
  });
}

/** The 20% off boosts that Pro gets (the server works out the real price; this only shows it). */
export const PRO_BOOST_OFF = 0.2;
