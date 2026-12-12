import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { focusManager, QueryClient, type InfiniteData } from "@tanstack/react-query";
import type { PersistQueryClientOptions } from "@tanstack/react-query-persist-client";
import { AppState, Platform } from "react-native";

export const queryClient = new QueryClient({
  defaultOptions: {
    // Kept for a day so what was saved on the phone can show at once the next time Ember opens.
    queries: { staleTime: 30_000, gcTime: 24 * 3600_000, retry: 2, refetchOnReconnect: true },
  },
});

// Lists refresh when you come back to the app, as on the web when the tab regains focus.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (s) => focusManager.setFocused(s === "active"));
}

/**
 * Instant open: the feed, chats, stories, reels, your profile and friends are saved on the phone
 * and shown straight away when Ember opens, then quietly refreshed. Only the first page of a
 * long list is kept, so the saved copy stays small.
 */
const KEEP = new Set(["feed", "notifications", "chats", "stories", "reels", "profile", "profile-page", "friends", "friends-list", "watch", "groups-hub", "watch-cover-2", "video-frame", "privacy", "notify-messages", "chat-theme", "chat-mute", "thread"]);

export const persistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister: createAsyncStoragePersister({ storage: AsyncStorage, key: "ember.cache.v1", throttleTime: 2000 }),
  maxAge: 24 * 3600_000,
  // A new app version with a different shape of data starts fresh.
  buster: "2",
  dehydrateOptions: {
    shouldDehydrateQuery: (q) => q.state.status === "success" && KEEP.has(String(q.queryKey[0])),
    serializeData: (data: unknown) => {
      const d = data as InfiniteData<unknown> | undefined;
      return d && Array.isArray(d.pages) && d.pages.length > 1
        ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) }
        : data;
    },
  },
};
