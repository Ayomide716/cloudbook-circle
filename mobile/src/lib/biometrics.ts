/** Fingerprint, face or the phone's own PIN, through Android's biometric prompt. */
import * as LocalAuthentication from "expo-local-authentication";

/** Whether the phone has a fingerprint, face or screen lock Ember can ask for. */
export async function canLock() {
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    return level !== LocalAuthentication.SecurityLevel.NONE;
  } catch {
    return false;
  }
}

export async function unlock(reason = "Unlock Ember"): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: "Cancel",
      // The phone's PIN, pattern or password works too, like a banking app.
      disableDeviceFallback: false,
      requireConfirmation: false,
    });
    return r.success;
  } catch {
    return false;
  }
}
