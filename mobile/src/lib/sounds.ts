/**
 * Ember's five sounds, one soft family (each under 150 ms, around -18 dB). They play only on
 * moments that finish something, never on plain navigation, and stay quiet when the phone is
 * on silent. Preloaded at start so they play the instant they're asked for.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import { Platform } from "react-native";
import { getPrefs } from "./prefs";

const SOURCES = {
  like: require("../../assets/sounds/like.wav"),
  send: require("../../assets/sounds/send.wav"),
  receive: require("../../assets/sounds/receive.wav"),
  posted: require("../../assets/sounds/posted.wav"),
  pop: require("../../assets/sounds/pop.wav"),
};

export type SoundName = keyof typeof SOURCES;

/** Send and Posted follow the "key moments" setting; the rest follow "sounds on taps". */
const KEY_SOUNDS: SoundName[] = ["send", "posted"];

let players: Partial<Record<SoundName, AudioPlayer>> = {};

export function preloadSounds() {
  if (Platform.OS === "web" || Object.keys(players).length) return;
  // Mix with whatever else is playing, and respect the silent switch.
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: "mixWithOthers" }).catch(() => {});
  players = Object.fromEntries(
    (Object.keys(SOURCES) as SoundName[]).map((name) => [name, createAudioPlayer(SOURCES[name])])
  );
}

export function playSound(name: SoundName) {
  const prefs = getPrefs();
  if (KEY_SOUNDS.includes(name) ? !prefs.keySounds : !prefs.tapSounds) return;
  const p = players[name];
  if (!p) return;
  try {
    p.seekTo(0);
    p.play();
  } catch {
    // A sound is never worth an error.
  }
}
