import { router } from "expo-router";

/** Opens someone's profile; used by every name and avatar in the app. */
export function openProfile(id: string | null | undefined) {
  if (!id) return;
  router.push({ pathname: "/profile/[id]", params: { id } });
}
