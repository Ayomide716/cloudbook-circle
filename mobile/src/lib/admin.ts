/**
 * Admin powers: who is an admin, and the moderation calls they can make.
 * The database checks the admin role itself (supabase/migrations/20261212040000_admin_powers.sql),
 * so these only decide what the app shows.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";
import { useMyProfile } from "./session";

export function useIsAdmin(): boolean {
  const me = useMyProfile().data;
  return !!useQuery({
    queryKey: ["is-admin", me?.id],
    enabled: !!me?.id,
    staleTime: 10 * 60_000,
    queryFn: async () => !!(await supabase.from("user_roles").select("role").eq("user_id", me!.id).eq("role", "admin").maybeSingle()).data,
  }).data;
}

/** Whether a person is banned, read only by admins. Null before the SQL file has been run. */
export function useBanned(id: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["banned", id],
    enabled: enabled && !!id,
    queryFn: async (): Promise<boolean | null> => {
      const { data, error } = await supabase.from("profiles").select("banned_at").eq("id", id!).maybeSingle();
      if (error) return null;
      return !!(data as { banned_at: string | null } | null)?.banned_at;
    },
  });
}

export async function setBanned(id: string, banned: boolean) {
  const { error } = await supabase.rpc("admin_set_ban", { _user: id, _banned: banned });
  if (error) throw error;
}

export async function setVerified(id: string, verified: boolean) {
  const { error } = await supabase.rpc("admin_set_verified", { _user: id, _verified: verified });
  if (error) throw error;
}

/** The tables an admin can remove a row from. */
export type Removable = "posts" | "comments" | "reels" | "reel_comments" | "stories" | "group_posts" | "marketplace_listings" | "events" | "groups";

/** Removes any row as an admin. Throws when nothing was removed, so the caller can say so. */
export async function adminRemove(table: Removable, id: string) {
  const { data, error } = await supabase.from(table).delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Nothing was removed. The admin SQL file may not have been run yet.");
}

export function useAdminRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

/**
 * Signs a banned person out. The ban already ends their sessions on the server; this catches a
 * phone that still has the app open, each time Ember comes to the front.
 */
export function useBanCheck(me: string | null | undefined, onBanned: () => void) {
  useEffect(() => {
    if (!me) return;
    const check = async () => {
      const { data, error } = await supabase.from("profiles").select("banned_at").eq("id", me).maybeSingle();
      if (!error && (data as { banned_at: string | null } | null)?.banned_at) onBanned();
    };
    check();
    const sub = AppState.addEventListener("change", (st) => st === "active" && check());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
}
