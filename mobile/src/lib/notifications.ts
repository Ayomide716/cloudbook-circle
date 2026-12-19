import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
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

/**
 * The bell's red number: unread alerts that came in since you last opened Notifications. Opening
 * the list clears it (markNotesSeen) while each alert stays highlighted until you tap it.
 * Kept live by useNotesLive; rechecked every minute as well, in case the live link dropped.
 */
export function useUnreadCount(me: string | null) {
  return useQuery({
    queryKey: unreadKey(me),
    enabled: !!me,
    refetchInterval: 60_000,
    queryFn: async () => {
      // Keep the list warm too, so the bell opens straight onto it.
      prefetchNotes(me);
      const unseen = await supabase.rpc("unseen_notification_count");
      if (!unseen.error) return Number(unseen.data ?? 0);
      // Before the server has the "seen" marker: every unread alert.
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", me!)
        .eq("read", false);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** You opened Notifications: the bell's number goes to 0 here and on your other phones. */
export function markNotesSeen(me: string | null) {
  if (!me) return;
  queryClient.setQueryData<number>(unreadKey(me), 0);
  supabase.rpc("mark_notifications_seen").then(() => {});
}

/** A new alert (or one read or deleted on another phone) updates the bell straight away. */
export function useNotesLive(me: string | null) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!me) return;
    const again = () => {
      qc.invalidateQueries({ queryKey: unreadKey(me) });
      qc.invalidateQueries({ queryKey: notesKey(me) });
    };
    const ch = supabase
      .channel(`native-bell-${me}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${me}` }, again)
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, qc]);
}
