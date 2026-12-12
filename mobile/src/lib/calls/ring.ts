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

/**
 * Ember's own ringback: a soft three-note chime every few seconds while you wait for them to
 * pick up, in place of the phone's harsh beep. Stops when they answer or the call ends.
 */
let ringback: import("expo-audio").AudioPlayer | null = null;
export const startRingback = () => {
  try {
    const { createAudioPlayer } = require("expo-audio") as typeof import("expo-audio");
    ringback ??= createAudioPlayer(require("../../../assets/sounds/ringback.wav"));
    ringback.loop = true;
    ringback.volume = 0.7;
    ringback.seekTo(0);
    ringback.play();
  } catch {
    /* no ringback here */
  }
};
export const stopRingback = () => {
  try {
    ringback?.pause();
  } catch {
    /* fine */
  }
};
