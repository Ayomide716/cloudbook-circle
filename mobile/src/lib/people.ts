/**
 * People: profiles, friendships and requests, the same tables and rules as the web app.
 * A friendship row's user_id asked and friend_id was asked; pending until accepted.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type Profile = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  bio: string | null;
  is_verified: boolean | null;
  location: string | null;
  work: string | null;
  education: string | null;
  hometown: string | null;
  website: string | null;
  relationship_status: string | null;
  birthday: string | null;
  created_at: string | null;
};
export type Person = { id: string; full_name: string | null; avatar_url: string | null; is_verified?: boolean | null };
export type Relation = "self" | "friends" | "sent" | "received" | "none";

export async function fetchProfile(id: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, full_name, avatar_url, cover_url, bio, is_verified, location, work, education, hometown, website, relationship_status, birthday, created_at"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export function useProfile(id: string | null | undefined) {
  return useQuery({
    queryKey: ["profile-page", id],
    enabled: !!id,
    queryFn: () => fetchProfile(id!),
  });
}

export function useRelation(me: string | null, other: string | null | undefined) {
  return useQuery({
    queryKey: ["relation", me, other],
    enabled: !!me && !!other,
    queryFn: async (): Promise<{ relation: Relation; rowId: string | null }> => {
      if (me === other) return { relation: "self", rowId: null };
      const { data } = await supabase
        .from("friendships")
        .select("id, user_id, friend_id, status")
        .or(`and(user_id.eq.${me},friend_id.eq.${other}),and(user_id.eq.${other},friend_id.eq.${me})`)
        .limit(1)
        .maybeSingle();
      if (!data) return { relation: "none", rowId: null };
      if (data.status === "accepted") return { relation: "friends", rowId: data.id };
      return { relation: data.user_id === me ? "sent" : "received", rowId: data.id };
    },
  });
}

/**
 * Someone's friend count and the friends you share with them. Other people's friendships are
 * private, so this asks the database for just the count and the shared ones, never their list.
 */
export function useFriendStats(id: string | null | undefined) {
  return useQuery({
    queryKey: ["friend-stats", id],
    enabled: !!id,
    queryFn: async (): Promise<{ count: number; mutualIds: string[] }> => {
      const { data, error } = await supabase.rpc("profile_friend_stats", { _user_id: id! });
      const row = Array.isArray(data) ? data[0] : data;
      if (!error && row) return { count: Number(row.friend_count ?? 0), mutualIds: (row.mutual_ids as string[] | null) ?? [] };
      // Older database: count what you can see.
      const { count } = await supabase
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .or(`user_id.eq.${id},friend_id.eq.${id}`)
        .eq("status", "accepted");
      return { count: count ?? 0, mutualIds: [] };
    },
  });
}

export function useFriendCount(id: string | null | undefined) {
  const q = useFriendStats(id);
  return { ...q, data: q.data?.count };
}

/** The friends you share with someone, with names and photos, in name order. */
export function useMutualFriends(id: string | null | undefined) {
  const stats = useFriendStats(id);
  const ids = stats.data?.mutualIds ?? [];
  return useQuery({
    queryKey: ["mutual-friends", id, ids.join(",")],
    enabled: !!id && stats.isSuccess,
    queryFn: async (): Promise<Person[]> => {
      if (!ids.length) return [];
      const { data } = await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids).order("full_name");
      return data ?? [];
    },
  });
}

export type FriendsVisibility = "everyone" | "friends" | "only_me";
export const FRIENDS_VISIBILITY: { value: FriendsVisibility; label: string; hint: string }[] = [
  { value: "friends", label: "Friends", hint: "Your friends can open your friends list" },
  { value: "everyone", label: "Everyone", hint: "Anyone on Ember can open it" },
  { value: "only_me", label: "Only me", hint: "Others see your friend count and the friends you share" },
];

/**
 * Someone's full friends list, if their privacy setting lets you see it. `allowed` is false when
 * it's private to you; `missing` means the database hasn't had update 12's friends file yet.
 */
export function useFriendsList(id: string | null | undefined) {
  return useQuery({
    queryKey: ["friends-list", id],
    enabled: !!id,
    queryFn: async (): Promise<{ allowed: boolean; visibility: FriendsVisibility | null; people: Person[]; missing?: boolean }> => {
      const { data, error } = await supabase.rpc("friends_list" as never, { _user_id: id } as never);
      if (error) return { allowed: false, visibility: null, people: [], missing: true };
      const j = data as { allowed?: boolean; visibility?: FriendsVisibility | null; people?: Person[] } | null;
      return { allowed: !!j?.allowed, visibility: j?.visibility ?? null, people: j?.people ?? [] };
    },
  });
}

/** Your own friends-list setting (Friends unless you change it). */
export function useMyFriendsVisibility(me: string | null) {
  return useQuery({
    queryKey: ["friends-visibility", me],
    enabled: !!me,
    queryFn: async (): Promise<FriendsVisibility | null> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("friends_visibility" as never)
        .eq("id", me!)
        .maybeSingle();
      if (error) return null; // Not set up on the database yet.
      return ((data as { friends_visibility?: FriendsVisibility } | null)?.friends_visibility ?? "friends") as FriendsVisibility;
    },
  });
}

export async function saveMyFriendsVisibility(me: string, v: FriendsVisibility) {
  const { error } = await supabase
    .from("profiles")
    .update({ friends_visibility: v } as never)
    .eq("id", me);
  if (error) throw error;
}

/** How many friends you share with each of these people (for request and suggestion rows). */
async function mutualCounts(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(
    ids.slice(0, 20).map(async (id) => {
      const { data } = await supabase.rpc("profile_friend_stats", { _user_id: id });
      const row = Array.isArray(data) ? data[0] : data;
      out.set(id, ((row?.mutual_ids as string[] | null) ?? []).length);
    })
  );
  return out;
}

/** Requests sent to you, newest first. */
export function useRequests(me: string | null) {
  return useQuery({
    queryKey: ["friend-requests", me],
    enabled: !!me,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("friendships")
        .select("id, created_at, requester:profiles!friendships_user_id_fkey (id, full_name, avatar_url)")
        .eq("friend_id", me!)
        .eq("status", "pending")
        .order("created_at", { ascending: false });
      if (error) {
        // The foreign key's name may differ: fall back to two reads.
        const { data: rows } = await supabase
          .from("friendships")
          .select("id, user_id, created_at")
          .eq("friend_id", me!)
          .eq("status", "pending");
        const ids = (rows ?? []).map((r) => r.user_id);
        const { data: people } = ids.length
          ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
          : { data: [] };
        const list = (rows ?? []).map((r) => ({
          id: r.id,
          person: (people ?? []).find((p) => p.id === r.user_id) ?? { id: r.user_id, full_name: null, avatar_url: null },
        }));
        const mutual = await mutualCounts(list.map((r) => r.person.id));
        return list.map((r) => ({ ...r, mutual: mutual.get(r.person.id) ?? 0 }));
      }
      const list = ((data ?? []) as unknown as { id: string; requester: Person }[]).map((r) => ({ id: r.id, person: r.requester }));
      const mutual = await mutualCounts(list.map((r) => r.person.id));
      return list.map((r) => ({ ...r, mutual: mutual.get(r.person.id) ?? 0 }));
    },
  });
}

/** People you might know: friends of your friends first, then newer people, never anyone you're linked to. */
export function useSuggestions(me: string | null) {
  return useQuery({
    queryKey: ["friend-suggestions", me],
    enabled: !!me,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<(Person & { mutual: number })[]> => {
      // Friends of your friends first, most friends in common first; then new people to fill up.
      const { data: ranked } = await supabase.rpc("friend_suggestions", { _limit: 20 });
      const counts = new Map(
        ((ranked ?? []) as { user_id: string; mutual_count: number }[]).map((r) => [r.user_id, Number(r.mutual_count)])
      );
      const { data: known } = counts.size
        ? await supabase
            .from("profiles")
            .select("id, full_name, avatar_url, is_verified")
            .is("banned_at", null)
            .in("id", [...counts.keys()])
        : { data: [] as Person[] };
      const first = (known ?? [])
        .filter((p) => p.full_name)
        .map((p) => ({ ...p, mutual: counts.get(p.id) ?? 0 }))
        .sort((a, b) => b.mutual - a.mutual);
      const { data: mine } = await supabase.from("friendships").select("user_id, friend_id").or(`user_id.eq.${me},friend_id.eq.${me}`);
      const linked = new Set([me!, ...(mine ?? []).flatMap((f) => [f.user_id, f.friend_id]), ...first.map((p) => p.id)]);
      const { data: people } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, is_verified")
        .is("banned_at", null)
        .order("created_at", { ascending: false })
        .limit(60);
      const rest = (people ?? []).filter((p) => !linked.has(p.id) && p.full_name).map((p) => ({ ...p, mutual: 0 }));
      return [...first, ...rest].slice(0, 20);
    },
  });
}

/** Every friendship change, then the lists that show it are read again. */
export function useFriendActions(me: string | null) {
  const qc = useQueryClient();
  const refresh = (other: string) => {
    qc.invalidateQueries({ queryKey: ["relation", me, other] });
    qc.invalidateQueries({ queryKey: ["friend-requests", me] });
    qc.invalidateQueries({ queryKey: ["friends", me] });
    qc.invalidateQueries({ queryKey: ["friend-stats"] });
    qc.invalidateQueries({ queryKey: ["mutual-friends"] });
    qc.invalidateQueries({ queryKey: ["friends-list"] });
    qc.invalidateQueries({ queryKey: ["friend-suggestions", me] });
    qc.invalidateQueries({ queryKey: ["stories", me] });
  };
  return {
    request: async (other: string) => {
      const { error } = await supabase.from("friendships").insert({ user_id: me!, friend_id: other, status: "pending" });
      refresh(other);
      if (error) throw error;
    },
    accept: async (rowId: string, other: string) => {
      const { error } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", rowId);
      refresh(other);
      if (error) throw error;
    },
    /** Cancels a request, declines one, or unfriends. */
    remove: async (rowId: string, other: string) => {
      const { error } = await supabase.from("friendships").delete().eq("id", rowId);
      refresh(other);
      if (error) throw error;
    },
  };
}

export function usePeopleSearch(term: string) {
  const q = term.trim();
  return useQuery({
    queryKey: ["people-search", q],
    enabled: q.length >= 2,
    queryFn: async (): Promise<Person[]> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, is_verified")
        .is("banned_at", null)
        .ilike("full_name", `%${q.replace(/[%_\\]/g, "")}%`)
        .limit(25);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export type Friend = { id: string; full_name: string | null; avatar_url: string | null };

/** Your friends (accepted both ways), by name: for tagging, inviting and sharing. */
export function useFriends(me: string | null, enabled = true) {
  return useQuery({
    queryKey: ["friends-list", me],
    enabled: !!me && enabled,
    queryFn: async (): Promise<Friend[]> => {
      const { data: rows, error } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .eq("status", "accepted")
        .or(`user_id.eq.${me},friend_id.eq.${me}`);
      if (error) throw error;
      const ids = (rows ?? []).map((r) => (r.user_id === me ? r.friend_id : r.user_id));
      if (!ids.length) return [];
      const { data, error: e2 } = await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids).order("full_name");
      if (e2) throw e2;
      return data ?? [];
    },
  });
}
