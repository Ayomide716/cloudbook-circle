/**
 * Voice notes play here, not in the bubble, as on WhatsApp: start one and it keeps playing when
 * you leave the chat and move around Ember, with a bar at the top saying whose it is. Only one
 * plays at a time in all of Ember: starting another (in any chat), or any other sound, stops it.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from "expo-audio";
import { PermissionsAndroid, Platform } from "react-native";
import { useSyncExternalStore } from "react";
import { closeMini } from "./mini-player";
import { nowPlaying, stoppedPlaying } from "./now-playing";

export type VoiceNow = {
  /** The voice note's address. */
  uri: string;
  /** Whose it is ("You" for your own) and the chat it's in, for the bar at the top. */
  who: string;
  chat: string;
  playing: boolean;
  at: number;
  duration: number;
  rate: number;
  finished: boolean;
  /** Getting ready to play (the sound is loading). */
  loading: boolean;
  /** It couldn't be loaded, even after trying again. */
  failed: boolean;
};

const ID = "voice-note";

/** The voice note to play when one ends (the next message in the chat, if it's one too). */
export type NextVoice = { uri: string; who: string; chat: string; duration?: number };
let nextOf: ((uri: string) => NextVoice | null) | null = null;
/** The open chat says which voice note follows which; returns a function to stop. */
export function setNextVoice(fn: (uri: string) => NextVoice | null) {
  nextOf = fn;
  return () => {
    if (nextOf === fn) nextOf = null;
  };
}
let player: AudioPlayer | null = null;
let state: VoiceNow | null = null;
// Play once the sound has loaded: play() before that was sometimes ignored, so a tap did nothing.
let wantPlay = false;
let loaded = false;
let watchdog: ReturnType<typeof setTimeout> | undefined;
let retried = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<VoiceNow>) => {
  if (!state) return;
  state = { ...state, ...patch };
  emit();
};

function ensure(): AudioPlayer {
  if (player) return player;
  player = createAudioPlayer(null, { updateInterval: 100 });
  player.addListener("playbackStatusUpdate", (s: AudioStatus) => {
    if (!state) return;
    if (s.isLoaded && !loaded) onLoaded();
    const next: Partial<VoiceNow> = {
      playing: s.playing,
      at: s.currentTime || 0,
      duration: s.duration || state.duration,
      finished: s.didJustFinish || state.finished,
    };
    if (s.didJustFinish) {
      next.playing = false;
      stoppedPlaying(ID);
    }
    set(next);
    // Voice notes in a row play one after another, at the same speed.
    if (s.didJustFinish && state) {
      const following = nextOf?.(state.uri);
      const rate = state.rate;
      if (following) setTimeout(() => playVoice({ ...following, rate }), 300);
      else {
        try {
          player?.setActiveForLockScreen(false);
        } catch {
          // Nothing on the lock screen to clear.
        }
      }
    }
  });
  return player;
}

const clean = (uri: string) => uri.split("#")[0];

/** Plays a voice note (or carries on with it), stopping whatever else was playing. */
export function playVoice(v: { uri: string; who: string; chat: string; rate?: number; duration?: number }) {
  const p = ensure();
  const uri = clean(v.uri);
  if (!state || state.uri !== uri || state.failed) {
    state = {
      uri,
      who: v.who,
      chat: v.chat,
      playing: false,
      at: 0,
      duration: v.duration ?? 0,
      rate: v.rate ?? 1,
      finished: false,
      loading: true,
      failed: false,
    };
    emit();
    retried = false;
    load(uri);
    nowPlaying(ID, () => pauseVoice());
    closeMini();
    wantPlay = true;
    return;
  } else if (state.finished || (state.duration && state.at >= state.duration - 0.2)) {
    p.seekTo(0);
    set({ at: 0, finished: false });
  }
  nowPlaying(ID, () => pauseVoice());
  closeMini();
  wantPlay = true;
  if (!loaded) return;
  p.setPlaybackRate(state!.rate);
  keepPlayingInBackground(p, state!.who);
  p.play();
  set({ playing: true, finished: false });
}

/**
 * A voice note keeps playing after you leave Ember or lock the phone (on the APK with background
 * playback), with its controls on the lock screen. Quietly does nothing on older APKs.
 */
let canBackground: boolean | null = null;
async function backgroundAllowed() {
  // Playing on in the background needs Android's media-playback service, which only the APK
  // that declares its permission (1.0.3 on) has; starting it without would close Ember.
  if (canBackground === null) {
    canBackground =
      Platform.OS === "android"
        ? await PermissionsAndroid.check("android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" as never).catch(() => false)
        : true;
  }
  return canBackground;
}

function keepPlayingInBackground(p: AudioPlayer, who: string) {
  backgroundAllowed().then((ok) => {
    if (!ok) return;
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: "doNotMix" }).catch(() => {});
    try {
      p.setActiveForLockScreen(true, { title: "Voice message", artist: who });
    } catch {
      // No lock-screen controls on this APK.
    }
  });
}

function onLoaded() {
  if (loaded || !state) return;
  loaded = true;
  clearTimeout(watchdog);
  clearInterval(poll);
  if (wantPlay) {
    player?.setPlaybackRate(state.rate);
    player?.play();
  }
  set({ loading: false, failed: false });
}

let poll: ReturnType<typeof setInterval> | undefined;

/** Loads the sound; if it hasn't loaded in a few seconds, tries once more, then says it failed. */
function load(uri: string) {
  loaded = false;
  const p = ensure();
  p.replace({ uri });
  clearTimeout(watchdog);
  clearInterval(poll);
  // The player says when it's loaded, but not always as an event: looked at too.
  poll = setInterval(() => {
    if (p.isLoaded) onLoaded();
  }, 150);
  watchdog = setTimeout(() => {
    clearInterval(poll);
    if (loaded || !state || state.uri !== uri) return;
    if (!retried) {
      retried = true;
      load(uri);
      return;
    }
    wantPlay = false;
    stoppedPlaying(ID);
    set({ loading: false, failed: true, playing: false });
  }, 6000);
}

export function pauseVoice() {
  wantPlay = false;
  player?.pause();
  set({ playing: false });
}

export function seekVoice(uri: string, seconds: number) {
  if (!state || state.uri !== clean(uri)) return;
  player?.seekTo(seconds);
  set({ at: seconds, finished: false });
}

export function setVoiceRate(uri: string, rate: number) {
  if (!state || state.uri !== clean(uri)) return;
  player?.setPlaybackRate(rate);
  set({ rate });
}

/** Closes it: the bar goes away. */
export function stopVoice() {
  wantPlay = false;
  clearTimeout(watchdog);
  clearInterval(poll);
  player?.pause();
  stoppedPlaying(ID);
  state = null;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** What's playing now (or paused), for the bar at the top. */
export function useVoiceNow() {
  return useSyncExternalStore(subscribe, () => state);
}

/** This voice note's state, if it's the one in the player. */
export function useVoiceFor(uri: string) {
  const u = clean(uri);
  return useSyncExternalStore(subscribe, () => (state && state.uri === u ? state : null));
}
