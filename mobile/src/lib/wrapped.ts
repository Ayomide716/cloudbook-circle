/** Ember Wrapped: your own numbers for a month or a year, from the my_wrapped function (update 9's SQL). */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export type Period = "this-month" | "last-month" | "this-year" | "last-year";

export type Wrapped = {
  posts: number;
  photos: number;
  reels: number;
  stories: number;
  reactions: number;
  comments: number;
  story_views: number;
  messages: number;
  people: number;
  new_friends: number;
  active_days: number;
  busiest_weekday: number | null;
  top_friend: { id: string; name: string | null; avatar: string | null; messages: number } | null;
  top_post: { id: string; content: string; image: string | null; reactions: number } | null;
};

export function periodRange(p: Period, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case "this-month":
      return { from: new Date(y, m, 1), to: new Date(y, m + 1, 1), label: now.toLocaleDateString(undefined, { month: "long" }) };
    case "last-month": {
      const from = new Date(y, m - 1, 1);
      return { from, to: new Date(y, m, 1), label: from.toLocaleDateString(undefined, { month: "long" }) };
    }
    case "this-year":
      return { from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1), label: String(y) };
    case "last-year":
      return { from: new Date(y - 1, 0, 1), to: new Date(y, 0, 1), label: String(y - 1) };
  }
}

export const WEEKDAYS = ["", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];

export class WrappedNotReady extends Error {}

export function useWrapped(me: string | null, period: Period) {
  return useQuery({
    queryKey: ["wrapped", me, period],
    enabled: !!me,
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: async () => {
      const r = periodRange(period);
      const { data, error } = await supabase.rpc("my_wrapped", { p_from: r.from.toISOString(), p_to: r.to.toISOString() });
      if (error) {
        if (/my_wrapped|function/i.test(error.message)) throw new WrappedNotReady("Ember Wrapped isn't switched on yet.");
        throw error;
      }
      return data as unknown as Wrapped;
    },
  });
}
