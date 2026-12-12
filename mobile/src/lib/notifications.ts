import { useQuery } from "@tanstack/react-query";
import { queryClient } from "./query";
import { supabase } from "./supabase";

export const unreadKey = (me: string | null) => ["notifications-unread", me];
export const notesKey = (me: string | null) => ["notifications", me];

export type Note = {
  id: string;
  type: string;
  content: string;
  read: boolean;
  created_at: string;
  related_id: string | null;
  actor: { id: string; full_name: string | null; avatar_url: string | null } | null;
};

/** Your newest notifications with who did each, in one trip to the server. */
export async function fetchNotes(me: string): Promise<Note[]> {
  const { data, error } = await supabase
    .from("notifications")
    .select("id, type, content, read, created_at, related_id, actor:profiles!notifications_actor_id_fkey(id, full_name, avatar_url)")
    .eq("user_id", me)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) throw error;
  return (data ?? []).map((n) => ({
    id: n.id,
    type: n.type,
    content: n.content,
    read: !!n.read,
    created_at: n.created_at ?? new Date().toISOString(),
    related_id: n.related_id,
    actor: (Array.isArray(n.actor) ? n.actor[0] : n.actor) ?? null,
  }));
}

/** Loads the list before the screen opens, so tapping the bell shows it at once. */
export function prefetchNotes(me: string | null) {
  if (!me) return;
  queryClient.prefetchQuery({ queryKey: notesKey(me), queryFn: () => fetchNotes(me), staleTime: 30_000 }).catch(() => {});
}

/** How many notifications you haven't read, for the bell's badge. Rechecked every minute. */
export function useUnreadCount(me: string | null) {
  return useQuery({
    queryKey: unreadKey(me),
    enabled: !!me,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", me!)
        .eq("read", false);
      // Keep the list warm too, so the bell opens straight onto it.
      prefetchNotes(me);
      return count ?? 0;
    },
  });
}
