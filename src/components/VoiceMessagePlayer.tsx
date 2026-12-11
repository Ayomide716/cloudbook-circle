import { useState, useRef, useEffect, useCallback } from "react";
import { Play, Pause, Mic } from "@/components/icons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMyProfile } from "@/hooks/use-my-profile";
import { cn } from "@/lib/utils";
import { fallbackPeaks, loadPeaks } from "@/lib/waveform";

interface VoiceMessagePlayerProps {
  audioUrl: string;
  /** Seconds, if known (recordings in some browsers don't report their own length). */
  duration?: number;
  isOwnMessage?: boolean;
  /** Who sent it: their photo sits beside the note with a small mic, as on WhatsApp. */
  avatarUrl?: string | null;
  name?: string | null;
}

const BARS = 34;
const HEARD_KEY = "ember:voice-heard";
const hasHeard = (url: string) => {
  try { return (JSON.parse(localStorage.getItem(HEARD_KEY) || "[]") as string[]).includes(url); } catch { return false; }
};
const rememberHeard = (url: string) => {
  try {
    const list = (JSON.parse(localStorage.getItem(HEARD_KEY) || "[]") as string[]).filter((u) => u !== url);
    localStorage.setItem(HEARD_KEY, JSON.stringify([url, ...list].slice(0, 300)));
  } catch { /* not remembered */ }
};
const SPEEDS = [1, 1.5, 2] as const;

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

/**
 * A voice note, laid out as on WhatsApp: the sender's photo with a small mic (clay until you've
 * played someone else's note), a play button, the recording's waveform with a handle that rides
 * along as it plays (tap or drag to jump), and the time. While it plays, the photo turns into a
 * 1× / 1.5× / 2× speed button.
 */
const VoiceMessagePlayer = ({ audioUrl, duration, isOwnMessage, avatarUrl, name }: VoiceMessagePlayerProps) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const waveRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(duration || 0);
  const [peaks, setPeaks] = useState<number[]>(() => fallbackPeaks(audioUrl, BARS));
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [scrubbing, setScrubbing] = useState(false);
  // Whether you've played it (remembered on this phone), for the "not played yet" dot.
  const [heard, setHeard] = useState(() => hasHeard(audioUrl));
  const markHeard = () => { if (!heard) { setHeard(true); rememberHeard(audioUrl); } };

  // The real shape of the recording, once it's downloaded (the placeholder shows until then).
  // Only for voice notes near the screen, so a long chat doesn't download all of them at once.
  const [near, setNear] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    loadPeaks(audioUrl, BARS).then((result) => {
      if (cancelled || !result) return;
      setPeaks(result.peaks);
      if (!duration && result.duration) setAudioDuration((d) => (Number.isFinite(d) && d > 0 ? d : result.duration));
    });
    return () => { cancelled = true; };
  }, [audioUrl, duration, near]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setCurrentTime(audio.currentTime);
    const onMeta = () => {
      if (!duration && Number.isFinite(audio.duration) && audio.duration > 0) setAudioDuration(audio.duration);
    };
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      // The next voice note in the chat plays on by itself, as on WhatsApp.
      const all = Array.from(document.querySelectorAll<HTMLAudioElement>("audio[data-voice-note]"));
      const next = all[all.indexOf(audio) + 1];
      if (next) { next.playbackRate = audio.playbackRate; void next.play().catch(() => {}); }
    };
    const onPause = () => setIsPlaying(false);
    const onPlay = () => {
      setIsPlaying(true);
      // One at a time: starting this one stops any other.
      document.querySelectorAll<HTMLAudioElement>("audio[data-voice-note]").forEach((a) => { if (a !== audio && !a.paused) a.pause(); });
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("play", onPlay);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("play", onPlay);
    };
  }, [duration]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.playbackRate = speed;
      void audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  };

  /** Jumps to the point of the waveform under the finger or pointer. */
  const seekTo = useCallback((clientX: number) => {
    const audio = audioRef.current;
    const wave = waveRef.current;
    if (!audio || !wave || !audioDuration) return;
    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const time = ratio * audioDuration;
    try { audio.currentTime = time; } catch { /* not seekable yet */ }
    setCurrentTime(time);
  }, [audioDuration]);

  const progress = audioDuration > 0 ? Math.min(1, currentTime / audioDuration) : 0;
  const started = isPlaying || currentTime > 0;
  const showTime = started ? currentTime : audioDuration;
  // WhatsApp's colours, in Ember's: a note you haven't played yet is clay; played or yours, ink.
  const fresh = !isOwnMessage && !heard;
  const me = useMyProfile();
  const face = isOwnMessage ? me?.avatar_url ?? avatarUrl : avatarUrl;
  const faceName = isOwnMessage ? me?.full_name ?? name : name;

  // The waveform's bars; drawn twice (faint, then full colour clipped to how far it's played)
  // so the colour fills smoothly instead of one bar at a time.
  const bars = (tone: string) => peaks.map((peak, i) => (
    <span key={i} className={cn("w-[3px] shrink-0 rounded-full", tone)} style={{ height: `${Math.max(12, Math.round(peak * 100))}%` }} />
  ));

  // The sender's photo with a small mic, as on WhatsApp; while it plays, the speed button takes
  // its place so the speed is a thumb away.
  const side = (
    <div className="relative h-11 w-11 shrink-0">
      {started ? (
        <button
          type="button"
          onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])}
          aria-label={`Playback speed ${speed} times`}
          className={cn(
            "press absolute inset-0 m-auto flex h-7 w-11 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums animate-in fade-in-0 zoom-in-90",
            isOwnMessage ? "bg-white/20 text-white" : "bg-foreground/10 text-foreground"
          )}
        >
          {speed}×
        </button>
      ) : (
        <>
          <Avatar className="h-11 w-11">
            <AvatarImage src={face || undefined} alt="" />
            <AvatarFallback className={cn("text-sm", isOwnMessage && "bg-white/20 text-white")}>{faceName?.[0]?.toUpperCase() || <Mic className="h-5 w-5" />}</AvatarFallback>
          </Avatar>
          <span
            className={cn(
              "absolute -bottom-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full",
              isOwnMessage ? "-left-0.5" : "-right-0.5",
              fresh ? "bg-primary text-primary-foreground" : isOwnMessage ? "bg-white text-foreground" : "bg-card text-muted-foreground ring-1 ring-border"
            )}
            aria-hidden="true"
          >
            <Mic className="h-[11px] w-[11px]" fill="currentColor" />
          </span>
        </>
      )}
    </div>
  );

  return (
    <div ref={boxRef} className={cn("flex w-[248px] max-w-full items-center gap-2 py-1", isOwnMessage && "flex-row-reverse")}>
      <audio ref={audioRef} src={audioUrl} preload="metadata" className="hidden" data-voice-note="" />

      {side}

      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <button
          type="button"
          onClick={() => { markHeard(); togglePlayback(); }}
          aria-label={isPlaying ? "Pause voice message" : "Play voice message"}
          className={cn(
            "press flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            isOwnMessage ? "text-white" : fresh ? "text-primary" : "text-foreground/75"
          )}
        >
          {isPlaying ? <Pause className="h-[26px] w-[26px]" fill="currentColor" /> : <Play className="ml-0.5 h-[26px] w-[26px]" fill="currentColor" />}
        </button>

        <div className="flex min-w-0 flex-1 flex-col">
          <div
            ref={waveRef}
            role="slider"
            tabIndex={0}
            aria-label="Voice message position"
            aria-valuemin={0}
            aria-valuemax={Math.round(audioDuration)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(audioDuration)}`}
            className="relative h-7 cursor-pointer touch-none rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
            // Keep the drag from also swiping the message (swipe to reply).
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setScrubbing(true);
              markHeard();
              seekTo(e.clientX);
            }}
            onPointerMove={(e) => { if (scrubbing) seekTo(e.clientX); }}
            onPointerUp={() => setScrubbing(false)}
            onPointerCancel={() => setScrubbing(false)}
            onKeyDown={(e) => {
              const audio = audioRef.current;
              if (!audio || !audioDuration) return;
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const time = Math.min(audioDuration, Math.max(0, audio.currentTime + (e.key === "ArrowRight" ? 5 : -5)));
                audio.currentTime = time;
                setCurrentTime(time);
              }
            }}
          >
            <div className="absolute inset-0 flex items-center justify-between" aria-hidden="true">
              {bars(isOwnMessage ? "bg-white/35" : fresh ? "bg-primary/35" : "bg-foreground/20")}
            </div>
            <div
              className="absolute inset-0 flex items-center justify-between"
              style={{ clipPath: `inset(0 ${100 - progress * 100}% 0 0)`, transition: scrubbing || !isPlaying ? "none" : "clip-path 0.25s linear" }}
              aria-hidden="true"
            >
              {bars(isOwnMessage ? "bg-white" : fresh ? "bg-primary" : "bg-foreground/75")}
            </div>
            {/* The handle you drag, riding the waveform as it plays. */}
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-sm transition-transform",
                isOwnMessage ? "bg-white" : fresh ? "bg-primary" : "bg-foreground",
                scrubbing && "scale-125"
              )}
              style={{ left: `${Math.max(1.5, progress * 100)}%`, transition: scrubbing || !isPlaying ? "transform 150ms" : "left 0.25s linear, transform 150ms" }}
            />
          </div>
          <span className={cn("text-[11px] font-medium tabular-nums leading-4", isOwnMessage ? "text-white/75" : "text-muted-foreground")}>
            {formatTime(showTime)}
          </span>
        </div>
      </div>
    </div>
  );
};

export default VoiceMessagePlayer;
