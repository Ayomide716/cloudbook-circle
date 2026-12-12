/**
 * Ember buzzes on a few moments only, as the big apps do: a like, a long press (reactions,
 * a message's menu, holding to record or to speed up a reel) and pull to refresh. Ordinary
 * taps stay quiet.
 *
 * On Android this drives the vibration motor directly (expo-haptics' impact), because the
 * system's touch-feedback constants do nothing on phones with "Touch feedback" off, which is
 * why the earlier taps never fired.
 */
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const web = Platform.OS === "web";

function buzz(style: Haptics.ImpactFeedbackStyle) {
  if (web) return;
  Haptics.impactAsync(style).catch(() => {});
}

export const haptic = {
  /** A like, or a reaction picked. */
  like: () => buzz(Haptics.ImpactFeedbackStyle.Light),
  /** A long press taking hold. */
  hold: () => buzz(Haptics.ImpactFeedbackStyle.Medium),
  /** The highlighted reaction changing as a finger slides across the row. */
  tick: () => buzz(Haptics.ImpactFeedbackStyle.Light),
  /** Pull to refresh starting. */
  refresh: () => buzz(Haptics.ImpactFeedbackStyle.Light),
  /** Switching a tab, a toggle or a segmented choice. */
  select: () => {
    if (!web) Haptics.selectionAsync().catch(() => {});
  },
  /** A message sent, a post published. */
  send: () => buzz(Haptics.ImpactFeedbackStyle.Soft),
  /** Something saved or done. */
  success: () => {
    if (!web) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  /** Something went wrong, or a delete. */
  warn: () => {
    if (!web) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  },
};
