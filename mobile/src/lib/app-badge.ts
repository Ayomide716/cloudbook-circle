import { useQuery } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useEffect } from "react";
import { useUnreadCount } from "./notifications";
import { supabase } from "./supabase";

export const unreadMessagesKey = (me: string | null) => ["unread-messages", me];

/** Messages sent to you that you haven't opened yet. */
function useUnreadMessages(me: string | null) {
  return useQuery({
    queryKey: unreadMessagesKey(me),
    enabled: !!me,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("receiver_id", me!)
        .eq("read", false)
        .is("deleted_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/**
 * The number on Ember's app icon: the bell's number plus unread messages, like the big apps.
 * Phones whose home screen shows numbers on icons (Samsung, for one) show it; others may show
 * a dot or nothing. Signed out: no number.
 */
export function useAppBadge(me: string | null) {
  const bell = useUnreadCount(me).data;
  const messages = useUnreadMessages(me).data;
  useEffect(() => {
    const total = me ? (bell ?? 0) + (messages ?? 0) : 0;
    if (me && (bell === undefined || messages === undefined)) return;
    Notifications.setBadgeCountAsync(total).catch(() => {});
  }, [me, bell, messages]);
}
