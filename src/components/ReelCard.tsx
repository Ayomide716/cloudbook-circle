import { publicUrl } from "@/lib/native/platform";
import { useState, useRef, useEffect, useCallback } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import SeekFlash from "@/components/SeekFlash";
import { SEEK_SECONDS, seekBy, seekSideAt } from "@/lib/video-seek";
import { ChevronsDown, FastForward, Play, Trash2, Volume2, VolumeX, Link2, Flag, VideoOff, Download } from "@/components/icons";
import { ChatCircleDots, DotsThree, Heart, MusicNotesSimple, ShareFat } from "@phosphor-icons/react";
import { m as motion, AnimatePresence } from "framer-motion";
import { cn, friendlyError } from "@/lib/utils";
import {
  ActionMenu,
  ActionMenuContent,
  ActionMenuItem,
  ActionMenuTrigger,
} from "@/components/ui/action-menu";
import { useToast } from "@/hooks/use-toast";
import HeartBurst from "./HeartBurst";
import { haptic } from "@/lib/haptics";
import ReportDialog from "@/components/ReportDialog";
import { isUploadedMedia } from "@/lib/media-upload";
import { BLANK_POSTER } from "@/lib/video-poster";
import { useDataSaver } from "@/lib/data-saver";
import { offlineObjectUrl, offlineSupported, removeOffline, saveOffline, useOfflineVideos } from "@/lib/offline-videos";
import AnimatedCount from "@/components/AnimatedCount";

/** How small the video gets above the comment sheet: the strip left is 32% of the screen. */
const SHRUNK = 0.3;

interface ReelCardProps {
  reel: {
    id: string;
    video_url: string;
    thumbnail_url?: string | null;
    caption: string | null;
    user_id: string;
    profiles: { full_name: string | null; avatar_url: string | null };
    reel_likes: { user_id: string }[];
    reel_comments: { id: string }[];
    shares_count?: number | null;
  };
  isActive: boolean;
  /** The comment sheet is up for this reel: the video shrinks into the space above it, as on TikTok. */
  commentsOpen?: boolean;
  /** While the comment sheet is dragged down (0 to 1), the video grows back with the finger. */
  sheetDrag?: number | null;
  /** The reel after the one playing: it starts downloading now, so swiping to it plays at once. */
  isNext?: boolean;
  /** Near the one playing (the one before and the two after): its video is ready on the page,
   *  so swiping to it (or back) plays at once, as on TikTok. Others are just their picture. */
  mounted?: boolean;
  isMuted: boolean;
  currentUserId: string | null;
  onToggleMute: () => void;
  onLike: (id: string) => void;
  onComment: (id: string) => void;
  onShare: (id: string) => void;
  onDelete: (id: string) => void;
  onShowUpload: () => void;
  onVideoError: (id: string) => void;
  onNavigateToProfile?: (userId: string) => void;
  onFollow?: (userId: string) => void;
  isFollowing?: boolean;
  isPending?: boolean;
  /** Auto scroll on: when the reel ends, the next one comes up (instead of playing it again). */
  autoScroll?: boolean;
  onToggleAutoScroll?: () => void;
  onEnded?: (id: string) => void;
}

export default function ReelCard({
  reel, isActive, commentsOpen = false, sheetDrag = null, isNext = false, mounted = true, isMuted, currentUserId, autoScroll = false, onToggleAutoScroll, onEnded,
  onToggleMute, onLike, onComment, onShare, onDelete, onShowUpload, onVideoError,
  onNavigateToProfile, onFollow, isFollowing, isPending,
}: ReelCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  // Tall videos fill the screen; wider ones (landscape, square) show whole and centred on
  // black, as on TikTok, so nothing gets cropped off.
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPaused, setIsPaused] = useState(false);
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const [progress, setProgress] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [heartBurst, setHeartBurst] = useState(0);
  const isVisible = mounted;
  // Its first picture is ready (until then, the reel's picture or black, never a grey box),
  // and whether it's waiting for more of the video (a spinner after a moment, as on TikTok).
  const [ready, setReady] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const bufferTimer = useRef<number>();
  const waiting = () => { window.clearTimeout(bufferTimer.current); bufferTimer.current = window.setTimeout(() => setBuffering(true), 450); };
  const flowing = () => { window.clearTimeout(bufferTimer.current); setBuffering(false); };
  useEffect(() => () => window.clearTimeout(bufferTimer.current), []);
  useEffect(() => { if (!mounted) { setReady(false); flowing(); } }, [mounted]);
  const [reportOpen, setReportOpen] = useState(false);
  const lastTapRef = useRef(0);
  const animFrameRef = useRef<number>(0);
  const { toast } = useToast();
  const dataSaver = useDataSaver();

  const isLiked = reel.reel_likes.some(l => l.user_id === currentUserId);
  const isTikTokLink = /tiktok\.com|vt\.tiktok\.com/i.test(reel.video_url);
  // Uploaded from a phone (Supabase Storage or Cloudflare R2), not a pasted link.
  const canPlayInline = !isTikTokLink && isUploadedMedia(reel.video_url);

  // Play/pause based on active state
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    if (isActive && isVisible) {
      // Coming to it: from the start, as on TikTok.
      if (!wasActive.current && video.currentTime > 0.3) video.currentTime = 0;
      video.play().catch(() => {});
      setIsPaused(false);
    } else {
      video.pause();
    }
    wasActive.current = isActive;
  }, [isActive, isMuted, isVisible]);
  const wasActive = useRef(false);

  // Progress bar update loop (only for the reel on screen)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isActive) return;
    const update = () => {
      if (video.duration) {
        setProgress((video.currentTime / video.duration) * 100);
        if (video.buffered.length > 0) {
          setBuffered((video.buffered.end(video.buffered.length - 1) / video.duration) * 100);
        }
      }
      animFrameRef.current = requestAnimationFrame(update);
    };
    animFrameRef.current = requestAnimationFrame(update);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [isVisible, isActive]);

  const onMetadata = () => {
    const video = videoRef.current;
    const box = containerRef.current?.firstElementChild as HTMLElement | null;
    if (!video?.videoWidth || !video.videoHeight || !box?.clientHeight) return;
    const videoRatio = video.videoWidth / video.videoHeight;
    const boxRatio = box.clientWidth / box.clientHeight;
    // Cover only when cropping would cut off less than about a fifth of the picture.
    setFit(videoRatio <= boxRatio * 1.25 ? "cover" : "contain");
  };


  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) { video.play().catch(() => {}); setIsPaused(false); }
    else { video.pause(); setIsPaused(true); }
  }, []);

  // As on TikTok: a single tap pauses or plays (a small play mark shows while it's paused); the
  // sound pill at the bottom turns the sound on or off. A double tap on the left or right side
  // goes back or forward 10 seconds; in the middle it likes. Wait briefly before acting on one
  // tap so a double tap doesn't also pause.
  const [seekFlash, setSeekFlash] = useState<{ side: -1 | 1; n: number } | null>(null);
  const singleTapTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(singleTapTimer.current), []);
  const [muteFlash, setMuteFlash] = useState(0);
  const flipSound = useCallback(() => {
    onToggleMute();
    setMuteFlash((n) => n + 1);
    haptic(6);
  }, [onToggleMute]);

  // Press and hold: in the middle it pauses and clears the screen so you can see the whole
  // picture (as on Instagram); near the left or right edge it plays at double speed (as on
  // TikTok). Let go and it carries on.
  const [fast, setFast] = useState(false);
  const [held, setHeld] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>();
  const wasHeld = useRef(false);
  useEffect(() => () => clearTimeout(holdTimer.current), []);
  const startHold = (e: React.PointerEvent<HTMLElement>) => {
    wasHeld.current = false;
    clearTimeout(holdTimer.current);
    const rect = e.currentTarget.getBoundingClientRect();
    const edge = e.clientX < rect.left + rect.width * 0.22 || e.clientX > rect.right - rect.width * 0.22;
    holdTimer.current = setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.paused) return;
      wasHeld.current = true;
      if (edge) { v.playbackRate = 2; setFast(true); }
      else { v.pause(); setHeld(true); }
      haptic(10);
    }, edge ? 400 : 260);
  };
  const endHold = () => {
    clearTimeout(holdTimer.current);
    const v = videoRef.current;
    if (v) {
      v.playbackRate = 1;
      if (held && isActiveRef.current) void v.play().catch(() => {});
    }
    setFast(false);
    setHeld(false);
  };

  const handleTap = useCallback((e: React.MouseEvent<HTMLElement>) => {
    // Letting go after a hold isn't a tap.
    if (wasHeld.current) { wasHeld.current = false; return; }
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      clearTimeout(singleTapTimer.current);
      lastTapRef.current = 0;
      const side = seekSideAt(e.clientX, e.currentTarget.getBoundingClientRect());
      if (side !== 0) {
        skip(side * SEEK_SECONDS);
        setSeekFlash((f) => ({ side, n: (f?.n ?? 0) + 1 }));
        return;
      }
      if (!isLiked) onLike(reel.id);
      else haptic(12);
      setHeartBurst((n) => n + 1);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    singleTapTimer.current = setTimeout(() => {
      togglePlayPause();
      haptic(6);
    }, 240);
  }, [isLiked, reel.id, onLike, togglePlayPause]);

  // Going back (or forward) in a reel: drag along the timeline, or double-tap a side.
  const [scrub, setScrub] = useState<number | null>(null);
  const resumeAfterScrub = useRef(false);
  const ratioAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  };
  const seekTo = (ratio: number) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    video.currentTime = ratio * video.duration;
    setProgress(ratio * 100);
  };
  const startScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resumeAfterScrub.current = !video.paused;
    video.pause();
    const ratio = ratioAt(e);
    setScrub(ratio);
    seekTo(ratio);
  };
  const moveScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrub === null) return;
    const ratio = ratioAt(e);
    setScrub(ratio);
    seekTo(ratio);
  };
  const endScrub = () => {
    if (scrub === null) return;
    setScrub(null);
    if (resumeAfterScrub.current) {
      videoRef.current?.play().catch(() => {});
      setIsPaused(false);
    }
  };
  const skip = (seconds: number) => {
    const video = videoRef.current;
    if (!video || !video.duration) return;
    seekBy(video, seconds);
    setProgress((video.currentTime / video.duration) * 100);
    haptic(8);
  };
  const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  const duration = videoRef.current?.duration || 0;

  // Desktop: ← and → go back and forward 10 seconds in the reel on screen.
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); skip(-SEEK_SECONDS); }
      if (e.key === "ArrowRight") { e.preventDefault(); skip(SEEK_SECONDS); }
      if (e.key === " " || e.key === "k") { e.preventDefault(); togglePlayPause(); }
      if (e.key === "m") flipSound();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isActive, togglePlayPause, flipSound]);

  // Saved for offline: plays from the phone (instant, and without a connection).
  const offline = useOfflineVideos();
  const savedOffline = offline.some((v) => v.url === reel.video_url);
  const [localSrc, setLocalSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!savedOffline) { setLocalSrc(null); return; }
    let url: string | null = null;
    let cancelled = false;
    void offlineObjectUrl(reel.video_url).then((u) => { if (cancelled) { if (u) URL.revokeObjectURL(u); } else { url = u; setLocalSrc(u); } });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [savedOffline, reel.video_url]);
  const [saving, setSaving] = useState(false);
  const toggleOffline = async () => {
    if (savedOffline) {
      await removeOffline(reel.video_url);
      toast({ title: "Removed from offline videos" });
      return;
    }
    setSaving(true);
    toast({ title: "Saving for offline…" });
    try {
      await saveOffline(reel.video_url, reel.caption || `${reel.profiles.full_name || "Someone"}'s reel`);
      toast({ title: "Saved. Watch it any time in Menu → Offline videos" });
    } catch (e) {
      toast({ title: "Couldn't save it", description: friendlyError(e), variant: "destructive" });
    }
    setSaving(false);
  };

  const handleCopyLink = async () => {
    const url = publicUrl(`/reels/${reel.id}`);
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copied", variant: "success" });
    } catch {
      toast({ title: "Couldn't copy the link", description: url });
    }
  };

  const formatCount = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
  const [captionOpen, setCaptionOpen] = useState(false);
  const name = reel.profiles.full_name || "User";

  const followLabel = isFollowing ? "Friends" : isPending ? "Requested" : "Add friend";

  // TikTok's comment view: the video shrinks to the strip above the sheet (68% of the screen
  // tall), and follows the finger back to full size as the sheet is dragged down. Phones only.
  const phone = typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches;
  const shrunk = !!commentsOpen && isActive && phone;
  const dragging = shrunk && sheetDrag != null;
  const grow = dragging ? sheetDrag! : 0;

  // The buttons down the right edge: bare, solid white icons with a soft shadow so they read on
  // any video, as on TikTok (no glass circles, which hid the video and looked heavy).
  const railButton = "flex h-12 w-12 items-center justify-center text-white [filter:drop-shadow(0_1px_6px_rgb(0_0_0/0.45))]";
  const railCount = "-mt-0.5 text-[13px] font-semibold tabular-nums text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.55)]";
  const shares = reel.shares_count ?? 0;

  return (
    <div ref={containerRef} className="h-[100dvh] md:h-[calc(100dvh-57px)] snap-start snap-always flex items-center justify-center relative">
      <div
        className={cn(
          "reel-stage relative h-full w-full origin-top overflow-hidden bg-black md:w-[420px] md:max-h-[calc(100dvh-80px)] md:rounded-[28px] md:mx-auto md:ring-1 md:ring-white/10",
          "transition-[transform,border-radius] duration-[440ms] ease-[cubic-bezier(0.32,0.72,0,1)]",
          shrunk && "reel-shrunk max-md:rounded-[18px]",
          held && "reel-held",
          dragging && "duration-0"
        )}
        style={shrunk ? { transform: `translateY(calc(env(safe-area-inset-top, 0px) + ${10 * (1 - grow)}px)) scale(${SHRUNK + (1 - SHRUNK) * grow})` } : undefined}
      >
        {canPlayInline ? (
          <>
            {isVisible && (
              <>
              <video
                ref={videoRef}
                src={localSrc ?? reel.video_url}
                onLoadedMetadata={onMetadata}
                className={cn("absolute inset-0 h-full w-full", fit === "cover" ? "object-cover" : "object-contain object-center")}
                loop={!autoScroll}
                onEnded={() => {
                  onEnded?.(reel.id);
                  // Still here (the last reel): play it again.
                  setTimeout(() => {
                    const v = videoRef.current;
                    if (v && isActiveRef.current && v.ended) { v.currentTime = 0; void v.play().catch(() => {}); }
                  }, 700);
                }}
                playsInline
                muted={isMuted}
                // No poster: a paused video then shows its first picture (the cover below hides
                // the phone's grey box until that's ready).
                poster={reel.thumbnail_url ? undefined : BLANK_POSTER}
                // The one playing and the next ones download now, so swiping plays at once.
                // Data saver: only the reel you're watching loads.
                preload={isActive ? "auto" : dataSaver ? "none" : isNext ? "auto" : "metadata"}
                onLoadedData={() => setReady(true)}
                onWaiting={waiting}
                onStalled={waiting}
                onPlaying={flowing}
                onCanPlay={flowing}
                onError={() => onVideoError(reel.id)}
                onClick={handleTap}
                onPointerDown={startHold}
                onPointerUp={endHold}
                onPointerCancel={endHold}
                onPointerLeave={endHold}
                onContextMenu={(e) => e.preventDefault()}
              />
              </>
            )}

            {/* Until its first picture is ready: the reel's picture, or black. */}
            {(!isVisible || !ready) && (
              reel.thumbnail_url
                ? <img src={reel.thumbnail_url} alt="" aria-hidden="true" className={cn("pointer-events-none absolute inset-0 h-full w-full", fit === "cover" ? "object-cover" : "object-contain")} />
                : <div className="pointer-events-none absolute inset-0 bg-black" />
            )}
            {isActive && isVisible && (buffering || !ready) && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center" role="status" aria-label="Loading">
                <span className="h-11 w-11 animate-spin rounded-full border-[3px] border-white/25 border-t-white" />
              </div>
            )}

            {fast && (
              <div className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-30 flex justify-center md:top-6">
                <span className="flex items-center gap-1 rounded-full bg-black/55 px-3 py-1 text-sm font-semibold text-white backdrop-blur-md">
                  2× <FastForward className="h-4 w-4 fill-white" />
                </span>
              </div>
            )}

            {seekFlash && <SeekFlash key={seekFlash.n} side={seekFlash.side} />}

            {heartBurst > 0 && (
              <div className="pointer-events-none absolute inset-0 z-30">
                <HeartBurst key={heartBurst} />
              </div>
            )}

            <AnimatePresence>
              {isPaused && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0 z-10 flex items-center justify-center bg-black/10"
                  onClick={handleTap}
                >
                  {/* A quiet mark: small, see-through, no bounce. Tap again to play. */}
                  <motion.div
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
                      className="flex h-14 w-14 items-center justify-center rounded-full bg-black/30 backdrop-blur-sm"
                      aria-hidden="true"
                    >
                      <Play className="ml-0.5 h-6 w-6 fill-white/90 text-white/90" />
                    </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* The sound pill flips the sound: the speaker pops up in the middle, then fades. */}
            <AnimatePresence>
              {muteFlash > 0 && isActive && (
                <motion.div
                  key={muteFlash}
                  className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 0.9, times: [0, 0.12, 0.65, 1], ease: "easeOut" }}
                  onAnimationComplete={() => setMuteFlash(0)}
                  aria-hidden="true"
                >
                  <motion.div
                    initial={{ scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 520, damping: 24 }}
                    className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-black/40 backdrop-blur-md"
                  >
                    {isMuted ? <VolumeX className="h-7 w-7 text-white" /> : <Volume2 className="h-7 w-7 text-white" />}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
            <span className="sr-only" aria-live="polite">{muteFlash > 0 ? (isMuted ? "Sound off" : "Sound on") : ""}</span>

            {/* The time while you drag, big in the middle of the screen. */}
            {scrub !== null && duration > 0 && (
              <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                <span className="rounded-full bg-black/55 px-4 py-1.5 font-display text-xl font-medium tabular-nums text-white backdrop-blur-md">
                  {clock(scrub * duration)} <span className="text-white/60">/ {clock(duration)}</span>
                </span>
              </div>
            )}

            {/* Timeline: drag along it (or tap) to go back or forward. Thickens with a handle while you drag. */}
            <div
              role="slider"
              aria-label="Reel position"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(((scrub ?? progress / 100) || 0) * duration)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); skip(-SEEK_SECONDS); }
                if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); skip(SEEK_SECONDS); }
              }}
              onPointerDown={startScrub}
              onPointerMove={moveScrub}
              onPointerUp={endScrub}
              onPointerCancel={endScrub}
              className="reel-chrome group absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+74px)] z-20 flex h-7 cursor-pointer touch-none items-end md:bottom-0"
            >
              <div className={cn("relative w-full bg-white/20 transition-[height] duration-150", scrub !== null ? "h-[6px]" : "h-[3px] group-hover:h-[5px]")}>
                <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${buffered}%` }} />
                <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${scrub !== null ? scrub * 100 : progress}%` }} />
                <span
                  aria-hidden="true"
                  className={cn("absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-md transition-opacity", scrub !== null ? "opacity-100" : "opacity-0 group-hover:opacity-100")}
                  style={{ left: `${scrub !== null ? scrub * 100 : progress}%` }}
                />
              </div>
            </div>
          </>
        ) : (
          // A link that can't play here: a plain black screen that says so, instead of an error box.
          <div className="absolute inset-0 flex items-center justify-center bg-black">
            <div className="relative mx-8 flex flex-col items-center text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-white/10 backdrop-blur-md">
                <VideoOff className="h-7 w-7 text-white/80" />
              </span>
              <p className="mt-4 font-display text-lg font-medium text-white">This reel can't play here</p>
              <p className="mt-1 text-sm text-white/65">It was shared as a link. Reels uploaded from a phone play right here.</p>
              <div className="mt-5 flex gap-2">
                <Button className="rounded-full" onClick={onShowUpload}>Upload a reel</Button>
                {currentUserId === reel.user_id && (
                  <Button variant="secondary" className="rounded-full bg-white/10 text-white hover:bg-white/20" onClick={() => onDelete(reel.id)}>
                    <Trash2 className="mr-1.5 h-4 w-4" /> Delete
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Shade top and bottom so the white text always reads. */}
        <div className="reel-chrome pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/50 to-transparent" />
        <div className="reel-chrome pointer-events-none absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

        {/* Who made it, the caption and the sound. */}
        <motion.div
          className="reel-chrome absolute bottom-[calc(env(safe-area-inset-bottom,0px)+92px)] left-4 right-[76px] z-10 md:bottom-5"
          initial={false}
          animate={isActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
          transition={{ duration: 0.45, delay: isActive ? 0.08 : 0, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="mb-2.5 flex items-center gap-2.5">
            <button onClick={() => onNavigateToProfile?.(reel.user_id)} className="flex min-w-0 items-center gap-2.5">
              <Avatar className="h-10 w-10 ring-2 ring-white/90">
                <AvatarImage src={reel.profiles.avatar_url || ""} />
                <AvatarFallback className="bg-primary text-primary-foreground text-xs">{name[0]}</AvatarFallback>
              </Avatar>
              <span className="truncate text-[15px] font-semibold text-white">{name}</span>
            </button>
            {currentUserId && currentUserId !== reel.user_id && (
              <motion.button
                whileTap={{ scale: 0.92 }}
                // Already friends: just a label (unfriending belongs on their profile, not one tap away).
                onClick={() => !isFollowing && onFollow?.(reel.user_id)}
                disabled={isFollowing}
                className={cn(
                  "shrink-0 rounded-full px-3.5 py-1 text-[13px] font-semibold transition-colors",
                  isFollowing
                    ? "border border-white/30 text-white/70"
                    : isPending
                    ? "border border-white/30 bg-white/10 text-white/80"
                    : "bg-primary text-primary-foreground"
                )}
              >
                {followLabel}
              </motion.button>
            )}
          </div>
          {reel.caption && (
            <button type="button" onClick={() => setCaptionOpen((o) => !o)} className="block text-left">
              <p className={cn("text-[14px] leading-snug text-white/95", !captionOpen && "line-clamp-2")}>{reel.caption}</p>
            </button>
          )}
          {/* The sound, scrolling past in a little pill. */}
          {/* It doubles as the sound switch, and shows a crossed-out speaker while muted. */}
          <button
            type="button"
            onClick={flipSound}
            aria-label={isMuted ? "Turn sound on" : "Mute"}
            className="mt-3 flex max-w-[220px] items-center gap-2 overflow-hidden rounded-full bg-white/10 py-1 pl-2.5 pr-3 backdrop-blur-md"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={isMuted ? "off" : "on"}
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.4, opacity: 0 }}
                transition={{ type: "spring", stiffness: 600, damping: 30 }}
                className="flex shrink-0"
              >
                {isMuted ? <VolumeX className="h-3.5 w-3.5 text-white" /> : <MusicNotesSimple className="h-3.5 w-3.5 text-white" weight="bold" />}
              </motion.span>
            </AnimatePresence>
            <div className="relative min-w-0 flex-1 overflow-hidden">
              {/* Still: the start of the name. Playing: two copies drifting, for a seamless loop. */}
              <p className={cn("flex w-max whitespace-nowrap text-xs text-white/85", isActive && !isPaused && "animate-marquee")}>
                <span className="pr-8">{name} · Original audio</span>
                <span className="pr-8" aria-hidden="true">{name} · Original audio</span>
              </p>
            </div>
          </button>
        </motion.div>

        {/* Side actions */}
        <motion.div
          className="reel-chrome absolute bottom-[calc(env(safe-area-inset-bottom,0px)+96px)] right-2.5 z-30 flex flex-col items-center gap-3.5 md:bottom-6"
          initial={false}
          animate={isActive ? { opacity: 1, x: 0 } : { opacity: 0, x: 10 }}
          transition={{ duration: 0.45, delay: isActive ? 0.14 : 0, ease: [0.22, 1, 0.36, 1] }}
        >
          <button onClick={() => onLike(reel.id)} className="flex flex-col items-center" aria-label={isLiked ? "Unlike" : "Like"} aria-pressed={isLiked}>
            <motion.span whileTap={{ scale: 0.82 }} className={railButton}>
              <AnimatePresence mode="wait" initial={false}>
                {isLiked ? (
                  <motion.span key="on" initial={{ scale: 0.3 }} animate={{ scale: 1 }} exit={{ scale: 0.6, opacity: 0 }} transition={{ type: "spring", stiffness: 520, damping: 15 }}>
                    <Heart className="h-[38px] w-[38px] text-[#F0705A]" weight="fill" />
                  </motion.span>
                ) : (
                  <motion.span key="off" initial={{ scale: 0.7 }} animate={{ scale: 1 }} exit={{ scale: 0.7 }}>
                    <Heart className="h-[38px] w-[38px]" weight="fill" />
                  </motion.span>
                )}
              </AnimatePresence>
            </motion.span>
            <span className={railCount}><AnimatedCount value={reel.reel_likes.length} format={formatCount} /></span>
          </button>

          <button onClick={() => onComment(reel.id)} className="flex flex-col items-center" aria-label="Comments">
            <motion.span whileTap={{ scale: 0.82 }} className={railButton}>
              <ChatCircleDots className="h-[36px] w-[36px] -scale-x-100" weight="fill" />
            </motion.span>
            <span className={railCount}><AnimatedCount value={reel.reel_comments.length} format={formatCount} /></span>
          </button>

          <button onClick={() => onShare(reel.id)} className="flex flex-col items-center" aria-label="Share">
            <motion.span whileTap={{ scale: 0.82 }} className={railButton}>
              <ShareFat className="h-[35px] w-[35px]" weight="fill" />
            </motion.span>
            <span className={railCount}>{shares ? formatCount(shares) : "Share"}</span>
          </button>

          <ActionMenu>
            <ActionMenuTrigger asChild>
              <button className={railButton} aria-label="More options">
                <DotsThree className="h-7 w-7" weight="bold" />
              </button>
            </ActionMenuTrigger>
            <ActionMenuContent side="left" align="end" className="w-56">
              {onToggleAutoScroll && (
                <ActionMenuItem onSelect={onToggleAutoScroll}>
                  <ChevronsDown className="h-4 w-4 mr-2" /> Auto scroll: {autoScroll ? "On" : "Off"}
                </ActionMenuItem>
              )}
              {offlineSupported() && canPlayInline && (
                <ActionMenuItem onSelect={() => void toggleOffline()} disabled={saving}>
                  <Download className="h-4 w-4 mr-2" /> {savedOffline ? "Remove offline copy" : "Save for offline"}
                </ActionMenuItem>
              )}
              <ActionMenuItem onClick={handleCopyLink}>
                <Link2 className="h-4 w-4 mr-2" /> Copy link
              </ActionMenuItem>
              {currentUserId && currentUserId !== reel.user_id && (
                <ActionMenuItem onSelect={() => setReportOpen(true)}>
                  <Flag className="h-4 w-4 mr-2" /> Report reel
                </ActionMenuItem>
              )}
              {currentUserId === reel.user_id && (
                <ActionMenuItem onSelect={() => onDelete(reel.id)} className="text-destructive focus:text-destructive">
                  <Trash2 className="h-4 w-4 mr-2" /> Delete reel
                </ActionMenuItem>
              )}
            </ActionMenuContent>
          </ActionMenu>

          {/* The spinning record with their photo, as on TikTok: it turns while the reel plays. */}
          <button onClick={() => onNavigateToProfile?.(reel.user_id)} aria-label={`${name}'s profile`} className="mt-1">
            <span
              className={cn("flex h-11 w-11 items-center justify-center rounded-full bg-[conic-gradient(from_0deg,#111,#3a3a3a,#111,#3a3a3a,#111)] p-[7px] ring-1 ring-white/20", "animate-[spin_6s_linear_infinite]", (!isActive || isPaused) && "[animation-play-state:paused]")}
            >
              <Avatar className="h-full w-full">
                <AvatarImage src={reel.profiles.avatar_url || ""} />
                <AvatarFallback className="bg-primary text-[10px] text-primary-foreground">{name[0]}</AvatarFallback>
              </Avatar>
            </span>
          </button>
          {currentUserId && currentUserId !== reel.user_id && (
            <ReportDialog reportedType="reel" reportedId={reel.id} currentUserId={currentUserId} open={reportOpen} onOpenChange={setReportOpen} />
          )}
        </motion.div>
      </div>
    </div>
  );
}
