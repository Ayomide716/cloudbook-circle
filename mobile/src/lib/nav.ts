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
