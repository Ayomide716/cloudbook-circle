/**
 * Ads: made by anyone in the Ads Manager, paid by bank transfer (an admin marks it paid) or by
 * card (Flutterwave, checked on the server), approved by an admin, then shown with a Sponsored
 * label in the feed and in Reels to the people they're meant for. Admins' own ads are free.
 */
import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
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
};

export type AdSettings = {
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  price_per_day: number;
  transfer_note: string | null;
  card_payments: boolean;
};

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

/** Opens the advertiser's link (and counts the tap). */
export async function openAd(ad: Pick<ShownAd, "id" | "link_url" | "owner_id">, openProfile: (id: string) => void) {
  logAdEvent(ad.id, "click");
  if (ad.link_url) await WebBrowser.openBrowserAsync(ad.link_url).catch(() => {});
  else openProfile(ad.owner_id);
}

export function useMyAds(me: string | null) {
  return useQuery({
    queryKey: ["my-ads", me],
    enabled: !!me,
    queryFn: async (): Promise<MyAd[]> => {
      const { data, error } = await supabase.from("ads" as never).select("*").eq("owner_id", me!).order("created_at", { ascending: false });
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
      const { data, error } = await supabase.from("ads" as never).select("*").eq("id", id!).maybeSingle();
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
      const { data, error } = await supabase.from("ad_settings" as never).select("*").eq("id", 1).maybeSingle();
      if (error) return null;
      return data as AdSettings | null;
    },
  });
}

export async function saveAdSettings(s: Partial<AdSettings>) {
  const { error } = await supabase.from("ad_settings" as never).update({ ...s, updated_at: new Date().toISOString() } as never).eq("id", 1);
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
};

export async function createAd(input: AdInput): Promise<MyAd> {
  const { data, error } = await supabase.from("ads" as never).insert(input as never).select("*").single();
  if (error) throw error;
  return data as MyAd;
}

export async function updateAd(id: string, input: Partial<AdInput> & { status?: AdStatus }) {
  const { error } = await supabase.from("ads" as never).update(input as never).eq("id", id);
  if (error) throw error;
}

export async function deleteAd(id: string) {
  const { error } = await supabase.from("ads" as never).delete().eq("id", id);
  if (error) throw error;
}

/** The price for these dates, as the server works it out (daily price × days). */
export function priceFor(perDay: number, start: Date, end: Date) {
  const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
  return { days, total: perDay * days };
}

/**
 * Card payment: Ember's server makes a Flutterwave checkout for this ad's price (never a price
 * from the phone) and Flutterwave's page opens. The ad is marked paid only once the server has
 * checked the payment with Flutterwave.
 */
export async function payByCard(adId: string) {
  const { data, error } = await supabase.functions.invoke("ad-checkout", { body: { ad_id: adId } });
  if (error) throw new Error("Card payment isn't available right now. You can pay by bank transfer.");
  const link = (data as { link?: string } | null)?.link;
  if (!link || !/^https:\/\/([a-z0-9-]+\.)*flutterwave\.com\//i.test(link)) throw new Error("Couldn't start the card payment. Please try again.");
  await WebBrowser.openBrowserAsync(link);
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
