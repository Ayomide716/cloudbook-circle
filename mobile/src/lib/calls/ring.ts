/** The phone's own ringtone and buzz for an incoming call, and the ringback a caller hears. */
import InCallManager from "react-native-incall-manager";

export const startRingtone = () => {
  try {
    InCallManager.startRingtone("_DEFAULT_", [0, 500, 700, 500], "playback", 45);
  } catch {
    /* no ringtone here */
  }
};
export const stopRingtone = () => {
  try {
    InCallManager.stopRingtone();
  } catch {
    /* fine */
  }
};
