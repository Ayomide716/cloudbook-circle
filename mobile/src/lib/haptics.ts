/**
 * Ember's three strengths of touch, plus the few notifications, as in the blueprint's table.
 * A tick says "I heard you", a light tap says "something changed", success says "done".
 * One haptic per gesture: never a tick and an impact on the same tap.
 *
 * On Android these use the system's own haptic constants, so they follow the phone's
 * "Touch feedback" setting and feel like the rest of the phone.
 */
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

const android = Platform.OS === "android";
const web = Platform.OS === "web";
const A = Haptics.AndroidHaptics;

function run(androidType: Haptics.AndroidHaptics, ios: () => Promise<void>) {
  if (web) return;
  (android ? Haptics.performAndroidHapticsAsync(androidType) : ios()).catch(() => {});
}

export const haptic = {
  /** Tabs, chips, segmented controls, a threshold crossed, each reaction face passed. */
  tick: () => run(A.Segment_Tick, () => Haptics.selectionAsync()),
  /** A switch, pull to refresh passing the line, sending, a sheet snapping, a like. */
  light: () => run(A.Context_Click, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** A like settling. */
  soft: () => run(A.Clock_Tick, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)),
  /** Long-press for reactions, starting a voice note. */
  medium: () => run(A.Long_Press, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  /** Posted, a QR code scanned. */
  success: () => run(A.Confirm, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Delete or block confirmed, a voice note cancelled. */
  warning: () => run(A.Reject, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  /** An error toast. */
  error: () => run(A.Reject, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
