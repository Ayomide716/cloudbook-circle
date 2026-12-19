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
export type Removable =
  | "posts"
  | "comments"
  | "reels"
  | "reel_comments"
  | "stories"
  | "group_posts"
  | "marketplace_listings"
  | "events"
  | "groups";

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
export type BlockInfo = { banned: boolean; until: string | null; reason: string | null };

export function useBanCheck(me: string | null | undefined, onBanned: (info: BlockInfo) => void) {
  useEffect(() => {
    if (!me) return;
    const check = async () => {
      // Suspensions need the admin tools update; without it, only bans are checked.
      let res = await supabase
        .from("profiles")
        .select("banned_at, suspended_until, suspend_reason" as "banned_at")
        .eq("id", me)
        .maybeSingle();
      if (res.error) res = await supabase.from("profiles").select("banned_at").eq("id", me).maybeSingle();
      const row = res.data as { banned_at: string | null; suspended_until?: string | null; suspend_reason?: string | null } | null;
      if (res.error || !row) return;
      const suspended = !!row.suspended_until && Date.parse(row.suspended_until) > Date.now();
      if (row.banned_at || suspended)
        onBanned({
          banned: !!row.banned_at,
          until: suspended ? row.suspended_until! : null,
          reason: suspended ? (row.suspend_reason ?? null) : null,
        });
    };
    check();
    const sub = AppState.addEventListener("change", (st) => st === "active" && check());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
}

// ── Moderation tools (update 12; needs supabase/setup/run-update-12-admin.sql) ────────────────

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;
async function call<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(fn, args);
  if (error) {
    if (/Could not find the function|does not exist/i.test(error.message))
      throw new Error("This needs the admin tools database update. Run run-update-12-admin.sql in Supabase.");
    throw new Error(error.message);
  }
  return data as T;
}

/** Your part in running Ember: admins can do everything, moderators the day-to-day. */
export function useStaff(): { admin: boolean; moderator: boolean; staff: boolean } {
  const me = useMyProfile().data;
  const roles =
    useQuery({
      queryKey: ["my-roles", me?.id],
      enabled: !!me?.id,
      staleTime: 10 * 60_000,
      queryFn: async () => ((await supabase.from("user_roles").select("role").eq("user_id", me!.id)).data ?? []).map((r) => String(r.role)),
    }).data ?? [];
  const admin = roles.includes("admin");
  const moderator = roles.includes("moderator");
  return { admin, moderator, staff: admin || moderator };
}

export type Person = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
  is_verified: boolean | null;
  banned_at: string | null;
  suspended_until: string | null;
  suspend_reason: string | null;
  limited_at: string | null;
  roles: string[];
  posts: number;
  reels: number;
  comments: number;
  friends: number;
  reports_against: number;
  reports_made: number;
  warnings: { reason: string; at: string }[];
  history: { action: string; detail: string | null; at: string; by: string | null }[];
};

export const fetchPerson = (id: string) => call<Person | null>("admin_person", { _user: id });
export const suspendPerson = (id: string, days: number, reason: string) =>
  call<string | null>("admin_suspend", { _user: id, _days: days, _reason: reason });
export const warnPerson = (id: string, reason: string) => call("admin_warn", { _user: id, _reason: reason });
export const setLimited = (id: string, on: boolean) => call("admin_set_limited", { _user: id, _on: on });
export const setModerator = (id: string, on: boolean) => call("admin_set_moderator", { _user: id, _on: on });
export const announce = (title: string, body: string, days: number, notify: boolean) =>
  call<string>("admin_announce", { _title: title, _body: body, _days: days, _notify: notify });
export const endAnnouncement = (id: string) => call("admin_end_announcement", { _id: id });
export const setBannedWord = (word: string, on: boolean) => call("admin_set_banned_word", { _word: word, _on: on });
export const releaseHeld = (id: string, approve: boolean) => call("admin_release_held", { _id: id, _approve: approve });

export type LogRow = {
  id: string;
  action: string;
  detail: string | null;
  target_type: string | null;
  created_at: string;
  actor_name: string | null;
  target_id: string | null;
  target_name: string | null;
};
export const fetchLog = (limit = 40) => call<LogRow[]>("admin_log", { _limit: limit });
export const fetchTeam = () => call<{ id: string; full_name: string | null; avatar_url: string | null; role: string }[]>("admin_team");

export type Held = {
  id: string;
  table_name: string;
  user_id: string | null;
  text_preview: string | null;
  matched: string | null;
  created_at: string;
};
export async function fetchHeld(): Promise<Held[]> {
  const { data, error } = await (
    supabase as unknown as {
      from: (t: string) => {
        select: (s: string) => {
          order: (c: string, o: object) => { limit: (n: number) => Promise<{ data: Held[] | null; error: { message: string } | null }> };
        };
      };
    }
  )
    .from("held_content")
    .select("id, table_name, user_id, text_preview, matched, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
}
export async function fetchBannedWords(): Promise<string[]> {
  const { data, error } = await (
    supabase as unknown as {
      from: (t: string) => {
        select: (s: string) => { order: (c: string) => Promise<{ data: { word: string }[] | null; error: { message: string } | null }> };
      };
    }
  )
    .from("banned_words")
    .select("word")
    .order("word");
  if (error) throw new Error(error.message);
  return (data ?? []).map((w) => w.word);
}

export type Announcement = { id: string; title: string; body: string; created_at: string; ends_at: string };
export async function fetchAnnouncements(activeOnly: boolean): Promise<Announcement[]> {
  let q = (supabase as unknown as { from: (t: string) => any })
    .from("announcements")
    .select("id, title, body, created_at, ends_at")
    .order("created_at", { ascending: false })
    .limit(10);
  if (activeOnly) q = q.gt("ends_at", new Date().toISOString());
  const { data, error } = await q;
  if (error) return [];
  return (data ?? []) as Announcement[];
}

/** Message for something held back by the banned words list. */
export const HELD_MESSAGE = "This has a word Ember doesn't allow, so a moderator will check it before it's shared.";
