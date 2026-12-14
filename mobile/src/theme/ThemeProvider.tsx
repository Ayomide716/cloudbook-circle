import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { palette, type Colors, type Scheme } from "./tokens";

export type ThemePref = "system" | "light" | "dark";

type ThemeValue = { scheme: Scheme; colors: Colors; pref: ThemePref; setPref: (p: ThemePref) => void };

const KEY = "ember.theme";
const ThemeContext = createContext<ThemeValue | null>(null);

/** Light, dark or the phone's setting (the default), remembered on the phone. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>("system");

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => {
      if (v === "light" || v === "dark" || v === "system") setPrefState(v);
    });
  }, []);

  const scheme: Scheme = pref === "system" ? (system === "dark" ? "dark" : "light") : pref;
  const colors = palette[scheme];

  // The window behind everything matches the page, so nothing flashes white between screens.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);

  const value = useMemo<ThemeValue>(
    () => ({
      scheme,
      colors,
      pref,
      setPref: (p) => {
        setPrefState(p);
        AsyncStorage.setItem(KEY, p).catch(() => {});
      },
    }),
    [scheme, colors, pref]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const v = useContext(ThemeContext);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
}
