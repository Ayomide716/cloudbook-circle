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
  canRingFullScreen(): boolean;
  openFullScreenSettings(): void;
  addListener(event: "onCallAction", fn: (a: Action) => void): EventSubscription;
  addListener(event: "onPictureInPicture", fn: (e: { active: boolean }) => void): EventSubscription;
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
const PIP_ON = false;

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
  canRingFullScreen: () => safe(() => native?.canRingFullScreen() ?? true, true),
  openFullScreenSettings: () => safe(() => native?.openFullScreenSettings(), undefined),
  onAction: (fn: (a: Action) => void) => native?.addListener("onCallAction", fn) ?? { remove() {} },
  onPip: (fn: (active: boolean) => void) => native?.addListener("onPictureInPicture", (e) => fn(e.active)) ?? { remove() {} },
};
