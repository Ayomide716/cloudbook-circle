/**
 * The soft lofi loop under Ember Wrapped: it fades in quietly, loops, pauses when you leave the
 * app, and fades out when you close Wrapped. The speaker button turns it off, and Ember remembers.
 * It plays through the phone's media volume, so turning that down quiets it too.
 */
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";

const TRACK = require("../../assets/sounds/wrapped-lofi.m4a");
/** Well under full: it sits under Wrapped rather than over it. */
const LEVEL = 0.22;

function fade(player: AudioPlayer, to: number, ms: number, done?: () => void) {
  const from = player.volume;
  const start = Date.now();
  const id = setInterval(() => {
    const t = Math.min(1, (Date.now() - start) / ms);
    // Ease in and out, so there's no sudden step in volume.
    const k = t * t * (3 - 2 * t);
    try {
      player.volume = from + (to - from) * k;
    } catch {
      clearInterval(id);
      return;
    }
    if (t >= 1) {
      clearInterval(id);
      done?.();
    }
  }, 50);
  return () => clearInterval(id);
}

export function useWrappedMusic(on: boolean) {
  const player = useRef<AudioPlayer | null>(null);
  const stopFade = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!on) return;
    let p: AudioPlayer;
    try {
      p = createAudioPlayer(TRACK);
    } catch {
      return;
    }
    player.current = p;
    p.loop = true;
    p.volume = 0;
    p.play();
    stopFade.current = fade(p, LEVEL, 2500);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") {
        p.play();
        stopFade.current?.();
        stopFade.current = fade(p, LEVEL, 1200);
      } else p.pause();
    });
    return () => {
      sub.remove();
      stopFade.current?.();
      player.current = null;
      fade(p, 0, 600, () => {
        try {
          p.pause();
          p.remove();
        } catch {
          /* already gone */
        }
      });
    };
  }, [on]);
}
