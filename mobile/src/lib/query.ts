import { QueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";
import { focusManager } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 2, refetchOnReconnect: true },
  },
});

// Lists refresh when you come back to the app, as on the web when the tab regains focus.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (s) => focusManager.setFocused(s === "active"));
}
