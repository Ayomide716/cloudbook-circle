/**
 * Edge to edge: every screen draws behind the status bar and the gesture bar, and says what
 * it wants from them while it's on screen. The icons switch dark or light with the page and
 * the theme; full-screen media (reels, stories, the photo viewer) asks for light icons, or
 * hides the status bar altogether.
 */
import { useFocusEffect } from "expo-router";
import { NavigationBar } from "expo-navigation-bar";
import { setStatusBarHidden, setStatusBarStyle } from "expo-status-bar";
import { useCallback } from "react";
import { Platform } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";

export type BarsOptions = {
  /** "auto" follows the theme: dark icons on paper, light icons in dark mode. */
  icons?: "auto" | "light" | "dark";
  hideStatusBar?: boolean;
  hideNavigationBar?: boolean;
};

export function useSystemBars({ icons = "auto", hideStatusBar = false, hideNavigationBar = false }: BarsOptions = {}) {
  const { scheme } = useTheme();
  const style = icons === "auto" ? (scheme === "dark" ? "light" : "dark") : icons;
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(style, true);
      setStatusBarHidden(hideStatusBar, "fade");
      if (Platform.OS === "android") {
        // The navigation bar's "style" names the bar, not the icons: a light bar has dark buttons.
        NavigationBar.setStyle(style === "dark" ? "light" : "dark");
        NavigationBar.setHidden(hideNavigationBar);
      }
    }, [style, hideStatusBar, hideNavigationBar])
  );
}
