/** Who a story is for: everyone who sees your stories, or only your close friends. */
export type StoryAudience = "everyone" | "close_friends";

const key = (userId: string) => `ember:story-audience:${userId}`;

/** The audience you picked last time, so you're asked once and it stays that way. */
export function readStoryAudience(userId: string | undefined): StoryAudience {
  if (!userId) return "everyone";
  try {
    return localStorage.getItem(key(userId)) === "close_friends" ? "close_friends" : "everyone";
  } catch {
    return "everyone";
  }
}

export function writeStoryAudience(userId: string | undefined, audience: StoryAudience) {
  if (!userId) return;
  try {
    if (audience === "everyone") localStorage.removeItem(key(userId));
    else localStorage.setItem(key(userId), audience);
  } catch {
    /* private mode: it just isn't remembered */
  }
}
