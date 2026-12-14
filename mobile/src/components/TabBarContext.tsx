import { createContext, useContext } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SharedValue } from "react-native-reanimated";

/** The floating tab bar's height when full, and its gap above the gesture bar. */
export const TAB_BAR_HEIGHT = 62;
export const TAB_BAR_SLIM_HEIGHT = 50;
export const TAB_BAR_GAP = 12;

/** 1 while the bar is slimmed (scrolling down), 0 when full. Screens inside the tabs drive it. */
export const TabBarContext = createContext<{ slim: SharedValue<number> } | null>(null);

export function useTabBar() {
  return useContext(TabBarContext);
}

/** Room to leave at the bottom of a page so nothing hides under the tab bar or the gesture bar. */
export function useBottomSpace() {
  const insets = useSafeAreaInsets();
  const inTabs = !!useContext(TabBarContext);
  return inTabs ? insets.bottom + TAB_BAR_GAP + TAB_BAR_HEIGHT + 16 : insets.bottom + 24;
}
