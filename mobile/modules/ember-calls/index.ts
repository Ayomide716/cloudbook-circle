import { Platform } from "react-native";
import { requireOptionalNativeModule, type EventSubscription } from "expo-modules-core";

type Action = { action: "answer" | "open" | "decline" | "hangup" | "hold" | "unhold" | "return" | "button"; payload: string };
type Native = {
  takePendingAction(): Action | null;
  showIncomingCall(callerId: string, name: string, isVideo: boolean, payload: string): void;
  cancelIncomingCall(callerId: string): void;
  setShowOverLockScreen(on: boolean): void;
  startOngoingCall(name: string, isVideo: boolean): void;
  stopOngoingCall(): void;
  setHeadsetButtons?(on: boolean): void;
  setAutoPictureInPicture(enabled: boolean, width: number, height: number): void;
  enterPictureInPicture(): void;
  setPipActions?(actions: string[]): void;
  canRingFullScreen(): boolean;
  openFullScreenSettings(): void;
  addListener(event: "onCallAction", fn: (a: Action) => void): EventSubscription;
  addListener(event: "onPictureInPicture", fn: (e: { active: boolean }) => void): EventSubscription;
  addListener(event: "onPipAction", fn: (e: { action: PipAction }) => void): EventSubscription;
};

/** Ember's own Android call module (calls like WhatsApp). Missing on the web and in Expo Go. */
const native = Platform.OS === "android" ? requireOptionalNativeModule<Native>("EmberCalls") : null;

const safe = <T>(run: () => T, fallback: T): T => {
  try {
    return run();
  } catch {
    return fallback;
  }
};

export type CallAction = Action;
// The floating window came back with the APK that added its buttons (setPipActions): on the
// earlier APK it didn't show cleanly, so it stays off there.
const PIP_ON = !!native?.setPipActions;
export type PipAction = "play" | "pause" | "hangup" | "mute" | "unmute";

export const nativeCalls = {
  available: !!native,
  takePendingAction: () => safe(() => native?.takePendingAction() ?? null, null),
  showIncoming: (callerId: string, name: string, isVideo: boolean, payload: object) =>
    safe(() => {
      if (!native) return false;
      native.showIncomingCall(callerId, name, isVideo, JSON.stringify(payload));
      return true;
    }, false),
  cancelIncoming: (callerId: string) => safe(() => native?.cancelIncomingCall(callerId), undefined),
  showOverLockScreen: (on: boolean) => safe(() => native?.setShowOverLockScreen(on), undefined),
  startOngoing: (name: string, isVideo: boolean) => safe(() => native?.startOngoingCall(name, isVideo), undefined),
  stopOngoing: () => safe(() => native?.stopOngoingCall(), undefined),
  headsetButtons: (on: boolean) => safe(() => native?.setHeadsetButtons?.(on), undefined),
  // The floating window is switched off for now (Dec 12): it didn't show cleanly on APK 111. It
  // comes back with the next APK, which fixes it properly. Set PIP_ON to true to bring it back.
  autoPip: (enabled: boolean, width = 9, height = 16) =>
    safe(() => native?.setAutoPictureInPicture(PIP_ON && enabled, width, height), undefined),
  enterPip: () => safe(() => (PIP_ON ? native?.enterPictureInPicture() : undefined), undefined),
  pipAvailable: PIP_ON,
  /** The floating window's buttons for what's showing now (up to three). */
  pipActions: (actions: PipAction[]) => safe(() => native?.setPipActions?.(actions), undefined),
  onPipAction: (fn: (a: PipAction) => void) => native?.addListener("onPipAction", (e) => fn(e.action)) ?? { remove() {} },
  canRingFullScreen: () => safe(() => native?.canRingFullScreen() ?? true, true),
  openFullScreenSettings: () => safe(() => native?.openFullScreenSettings(), undefined),
  onAction: (fn: (a: Action) => void) => native?.addListener("onCallAction", fn) ?? { remove() {} },
  onPip: (fn: (active: boolean) => void) => native?.addListener("onPictureInPicture", (e) => fn(e.active)) ?? { remove() {} },
};
