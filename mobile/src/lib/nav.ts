import { router } from "expo-router";
import { fetchProfile } from "./people";
import { queryClient } from "./query";

/** Starts loading a profile (as a finger touches a name or picture), so it opens with it there. */
export function prefetchProfile(id: string | null | undefined) {
  if (!id) return;
  queryClient.prefetchQuery({ queryKey: ["profile-page", id], queryFn: () => fetchProfile(id), staleTime: 60_000 }).catch(() => {});
}

/** Opens someone's profile; used by every name and avatar in the app. */
export function openProfile(id: string | null | undefined) {
  if (!id) return;
  prefetchProfile(id);
  router.push({ pathname: "/profile/[id]", params: { id } });
}

/**
 * Opens a reel in the Reels tab. It goes back to the app's own tabs and switches to Reels there:
 * pushing the tabs again (from Search, a hashtag, a chat or an alert) made a second copy of the
 * tabs, and going Home from that copy left a blank screen.
 */
/** A reel in the Reels tab; with `comments`, its comments open at that person's comment ("1": at the top). */
export function openReel(id: string | null | undefined, comments?: string | null) {
  if (!id) return router.navigate("/(tabs)/reels");
  router.dismissTo({ pathname: "/(tabs)/reels", params: comments ? { reel: id, comments } : { reel: id } });
}

/** Whether an alert is about a comment (a comment, reply, mention in a comment or like on a comment). */
export function aboutComment(type: string, content: string | null | undefined) {
  const c = content ?? "";
  return (
    ["comment", "reply", "reel_comment"].includes(type) ||
    (["like", "reel_like"].includes(type) && c.endsWith("your comment")) ||
    (type === "mention" && c.endsWith("in a comment"))
  );
}
