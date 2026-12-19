/**
 * Ads: made by anyone in the Ads Manager, paid by bank transfer (an admin marks it paid) or by
 * card (Flutterwave, checked on the server), approved by an admin, then shown with a Sponsored
 * label in the feed and in Reels to the people they're meant for. Admins' own ads are free.
 */
import { useQuery } from "@tanstack/react-query";
import { openReel } from "./nav";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";
import { SUPPORT_EMAIL } from "./links";
import { supabase } from "./supabase";

export type AdMedia = { url: string; type: "image" | "video"; cover?: string | null };
export type AdAudience = { locations?: string[]; age_min?: number | null; age_max?: number | null; interests?: string[] };
export type AdStatus = "pending_payment" | "in_review" | "active" | "paused" | "rejected" | "ended";
export type Cta = "learn_more" | "shop_now" | "sign_up" | "book_now" | "contact_us" | "download" | "order_now" | "get_offer";

export const CTAS: { value: Cta; label: string }[] = [
  { value: "learn_more", label: "Learn more" },
  { value: "shop_now", label: "Shop now" },
  { value: "order_now", label: "Order now" },
  { value: "book_now", label: "Book now" },
  { value: "sign_up", label: "Sign up" },
  { value: "contact_us", label: "Contact us" },
  { value: "get_offer", label: "Get offer" },
  { value: "download", label: "Download" },
];
export const ctaLabel = (c: string) => CTAS.find((x) => x.value === c)?.label ?? "Learn more";

/** An ad as it shows to people. */
export type ShownAd = {
  id: string;
  owner_id: string;
  owner_name: string | null;
  owner_avatar: string | null;
  owner_verified: boolean;
  headline: string;
  body: string | null;
  cta: Cta;
  link_url: string | null;
  media: AdMedia[];
  /** Set when the ad is a boosted post: with no link, its button opens that post. */
  boost_post_id?: string | null;
  /** Set when the ad is a boosted reel: with no link, its button opens that reel. */
  boost_reel_id?: string | null;
};

/** Your own ad, with its state. */
export type MyAd = {
  id: string;
  owner_id: string;
  headline: string;
  body: string | null;
  cta: Cta;
  link_url: string | null;
  media: AdMedia[];
  placements: ("feed" | "reels")[];
  audience: AdAudience;
  starts_at: string;
  ends_at: string | null;
  price: number;
  status: AdStatus;
  paid_at: string | null;
  payment_method: "transfer" | "card" | "admin" | null;
  reject_reason: string | null;
  admin_free: boolean;
  views: number;
  clicks: number;
  created_at: string;
  boost_post_id?: string | null;
  boost_reel_id?: string | null;
  /** Hours of the day it shows (Nigeria time); empty or missing means all day. */
  show_hours?: number[] | null;
};

export type AdSettings = {
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  /** The 1 day price. */
  price_per_day: number;
  pack_3_days?: number;
  pack_7_days?: number;
  boost_per_day?: number;
  transfer_note: string | null;
  card_payments: boolean;
  /** Most times one person sees the same ad in a day (update 31's SQL). */
  ad_daily_cap?: number;
  /** Ember Pro's prices; empty means not on sale yet (update 31's SQL). */
  pro_month_price?: number | null;
  pro_year_price?: number | null;
};

/** Parts of the day an ad can show in (hours in Nigeria time, 0 to 23). */
export const AD_WINDOWS: { key: string; label: string; hours: number[] }[] = [
  { key: "morning", label: "Morning, 6 am to 12 pm", hours: [6, 7, 8, 9, 10, 11] },
  { key: "afternoon", label: "Afternoon, 12 to 5 pm", hours: [12, 13, 14, 15, 16] },
  { key: "evening", label: "Evening, 5 to 10 pm", hours: [17, 18, 19, 20, 21] },
  { key: "night", label: "Night, 10 pm to 6 am", hours: [22, 23, 0, 1, 2, 3, 4, 5] },
];
export const hoursOf = (keys: string[]) =>
  [...new Set(AD_WINDOWS.filter((w) => keys.includes(w.key)).flatMap((w) => w.hours))].sort((a, b) => a - b);
export const windowsOf = (hours: number[] | null) =>
  hours?.length ? AD_WINDOWS.filter((w) => w.hours.every((h) => hours.includes(h))).map((w) => w.key) : [];

/** The day packs offered, longest last. */
export const PACK_DAYS = [1, 3, 7, 14, 30];

export const STATUS: Record<AdStatus, { label: string; tone: "muted" | "primary" | "success" | "danger" }> = {
  pending_payment: { label: "Waiting for payment", tone: "primary" },
  in_review: { label: "In review", tone: "primary" },
  active: { label: "Running", tone: "success" },
  paused: { label: "Paused", tone: "muted" },
  rejected: { label: "Not approved", tone: "danger" },
  ended: { label: "Ended", tone: "muted" },
};

export const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
export const domainOf = (url: string | null | undefined) => {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** Ads for the feed or Reels. Nothing (quietly) until update 13's SQL is in. */
export function useAdsForMe(me: string | null, placement: "feed" | "reels") {
  return useQuery({
    queryKey: ["ads-for-me", placement, me],
    enabled: !!me,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ShownAd[]> => {
      const { data, error } = await supabase.rpc("ads_for_me" as never, { _placement: placement, _limit: 3 } as never);
      if (error) return [];
      return ((data ?? []) as ShownAd[]).map((a) => ({ ...a, media: Array.isArray(a.media) ? a.media : [] }));
    },
  });
}

export function logAdEvent(ad: string, kind: "view" | "click" | "hide" | "report", reason?: string) {
  return supabase.rpc("log_ad_event" as never, { _ad: ad, _kind: kind, _reason: reason ?? null } as never).then(
    () => {},
    () => {}
  );
}

/**
 * The ad's button: the advertiser's link, or the boosted post, or their profile (and counts the
 * tap). The link opens in the in-app browser; if the phone has none, in the phone's own browser.
 */
export async function openAd(
  ad: Pick<ShownAd, "id" | "link_url" | "owner_id" | "boost_post_id" | "boost_reel_id">,
  openProfile: (id: string) => void,
  count = true
) {
  if (count) logAdEvent(ad.id, "click");
  if (ad.link_url && /^https:\/\//i.test(ad.link_url)) {
    try {
      await WebBrowser.openBrowserAsync(ad.link_url);
    } catch {
      await Linking.openURL(ad.link_url).catch(() => {});
    }
  } else if (ad.boost_post_id) router.push({ pathname: "/post/[id]", params: { id: ad.boost_post_id } });
  else if (ad.boost_reel_id) openReel(ad.boost_reel_id);
  else openProfile(ad.owner_id);
}

export function useMyAds(me: string | null) {
  return useQuery({
    queryKey: ["my-ads", me],
    enabled: !!me,
    queryFn: async (): Promise<MyAd[]> => {
      const { data, error } = await supabase
        .from("ads" as never)
        .select("*")
        .eq("owner_id", me!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as MyAd[];
    },
  });
}

export function useAd(id: string | undefined) {
  return useQuery({
    queryKey: ["ad", id],
    enabled: !!id,
    queryFn: async (): Promise<MyAd | null> => {
      const { data, error } = await supabase
        .from("ads" as never)
        .select("*")
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return (data as MyAd | null) ?? null;
    },
  });
}

export function useAdSettings() {
  return useQuery({
    queryKey: ["ad-settings"],
    staleTime: 60_000,
    queryFn: async (): Promise<AdSettings | null> => {
      const { data, error } = await supabase
        .from("ad_settings" as never)
        .select("*")
        .eq("id", 1)
        .maybeSingle();
      if (error) return null;
      return data as AdSettings | null;
    },
  });
}

export async function saveAdSettings(s: Partial<AdSettings>) {
  const { error } = await supabase
    .from("ad_settings" as never)
    .update({ ...s, updated_at: new Date().toISOString() } as never)
    .eq("id", 1);
  if (error) throw error;
}

export type AdInput = {
  headline: string;
  body: string | null;
  cta: Cta;
  link_url: string | null;
  media: AdMedia[];
  placements: ("feed" | "reels")[];
  audience: AdAudience;
  starts_at: string;
  ends_at: string | null;
  boost_post_id?: string | null;
  boost_reel_id?: string | null;
  show_hours?: number[] | null;
};

export async function createAd(input: AdInput): Promise<MyAd> {
  const { data, error } = await supabase
    .from("ads" as never)
    .insert(input as never)
    .select("*")
    .single();
  if (error) throw error;
  return data as MyAd;
}

export async function updateAd(id: string, input: Partial<AdInput> & { status?: AdStatus }) {
  const { error } = await supabase
    .from("ads" as never)
    .update(input as never)
    .eq("id", id);
  if (error) throw error;
}

export async function deleteAd(id: string) {
  const { error } = await supabase
    .from("ads" as never)
    .delete()
    .eq("id", id);
  if (error) throw error;
}

/**
 * The price for these dates, worked out the same way as on the server (which has the last word):
 * a boost is its daily price times the days; other ads use the 1, 3 and 7 day packs, and longer
 * runs cost what a day costs in the 7 day pack.
 */
/** What an ad costs; pro takes 20% off boosts (the server works out the real price the same way). */
export function priceFor(s: AdSettings, start: Date, end: Date, boost = false, pro = false) {
  const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
  const p3 = s.pack_3_days ?? s.price_per_day * 3;
  const p7 = s.pack_7_days ?? s.price_per_day * 7;
  const total = boost
    ? (s.boost_per_day ?? 500) * days
    : days >= 7
      ? Math.ceil((p7 * days) / 7)
      : days >= 3
        ? Math.ceil((p3 * days) / 3)
        : s.price_per_day * days;
  const due = boost && pro ? Math.max(100, Math.floor((total * 80) / 100)) : total;
  return { days, total: due, perDay: Math.round(due / days) };
}

/** Roughly how many people may see an ad: counted on the server from people active this week. */
export function useReachEstimate(audience: AdAudience, days: number | null, enabled = true) {
  return useQuery({
    queryKey: ["ad-reach", JSON.stringify(audience), days],
    enabled,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<{ matched: number; low: number; high: number } | null> => {
      const { data, error } = await supabase.rpc("ad_reach_estimate" as never, { _audience: audience, _days: days ?? 30 } as never);
      if (error) return null;
      const row = (Array.isArray(data) ? data[0] : data) as { matched: number; low: number; high: number } | undefined;
      return row ? { matched: Number(row.matched), low: Number(row.low), high: Number(row.high) } : null;
    },
  });
}

/** "About 300 to 800 people", or a plain line when the group is small. */
export function reachLabel(r: { matched: number; low: number; high: number } | null | undefined) {
  if (!r) return null;
  if (r.matched === 0) return "Fewer than 20 people right now. Try more places or fewer interests.";
  return `About ${r.low.toLocaleString("en-NG")} to ${r.high.toLocaleString("en-NG")} people`;
}

/**
 * Card payment: Ember's server makes a Flutterwave checkout for this ad's price (never a price
 * from the phone) and Flutterwave's page opens. The ad is marked paid only once the server has
 * checked the payment with Flutterwave.
 */
export async function payByCard(adId: string): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("ad-checkout", { body: { ad_id: adId } });
  if (error) throw new Error(await checkoutProblem(error));
  const link = (data as { link?: string } | null)?.link;
  if (!link || !/^https:\/\/([a-z0-9-]+\.)*flutterwave\.com\//i.test(link))
    throw new Error("Couldn't start the card payment. Please try again.");
  // Flutterwave's page opens over Ember; when the payment's done it hands back to the app
  // (ember://pay-return), which closes the page and brings you back to your ad.
  await WebBrowser.openAuthSessionAsync(link, "ember://pay-return");
  return checkCardPayment(adId);
}

/** The server's own reason a card payment couldn't start, in words, so it can be fixed. */
async function checkoutProblem(error: unknown): Promise<string> {
  const res = (error as { context?: Response } | null)?.context;
  let said: string | null = null;
  try {
    said = res && typeof res.json === "function" ? (((await res.clone().json()) as { error?: string }).error ?? null) : null;
  } catch {
    said = null;
  }
  const code = res && typeof res.status === "number" ? res.status : 0;
  const help = ` If you were charged, email ${SUPPORT_EMAIL}.`;
  if (said) return said + help;
  if (code === 404) return "Ember's card payment service isn't set up yet (ad-checkout wasn't found).";
  if (code === 401) return "Please sign in again, then try paying.";
  return `Card payment isn't available right now${code ? ` (error ${code})` : ""}. You can pay by bank transfer.${help}`;
}

/**
 * Back from Flutterwave's page: asks Ember's server to check the payment with Flutterwave, in
 * case its message about it hasn't arrived. True once the ad is paid.
 */
export async function checkCardPayment(adId: string): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke("ad-checkout", { body: { ad_id: adId, check: true } });
  if (error) return false;
  return !!(data as { paid?: boolean } | null)?.paid;
}

// Admin -------------------------------------------------------------------------------------------

export type AdminAd = MyAd & { owner_name: string | null; owner_avatar: string | null; reports: number };

export function useAdminAds(filter: "waiting" | "running" | "all", enabled = true) {
  return useQuery({
    queryKey: ["admin-ads", filter],
    enabled,
    queryFn: async (): Promise<AdminAd[]> => {
      const { data, error } = await supabase.rpc("admin_ads" as never, { _filter: filter } as never);
      if (error) throw error;
      return ((data ?? []) as AdminAd[]).map((a) => ({ ...a, reports: Number(a.reports ?? 0) }));
    },
  });
}

export async function adminAdAction(id: string, action: "mark_paid" | "approve" | "reject" | "pause" | "resume", reason?: string) {
  const { error } = await supabase.rpc("admin_ad_action" as never, { _ad: id, _action: action, _reason: reason ?? null } as never);
  if (error) throw error;
}
