/**
 * Screenshot blocking for one chat, switched on by either person: while it's on, both phones
 * block screenshots and screen recording of that chat (they come out black). Off by default.
 * Needs update 9's SQL (chat_privacy); before that it reads as off and can't be switched on.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "./supabase";

const pair = (me: string, other: string) => (me < other ? { user_a: me, user_b: other } : { user_a: other, user_b: me });

export function useChatPrivacy(me: string, other: string) {
  const qc = useQueryClient();
  const key = ["chat-privacy", me, other];
  const q = useQuery({
    queryKey: key,
    enabled: !!me && !!other && me !== other,
    staleTime: 60_000,
    queryFn: async () => {
      const { user_a, user_b } = pair(me, other);
      const { data, error } = await supabase.from("chat_privacy").select("no_screenshots, updated_by").eq("user_a", user_a).eq("user_b", user_b).maybeSingle();
      if (error) return { no_screenshots: false, updated_by: null as string | null, ready: false };
      return { no_screenshots: !!data?.no_screenshots, updated_by: data?.updated_by ?? null, ready: true };
    },
  });
  useEffect(() => {
    if (!me || !other || me === other) return;
    const { user_a, user_b } = pair(me, other);
    const ch = supabase
      .channel(`chat-privacy-native-${user_a}-${user_b}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_privacy", filter: `user_a=eq.${user_a}` }, (payload) => {
        const row = payload.new as { user_b?: string; no_screenshots?: boolean; updated_by?: string | null } | null;
        if (row?.user_b === user_b) qc.setQueryData(key, { no_screenshots: !!row.no_screenshots, updated_by: row.updated_by ?? null, ready: true });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, other]);
  return q.data ?? { no_screenshots: false, updated_by: null, ready: false };
}

export async function setNoScreenshots(me: string, other: string, on: boolean) {
  const row = { ...pair(me, other), no_screenshots: on, updated_by: me, updated_at: new Date().toISOString() };
  const { error } = await supabase.from("chat_privacy").upsert(row, { onConflict: "user_a,user_b" });
  if (error) throw error;
}
