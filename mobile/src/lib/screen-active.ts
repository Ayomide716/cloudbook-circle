import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Whether Ember is in front (not in the background, not behind the lock screen). */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

/**
 * Whether this screen is the one you're looking at: its path is the current one (no other tab,
 * no screen pushed on top) and the app is in front. Videos play only while this is true.
 */
export function useScreenActive(path: string) {
  const pathname = usePathname();
  const app = useAppActive();
  return app && pathname === path;
}
