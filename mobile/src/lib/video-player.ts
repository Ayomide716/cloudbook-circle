/**
 * expo-video's player with a cap on how much video it holds in memory. Android's default lets a
 * player hold up to about 130 MB ahead, and a video straight from the phone's camera (high
 * quality, not yet shrunk) filled that and closed Ember (Sentry EMBER-MOBILE-W, ExoPlayer ran out
 * of memory). 16 MB is still well over a minute of a normal 720p video.
 */
import { useVideoPlayer as useExpoVideoPlayer, type VideoPlayer, type VideoSource } from "expo-video";
import { useRef } from "react";
import { hlsFor } from "./hls";

const BUFFER = { maxBufferBytes: 16 * 1024 * 1024, preferredForwardBufferDuration: 15, minBufferForPlayback: 2 };

/** The HLS copy when Ember's video server has one ready (decided once, so a playing video never switches). */
function withHls(source: VideoSource): VideoSource {
  if (typeof source === "string") return hlsFor(source) ?? source;
  if (source && typeof source === "object" && "uri" in source && typeof source.uri === "string") {
    const hls = hlsFor(source.uri);
    return hls ? { ...source, uri: hls, contentType: "hls" } : source;
  }
  return source;
}

/** Keeps the caller's latest options with the address chosen first. */
function withSource(source: VideoSource, chosen: VideoSource): VideoSource {
  if (chosen && typeof chosen === "object" && source && typeof source === "object" && "uri" in chosen && "uri" in source && chosen.uri !== source.uri)
    return { ...source, uri: chosen.uri, contentType: "hls" };
  return source;
}

export function useVideoPlayer(source: VideoSource, setup?: (player: VideoPlayer) => void): VideoPlayer {
  // Keyed by the address, so a source object made anew on each render keeps its first choice.
  const key = typeof source === "string" ? source : source && typeof source === "object" && "uri" in source ? String(source.uri) : "";
  const picked = useRef<{ key: string; to: VideoSource } | null>(null);
  if (!picked.current || picked.current.key !== key) picked.current = { key, to: withHls(source) };
  const use = typeof source === "string" ? picked.current.to : withSource(source, picked.current.to);
  return useExpoVideoPlayer(use, (player) => {
    try {
      player.bufferOptions = BUFFER;
    } catch {
      // Older players without these options keep their own.
    }
    setup?.(player);
  });
}
