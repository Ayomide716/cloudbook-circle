import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, Film, Loader2, Pause, Play, X } from "@/components/icons";
import DarkStatusBar from "@/components/DarkStatusBar";
import { useToast } from "@/hooks/use-toast";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { REEL_MAX_SECONDS, type TrimRange } from "@/lib/video-compress";
import { cancelVideoJob, startVideoJob } from "@/lib/video-jobs";
import { REEL_PICK_MAX_SECONDS, formatSeconds, initialTrim, moveEnd, moveStart, shiftTrim } from "@/lib/reel-trim";

type Step = "pick" | "edit" | "details";
type Tool = "trim" | "cover";
const FRAMES = 8;

interface ReelComposerProps {
  userId: string;
  onClose: () => void;
  /** Post was tapped: the video job's reference (it finishes uploading in the background) and the caption. */
  onPost: (videoRef: string, caption: string | null) => Promise<void> | void;
  /** Someone who has posted a reel before goes straight to their videos, without the intro screen. */
  skipIntro?: boolean;
}

/** Waits for a video element to finish seeking to `t`. */
function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 0.01 && video.readyState >= 2) return resolve();
    const done = () => { video.removeEventListener("seeked", done); resolve(); };
    video.addEventListener("seeked", done);
    video.currentTime = t;
    window.setTimeout(done, 2500);
  });
}

/** A still from the video at `t`, as a JPEG (the reel's cover). */
async function captureFrame(video: HTMLVideoElement, t: number, maxSide = 720): Promise<Blob | null> {
  await seekTo(video, t);
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85));
}

/** Small stills along the video for the trim and cover strip. */
function useFilmstrip(src: string | null, duration: number) {
  const [frames, setFrames] = useState<string[]>([]);
  useEffect(() => {
    setFrames([]);
    if (!src || !(duration > 0)) return;
    let cancelled = false;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = src;
    (async () => {
      await new Promise<void>((resolve) => {
        video.onloadeddata = () => resolve();
        window.setTimeout(resolve, 4000);
      });
      const canvas = document.createElement("canvas");
      const out: string[] = [];
      for (let i = 0; i < FRAMES && !cancelled; i++) {
        await seekTo(video, ((i + 0.5) * duration) / FRAMES);
        const w = video.videoWidth || 9, h = video.videoHeight || 16;
        canvas.height = 128;
        canvas.width = Math.round((128 * w) / h);
        canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
        out.push(canvas.toDataURL("image/jpeg", 0.6));
        if (!cancelled) setFrames([...out]);
      }
    })();
    return () => {
      cancelled = true;
      video.removeAttribute("src");
      video.load();
    };
  }, [src, duration]);
  return frames;
}

/**
 * Making a reel, the way TikTok does it: a full-screen picker, then the video big with a trim
 * bar and a cover picker under it, then a last screen for the caption. The upload starts when
 * you reach the caption, so Post is quick.
 */
const ReelComposer = ({ userId, onClose, onPost, skipIntro = false }: ReelComposerProps) => {
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("pick");
  const [tool, setTool] = useState<Tool>("trim");
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [trim, setTrim] = useState<TrimRange>({ start: 0, end: 0 });
  const [coverAt, setCoverAt] = useState(0);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [jobRef, setJobRef] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const frames = useFilmstrip(src, duration);
  const posted = useRef(false);

  // Posted before: open the phone's video picker at once (the tap on + still counts as the
  // tap that may open it). Backing out of the picker closes the composer.
  const [showIntroFallback, setShowIntroFallback] = useState(!skipIntro);
  useEffect(() => {
    if (!skipIntro) return;
    const input = inputRef.current;
    if (!input) return;
    const onCancel = () => onClose();
    input.addEventListener("cancel", onCancel);
    input.click();
    // If the phone didn't open its picker, offer the button after a moment so nothing is stuck.
    const t = window.setTimeout(() => setShowIntroFallback(true), 1200);
    return () => { input.removeEventListener("cancel", onCancel); window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);

  // Clean up: the preview address, and an upload nobody posted.
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  useEffect(() => () => { if (jobRef && !posted.current) cancelVideoJob(jobRef); }, [jobRef]);
  useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl); }, [coverUrl]);

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    if (!picked.type.startsWith("video/")) {
      toast({ title: "That isn't a video", description: "Pick a video from your phone." });
      return;
    }
    const url = URL.createObjectURL(picked);
    const seconds = await new Promise<number>((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => resolve(v.duration);
      v.onerror = () => resolve(NaN);
      v.src = url;
    });
    if (!Number.isFinite(seconds) || seconds <= 0) {
      URL.revokeObjectURL(url);
      toast({ title: "This video can't be opened", description: "Try another one." });
      return;
    }
    if (seconds > REEL_PICK_MAX_SECONDS + 0.5) {
      URL.revokeObjectURL(url);
      toast({ title: "That video is too long", description: `Pick one under ${REEL_PICK_MAX_SECONDS / 60} minutes. You can trim it to a minute here.` });
      return;
    }
    setFile(picked);
    setSrc(url);
    setDuration(seconds);
    const t = initialTrim(seconds);
    setTrim(t);
    setCoverAt(t.start);
    setTool("trim");
    setStep("edit");
    setPlaying(true);
  };

  // The preview loops inside the trimmed part (or holds the cover frame while picking it).
  useEffect(() => {
    const v = videoRef.current;
    if (!v || step !== "edit") return;
    if (tool === "cover") {
      v.pause();
      void seekTo(v, coverAt);
      return;
    }
    const onTime = () => { if (v.currentTime >= trim.end || v.currentTime < trim.start - 0.25) v.currentTime = trim.start; };
    v.addEventListener("timeupdate", onTime);
    if (playing) void v.play().catch(() => setPlaying(false));
    else v.pause();
    return () => v.removeEventListener("timeupdate", onTime);
  }, [step, tool, trim, coverAt, playing]);

  // Dragging on the strip: a handle, the selected window, or (for the cover) the frame.
  const drag = useRef<{ kind: "start" | "end" | "window" | "cover"; x: number; trim: TrimRange } | null>(null);
  const timeAt = useCallback((clientX: number) => {
    const r = stripRef.current?.getBoundingClientRect();
    if (!r || !r.width) return 0;
    return Math.min(duration, Math.max(0, ((clientX - r.left) / r.width) * duration));
  }, [duration]);

  const onStripDown = (e: React.PointerEvent, kind: "start" | "end" | "window" | "cover") => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, trim };
    videoRef.current?.pause();
    haptic(6);
  };
  const onStripMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const v = videoRef.current;
    if (!d) return;
    const t = timeAt(e.clientX);
    if (d.kind === "cover") {
      const c = Math.min(trim.end, Math.max(trim.start, t));
      setCoverAt(c);
      if (v) v.currentTime = c;
      return;
    }
    let next = d.trim;
    if (d.kind === "start") next = moveStart(d.trim, t);
    else if (d.kind === "end") next = moveEnd(d.trim, t, duration);
    else {
      const r = stripRef.current?.getBoundingClientRect();
      next = shiftTrim(d.trim, r?.width ? ((e.clientX - d.x) / r.width) * duration : 0, duration);
    }
    setTrim(next);
    if (v) v.currentTime = d.kind === "end" ? next.end - 0.05 : next.start;
  };
  const onStripUp = () => {
    if (!drag.current) return;
    const kind = drag.current.kind;
    drag.current = null;
    if (kind !== "cover") {
      setCoverAt((c) => Math.min(trim.end, Math.max(trim.start, c)));
      const v = videoRef.current;
      if (v) v.currentTime = trim.start;
      setPlaying(true);
    }
  };

  const toDetails = async () => {
    const v = videoRef.current;
    if (!file || !v) return;
    setBusy(true);
    const at = Math.min(trim.end - 0.05, Math.max(trim.start, coverAt));
    const cover = await captureFrame(v, at);
    if (jobRef) cancelVideoJob(jobRef);
    // The whole video is kept as it is when nothing was trimmed.
    const cut = trim.start > 0.05 || trim.end < duration - 0.05 ? trim : undefined;
    setJobRef(startVideoJob(file, "post-videos", userId, { trim: cut, cover: cover ?? undefined }));
    setCoverUrl(cover ? URL.createObjectURL(cover) : null);
    v.pause();
    setBusy(false);
    setStep("details");
  };

  const backToEdit = () => {
    if (jobRef) cancelVideoJob(jobRef);
    setJobRef(null);
    setStep("edit");
    setPlaying(true);
  };

  const post = async () => {
    if (!jobRef || busy) return;
    setBusy(true);
    try {
      posted.current = true;
      await onPost(jobRef, caption.trim() || null);
    } catch {
      posted.current = false;
      setBusy(false);
    }
  };

  const pct = (t: number) => `${duration ? (t / duration) * 100 : 0}%`;
  const length = trim.end - trim.start;

  return createPortal(
    <div className={cn("fixed inset-0 z-[120] flex flex-col", step === "details" ? "bg-background text-foreground" : "bg-black text-white")} role="dialog" aria-modal="true" aria-label="New reel">
      {step !== "details" && <DarkStatusBar />}
      <input ref={inputRef} type="file" accept="video/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />

      {/* Top bar */}
      <div className="flex items-center justify-between px-2 pt-[max(env(safe-area-inset-top),0.5rem)]">
        {step === "pick" ? (
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-white/10"><X className="h-6 w-6" /></button>
        ) : (
          <button type="button" onClick={step === "edit" ? () => setStep("pick") : backToEdit} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-foreground/10"><ChevronLeft className="h-7 w-7" /></button>
        )}
        <p className="text-[15px] font-semibold">{step === "details" ? "New reel" : step === "edit" ? (tool === "trim" ? "Trim" : "Cover") : ""}</p>
        {step === "edit" ? (
          <button type="button" onClick={toDetails} disabled={busy} className="mr-1 flex h-9 items-center rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Next"}
          </button>
        ) : <span className="w-11" />}
      </div>

      {step === "pick" && showIntroFallback && (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center motion-safe:animate-in motion-safe:fade-in-0 duration-300">
          <div className="flex h-20 w-20 items-center justify-center rounded-[28px] bg-white/[0.08]"><Film className="h-9 w-9" /></div>
          <h2 className="mt-6 font-display text-[28px] leading-tight">Make a reel</h2>
          <p className="mt-2 max-w-[18rem] text-[15px] leading-relaxed text-white/60">Pick a video from your phone. Reels are up to {REEL_MAX_SECONDS} seconds, and you can trim longer ones next.</p>
          <button type="button" onClick={() => inputRef.current?.click()} className="mt-8 h-12 rounded-full bg-primary px-7 text-[15px] font-semibold text-primary-foreground active:scale-[0.98]">Choose a video</button>
        </div>
      )}

      {step === "edit" && src && (
        <>
          <button type="button" className="relative mx-3 mt-2 min-h-0 flex-1 overflow-hidden rounded-[22px] bg-white/[0.04]" onClick={() => tool === "trim" && setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"}>
            <video ref={videoRef} src={src} playsInline loop={false} muted={false} className="h-full w-full object-contain" />
            {tool === "trim" && !playing && (
              <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/40 backdrop-blur"><Play className="ml-1 h-8 w-8" /></span></span>
            )}
          </button>

          <div className="px-4 pb-[max(env(safe-area-inset-bottom),1rem)] pt-4">
            <div className="mb-3 flex items-baseline justify-between text-[13px]">
              <span className="font-semibold tabular-nums">{tool === "trim" ? `${formatSeconds(length)} selected` : "Pick the frame people see first"}</span>
              {tool === "trim" && (
                <button type="button" onClick={() => setPlaying((p) => !p)} className="flex items-center gap-1 text-white/60" aria-label={playing ? "Pause" : "Play"}>
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
              )}
            </div>

            {/* The strip: stills along the whole video, with the kept part framed */}
            <div
              ref={stripRef}
              className="relative h-16 touch-none select-none overflow-hidden rounded-xl bg-white/[0.06]"
              onPointerMove={onStripMove}
              onPointerUp={onStripUp}
              onPointerCancel={onStripUp}
              onPointerDown={(e) => tool === "cover" && (onStripDown(e, "cover"), onStripMove(e))}
            >
              <div className="absolute inset-0 flex">
                {Array.from({ length: FRAMES }, (_, i) => (
                  <div key={i} className="h-full flex-1 bg-cover bg-center" style={frames[i] ? { backgroundImage: `url(${frames[i]})` } : undefined} />
                ))}
              </div>
              {/* Outside the kept part is dimmed */}
              <div className="absolute inset-y-0 left-0 bg-black/65" style={{ width: pct(trim.start) }} />
              <div className="absolute inset-y-0 right-0 bg-black/65" style={{ left: pct(trim.end) }} />

              {tool === "trim" ? (
                <div className="absolute inset-y-0 rounded-xl border-[3px] border-white" style={{ left: pct(trim.start), width: `calc(${pct(trim.end)} - ${pct(trim.start)})` }} onPointerDown={(e) => onStripDown(e, "window")}>
                  <span className="absolute -left-[3px] inset-y-0 flex w-5 cursor-ew-resize items-center justify-center rounded-l-xl bg-white" onPointerDown={(e) => onStripDown(e, "start")} aria-label="Trim start">
                    <span className="h-5 w-[3px] rounded-full bg-black/40" />
                  </span>
                  <span className="absolute -right-[3px] inset-y-0 flex w-5 cursor-ew-resize items-center justify-center rounded-r-xl bg-white" onPointerDown={(e) => onStripDown(e, "end")} aria-label="Trim end">
                    <span className="h-5 w-[3px] rounded-full bg-black/40" />
                  </span>
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-y-[-2px] w-11 -translate-x-1/2 rounded-lg border-[3px] border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.0)]" style={{ left: `clamp(22px, ${pct(coverAt)}, calc(100% - 22px))` }}>
                  {frames.length > 0 && <div className="h-full w-full rounded-[5px] bg-cover bg-center" style={{ backgroundImage: `url(${frames[Math.min(FRAMES - 1, Math.floor((coverAt / duration) * FRAMES))]})` }} />}
                </div>
              )}
            </div>

            <div className="mt-2 flex justify-between text-[11px] tabular-nums text-white/45">
              <span>{formatSeconds(trim.start)}</span>
              <span>Up to {REEL_MAX_SECONDS}s</span>
              <span>{formatSeconds(trim.end)}</span>
            </div>

            {/* Trim or cover */}
            <div className="mx-auto mt-4 flex w-fit rounded-full bg-white/[0.08] p-1 text-[14px] font-semibold">
              {(["trim", "cover"] as const).map((t) => (
                <button key={t} type="button" onClick={() => { setTool(t); if (t === "trim") setPlaying(true); }} className={cn("h-9 rounded-full px-5 transition-colors", tool === t ? "bg-white text-black" : "text-white/70")}>
                  {t === "trim" ? "Trim" : "Cover"}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {step === "details" && (
        <div className="flex flex-1 flex-col">
          <div className="flex gap-4 border-b border-border/60 p-4">
            <textarea
              aria-label="Caption"
              autoFocus
              maxLength={300}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Describe your reel"
              className="min-h-[128px] flex-1 resize-none bg-transparent text-[16px] leading-relaxed outline-none placeholder:text-muted-foreground"
            />
            <button type="button" onClick={() => { setTool("cover"); backToEdit(); }} className="relative h-[128px] w-[72px] shrink-0 overflow-hidden rounded-xl bg-muted" aria-label="Change cover">
              {coverUrl && <img src={coverUrl} alt="" className="h-full w-full object-cover" />}
              <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-center text-[11px] font-semibold text-white">Cover</span>
            </button>
          </div>
          <div className="flex items-center justify-between px-4 py-3 text-[14px]">
            <span className="text-muted-foreground">Length</span>
            <span className="font-medium tabular-nums">{formatSeconds(length)}</span>
          </div>
          <div className="mt-auto px-4 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3">
            <button type="button" onClick={post} disabled={busy || !jobRef} className="h-12 w-full rounded-full bg-primary text-[15px] font-semibold text-primary-foreground active:scale-[0.99] disabled:opacity-60">
              {busy ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "Post"}
            </button>
            <p className="mt-2 text-center text-[12px] text-muted-foreground">It keeps uploading after you post, so you can carry on.</p>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default ReelComposer;
