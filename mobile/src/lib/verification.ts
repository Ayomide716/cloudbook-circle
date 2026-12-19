/**
 * The verified tick for creators: you ask once you meet the conditions (set by an admin), it waits
 * a few days for an admin to look, and is then given unless turned down (update 32's SQL).
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type VerifyChecks = {
  account_days: number;
  need_account_days: number;
  friends: number;
  need_friends: number;
  posts: number;
  need_posts: number;
  reports: number;
  max_reports: number;
  /** Views on their reels (posts don't count views yet). */
  views: number;
  need_views: number;
  profile_done: boolean;
  good_standing: boolean;
  wait_days: number;
  all_met: boolean;
};

export type VerifyRequest = {
  id: string;
  user_id: string;
  note: string | null;
  status: "pending" | "held" | "approved" | "rejected";
  checks: VerifyChecks;
  reject_reason: string | null;
  created_at: string;
  decide_after: string;
  decided_at: string | null;
};

export type VerifySettings = {
  min_account_days: number;
  min_friends: number;
  min_posts: number;
  max_reports: number;
  min_views: number;
  wait_days: number;
};

/** Your standing against each condition, and your latest request. Null until the SQL is in. */
export function useMyVerification(me: string | null) {
  return useQuery({
    queryKey: ["my-verification", me],
    enabled: !!me,
    queryFn: async (): Promise<{ checks: VerifyChecks; request: VerifyRequest | null } | null> => {
      const { data: checks, error } = await supabase.rpc("verification_checks" as never, { _user: me } as never);
      if (error || !checks) return null;
      const { data } = await supabase
        .from("verification_requests" as never)
        .select("*")
        .eq("user_id", me!)
        .order("created_at", { ascending: false })
        .limit(1);
      return { checks: checks as VerifyChecks, request: ((data ?? []) as VerifyRequest[])[0] ?? null };
    },
  });
}

export async function requestVerification(note: string) {
  const { error } = await supabase.rpc("request_verification" as never, { _note: note || null } as never);
  if (error) throw new Error(error.message);
}

/** Admin: the unusual requests held for a look, oldest first, with who's asking. */
export function useVerificationQueue(enabled = true) {
  return useQuery({
    queryKey: ["verification-queue"],
    enabled,
    queryFn: async (): Promise<(VerifyRequest & { profile: { full_name: string | null; avatar_url: string | null } | null })[]> => {
      const { data, error } = await supabase
        .from("verification_requests" as never)
        .select("*, profile:profiles!verification_requests_user_id_fkey(full_name, avatar_url)")
        .eq("status", "held")
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) return [];
      return data as never;
    },
  });
}

export async function decideVerification(id: string, approve: boolean, reason?: string) {
  const { error } = await supabase.rpc("decide_verification" as never, { _request: id, _approve: approve, _reason: reason ?? null } as never);
  if (error) throw new Error(error.message);
}

export function useVerifySettings(enabled = true) {
  return useQuery({
    queryKey: ["verify-settings"],
    enabled,
    queryFn: async (): Promise<VerifySettings | null> => {
      const { data, error } = await supabase.from("verification_settings" as never).select("*").eq("id", 1).maybeSingle();
      if (error) return null;
      return data as VerifySettings | null;
    },
  });
}

export async function saveVerifySettings(s: VerifySettings) {
  const { error } = await supabase
    .from("verification_settings" as never)
    .update({ ...s, updated_at: new Date().toISOString() } as never)
    .eq("id", 1);
  if (error) throw new Error(error.message);
}
