import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

export const unreadKey = (me: string | null) => ["notifications-unread", me];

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
      return count ?? 0;
    },
  });
}
