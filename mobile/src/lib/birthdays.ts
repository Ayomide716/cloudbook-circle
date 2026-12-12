/**
 * Friends' birthdays: who has one today (a card at the top of Home) and who has one soon (the
 * morning reminders). Someone who keeps their birthday to themselves is never shown.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type BirthdayFriend = { id: string; name: string; avatar: string | null; birthday: string };

/** Month and day of a "YYYY-MM-DD" birthday, with 29 February kept on the 28th in other years. */
export function birthdayOn(birthday: string, year: number) {
  const m = +birthday.slice(5, 7) - 1;
  let d = +birthday.slice(8, 10);
  const leap = new Date(year, 1, 29).getMonth() === 1;
  if (m === 1 && d === 29 && !leap) d = 28;
  return new Date(year, m, d);
}

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export async function fetchFriendBirthdays(me: string): Promise<BirthdayFriend[]> {
  const { data: links } = await supabase
    .from("friendships")
    .select("user_id, friend_id")
    .eq("status", "accepted")
    .or(`user_id.eq.${me},friend_id.eq.${me}`);
  const ids = (links ?? []).map((f) => (f.user_id === me ? f.friend_id : f.user_id));
  if (!ids.length) return [];
  // birthday_visibility is new in update 9's SQL; until it's run, everyone with a birthday shows.
  let rows: { id: string; full_name: string | null; avatar_url: string | null; birthday: string | null; birthday_visibility?: string }[] = [];
  const full = await supabase
    .from("profiles")
    .select("id, full_name, avatar_url, birthday, birthday_visibility")
    .in("id", ids)
    .not("birthday", "is", null);
  if (full.error) {
    const basic = await supabase.from("profiles").select("id, full_name, avatar_url, birthday").in("id", ids).not("birthday", "is", null);
    rows = basic.data ?? [];
  } else rows = full.data ?? [];
  return rows
    .filter((r) => r.birthday && r.birthday_visibility !== "only_me")
    .map((r) => ({ id: r.id, name: r.full_name || "A friend", avatar: r.avatar_url, birthday: r.birthday! }));
}

export function useFriendBirthdays(me: string | null) {
  return useQuery({
    queryKey: ["birthdays", me],
    enabled: !!me,
    staleTime: 6 * 60 * 60_000,
    queryFn: () => fetchFriendBirthdays(me!),
  });
}

/** Friends whose birthday is today. */
export function useBirthdaysToday(me: string | null) {
  const q = useFriendBirthdays(me);
  const now = new Date();
  return (q.data ?? []).filter((f) => sameDay(birthdayOn(f.birthday, now.getFullYear()), now));
}

/** Your own birthday and who sees it (friends, until you choose). */
export async function fetchMyBirthday(me: string): Promise<{ birthday: string | null; visibility: "everyone" | "friends" | "only_me" }> {
  const full = await supabase.from("profiles").select("birthday, birthday_visibility").eq("id", me).maybeSingle();
  if (!full.error) {
    const v = full.data?.birthday_visibility;
    return { birthday: full.data?.birthday ?? null, visibility: v === "everyone" || v === "only_me" ? v : "friends" };
  }
  const basic = await supabase.from("profiles").select("birthday").eq("id", me).maybeSingle();
  return { birthday: basic.data?.birthday ?? null, visibility: "friends" };
}

export function useMyBirthday(me: string | null) {
  return useQuery({ queryKey: ["my-birthday", me], enabled: !!me, queryFn: () => fetchMyBirthday(me!) });
}

/** Saves your birthday and who sees it. Says so if the update's SQL hasn't been run yet. */
export async function saveMyBirthday(me: string, birthday: string | null, visibility: "everyone" | "friends" | "only_me") {
  const { error } = await supabase.from("profiles").update({ birthday, birthday_visibility: visibility }).eq("id", me);
  if (!error) return;
  if (/birthday_visibility/.test(error.message)) {
    const r = await supabase.from("profiles").update({ birthday }).eq("id", me);
    if (r.error) throw r.error;
    return;
  }
  throw error;
}
