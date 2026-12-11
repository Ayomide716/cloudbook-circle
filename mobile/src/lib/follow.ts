import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/Toast";
import { friendlyError } from "./errors";
import { haptic } from "./haptics";
import { setFollow, type PageCard } from "./places";
import { useUserId } from "./session";

/** Follow or unfollow a page, shown at once and put back if it fails. */
export function useFollow() {
  const me = useUserId();
  const qc = useQueryClient();
  const toast = useToast();
  return async (p: PageCard) => {
    haptic.light();
    const flip = (on: boolean) =>
      qc.setQueryData<PageCard[]>(["pages", me], (l) =>
        l?.map((x) => (x.id === p.id ? { ...x, following: on, followers_count: (x.followers_count ?? 0) + (on ? 1 : -1) } : x))
      );
    flip(!p.following);
    try {
      await setFollow(me!, p.id, !p.following);
    } catch (e) {
      flip(p.following);
      toast.show(friendlyError(e), "error");
    }
  };
}
