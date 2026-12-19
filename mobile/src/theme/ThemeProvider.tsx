import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { palette, type Colors, type Scheme } from "./tokens";

export type ThemePref = "system" | "light" | "dark";

/** Ember Pro's colour choices for buttons, links and highlights (clay is everyone's). */
export const ACCENTS = {
  clay: { label: "Clay", light: "hsl(15, 52%, 43%)", dark: "hsl(16, 55%, 62%)" },
  ocean: { label: "Ocean", light: "hsl(205, 60%, 38%)", dark: "hsl(205, 60%, 62%)" },
  forest: { label: "Forest", light: "hsl(150, 40%, 32%)", dark: "hsl(150, 38%, 55%)" },
  plum: { label: "Plum", light: "hsl(290, 30%, 40%)", dark: "hsl(290, 32%, 66%)" },
  gold: { label: "Gold", light: "hsl(38, 70%, 38%)", dark: "hsl(40, 65%, 58%)" },
} as const;
export type Accent = keyof typeof ACCENTS;

type ThemeValue = {
  scheme: Scheme;
  colors: Colors;
  pref: ThemePref;
  setPref: (p: ThemePref) => void;
  accent: Accent;
  setAccent: (a: Accent) => void;
};

const KEY = "ember.theme";
const ACCENT_KEY = "ember.accent";
const ThemeContext = createContext<ThemeValue | null>(null);

/** Light, dark or the phone's setting (the default), remembered on the phone. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>("system");
  const [accent, setAccentState] = useState<Accent>("clay");

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => {
      if (v === "light" || v === "dark" || v === "system") setPrefState(v);
    });
    AsyncStorage.getItem(ACCENT_KEY).then((v) => {
      if (v && v in ACCENTS) setAccentState(v as Accent);
    });
  }, []);

  const scheme: Scheme = pref === "system" ? (system === "dark" ? "dark" : "light") : pref;
  const colors = useMemo<Colors>(
    () => (accent === "clay" ? palette[scheme] : { ...palette[scheme], primary: ACCENTS[accent][scheme], brand: ACCENTS[accent][scheme] }),
    [scheme, accent]
  );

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
      accent,
      setAccent: (a) => {
        setAccentState(a);
        AsyncStorage.setItem(ACCENT_KEY, a).catch(() => {});
      },
    }),
    [scheme, colors, pref, accent]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const v = useContext(ThemeContext);
  if (!v) throw new Error("useTheme outside ThemeProvider");
  return v;
}
