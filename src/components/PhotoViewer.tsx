import { useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X } from "@/components/icons";
import DarkStatusBar from "@/components/DarkStatusBar";
import { takeTapOrigin } from "@/lib/tap-origin";
import { cn } from "@/lib/utils";

interface PhotoViewerProps {
  images: string[];
  /** The photo to show; null keeps the viewer closed. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
  /** Shown under the photo, e.g. the author's name. */
  caption?: React.ReactNode;
  /** Buttons for the post (like, comment, share), in a glass bar under the caption. */
  actions?: React.ReactNode;
}

type Point = { x: number; y: number };
const MAX_ZOOM = 4;
const DOUBLE_TAP_MS = 280;
const distance = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

/**
 * Full-screen, dark photo viewer: arrows, swipe and arrow keys move between photos. Pinch or
 * double-tap to zoom (drag to look around), and pull the photo down to close, as on Facebook.
 */
const PhotoViewer = ({ images, index, onIndexChange, caption, actions }: PhotoViewerProps) => {
  const open = index !== null && images.length > 0;
  const current = Math.min(index ?? 0, images.length - 1);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  // Zoom and position of the photo, and how far it's been pulled down.
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [pull, setPull] = useState(0);
  const [touching, setTouching] = useState(false);
  const gesture = useRef<{ start: Point; pan: Point; zoom: number; dist: number; pinched: boolean } | null>(null);
  const lastTap = useRef(0);
  // One tap hides the buttons and caption so only the photo shows (tap again to bring them back).
  const [bare, setBare] = useState(false);
  const tapTimer = useRef<number>();
  useEffect(() => { if (!open) setBare(false); return () => window.clearTimeout(tapTimer.current); }, [open]);

  // Opening: the photo grows out of the thumbnail you tapped, then the viewer is as before.
  const origin = useRef<ReturnType<typeof takeTapOrigin>>(null);
  // Where it came from stays known while the viewer is open, so closing can shrink it back.
  const home = useRef<{ rect: DOMRect; radius: string; index: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const closing = useRef(false);
  // Which way the last swipe went, so the next photo slides in from that side.
  const [dir, setDir] = useState<1 | -1 | 0>(0);
  useEffect(() => {
    origin.current = open ? takeTapOrigin() : null;
    home.current = open && origin.current ? { rect: origin.current.rect, radius: origin.current.radius, index: index ?? 0 } : null;
    closing.current = false;
    if (!open) setDir(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close: the photo shrinks back into its place in the post (when it's still the one you
  // opened and nothing is zoomed), then the viewer goes.
  const close = () => {
    if (closing.current) return;
    const img = imgRef.current;
    const from = home.current;
    if (!img || !from || from.index !== current || zoom > 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onIndexChange(null);
      return;
    }
    closing.current = true;
    const to = img.getBoundingClientRect();
    const scale = Math.max(from.rect.width / to.width, from.rect.height / to.height);
    const dx = from.rect.left + from.rect.width / 2 - (to.left + to.width / 2);
    const dy = from.rect.top + from.rect.height / 2 - (to.top + to.height / 2);
    setFading(true);
    const anim = img.animate(
      [
        { transform: getComputedStyle(img).transform === "none" ? "none" : getComputedStyle(img).transform, borderRadius: "0px" },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, borderRadius: from.radius },
      ],
      { duration: 260, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    anim.onfinish = () => onIndexChange(null);
  };
  const [fading, setFading] = useState(false);
  useEffect(() => { if (!open) setFading(false); }, [open]);
  const growFromOrigin = (img: HTMLImageElement) => {
    const from = origin.current;
    origin.current = null;
    // Not if the photo took a while to arrive: growing it then would only delay it.
    if (!from || Date.now() - from.at > 1500 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = img.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const scale = Math.max(from.rect.width / to.width, from.rect.height / to.height);
    const dx = from.rect.left + from.rect.width / 2 - (to.left + to.width / 2);
    const dy = from.rect.top + from.rect.height / 2 - (to.top + to.height / 2);
    img.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, borderRadius: from.radius },
        { transform: "none", borderRadius: "0px" },
      ],
      { duration: 300, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  };

  // Each photo starts whole.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPull(0);
  }, [current, open]);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches;
    setTouching(true);
    gesture.current = {
      start: { x: t[0].clientX, y: t[0].clientY },
      pan,
      zoom,
      dist: t.length > 1 ? distance(t) : 0,
      pinched: t.length > 1 || !!gesture.current?.pinched,
    };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const g = gesture.current;
    if (!g) return;
    const t = e.touches;
    if (t.length > 1 && g.dist) {
      setZoom(Math.min(MAX_ZOOM, Math.max(1, (g.zoom * distance(t)) / g.dist)));
      return;
    }
    const dx = t[0].clientX - g.start.x;
    const dy = t[0].clientY - g.start.y;
    if (zoom > 1) setPan({ x: g.pan.x + dx, y: g.pan.y + dy });
    else if (!g.pinched && dy > 0 && Math.abs(dy) > Math.abs(dx)) setPull(dy);
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (e.touches.length > 0) {
      // One finger lifted after a pinch: carry on dragging from the finger still down.
      gesture.current = { ...g, start: { x: e.touches[0].clientX, y: e.touches[0].clientY }, pan, zoom, dist: 0 };
      return;
    }
    gesture.current = null;
    setTouching(false);
    if (zoom <= 1.05) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
    if (g.pinched || g.zoom > 1) return;
    const end = e.changedTouches[0];
    const dx = end.clientX - g.start.x;
    const dy = end.clientY - g.start.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (dy > 120 && Math.abs(dy) > Math.abs(dx)) { close(); return; }
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      // A double tap zooms in on that spot, or back out.
      const now = Date.now();
      if (now - lastTap.current < DOUBLE_TAP_MS) {
        lastTap.current = 0;
        window.clearTimeout(tapTimer.current);
        if (zoom > 1) {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        } else {
          const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setZoom(2.5);
          setPan({ x: (box.left + box.width / 2 - end.clientX) * 1.5, y: (box.top + box.height / 2 - end.clientY) * 1.5 });
        }
      } else {
        lastTap.current = now;
        tapTimer.current = window.setTimeout(() => setBare((b) => !b), DOUBLE_TAP_MS);
      }
    }
    setPull(0);
  };

  const go = (delta: number) => {
    const next = current + delta;
    if (next >= 0 && next < images.length) {
      setDir(delta > 0 ? 1 : -1);
      onIndexChange(next);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Fetch the neighbours early so swiping doesn't wait on the network.
  useEffect(() => {
    if (!open) return;
    for (const i of [current - 1, current + 1]) {
      if (images[i]) new Image().src = images[i];
    }
  }, [open, current, images]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        {/* The black fades as you pull the photo down, showing the page behind. */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black animate-in fade-in-0 duration-200" style={{ opacity: fading ? 0 : 1 - Math.min(pull / 400, 0.7), transition: fading ? "opacity 260ms ease-out" : undefined }} />
        <DialogPrimitive.Content className="fixed inset-0 z-50 flex flex-col text-white outline-none">
          <DarkStatusBar />
          <DialogPrimitive.Title className="sr-only">Photo viewer</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            Photo {current + 1} of {images.length}. Use the arrow keys or swipe to see the others.
          </DialogPrimitive.Description>

          <div className="flex h-16 shrink-0 items-center justify-between px-3 pt-[env(safe-area-inset-top)] transition-opacity duration-200" style={{ opacity: pull || fading || bare ? 0 : 1, pointerEvents: bare ? "none" : undefined }}>
            <button type="button" onClick={close} className="glass-chip press flex h-10 w-10 items-center justify-center rounded-full" aria-label="Close">
              <X className="h-5 w-5" />
            </button>
            {images.length > 1 && (
              <span className="glass-chip rounded-full px-3 py-1 text-[13px] font-semibold tabular-nums" aria-live="polite">
                {current + 1} of {images.length}
              </span>
            )}
            <span className="w-11" />
          </div>

          <div
            className="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchEnd}
          >
            {!loaded[images[current]] && (
              <div className="absolute h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            )}
            <img
              key={images[current]}
              ref={imgRef}
              src={images[current]}
              alt={`Photo ${current + 1} of ${images.length}`}
              onLoad={(e) => {
                setLoaded((prev) => ({ ...prev, [images[current]]: true }));
                growFromOrigin(e.currentTarget);
              }}
              className={cn("max-h-full max-w-full select-none object-contain", dir === 1 && "motion-safe:animate-in motion-safe:slide-in-from-right-12 fade-in-0 duration-300", dir === -1 && "motion-safe:animate-in motion-safe:slide-in-from-left-12 fade-in-0 duration-300")}
              style={{
                transform: `translate(${pan.x}px, ${pan.y + pull}px) scale(${zoom * (1 - Math.min(pull / 1500, 0.2))})`,
                transition: touching ? "none" : "transform 0.25s ease-out",
              }}
              draggable={false}
            />
            {current > 0 && zoom === 1 && (
              <button
                type="button"
                onClick={() => go(-1)}
                className="glass-chip press absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full max-sm:sr-only sm:left-4"
                aria-label="Previous photo"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            {current < images.length - 1 && zoom === 1 && (
              <button
                type="button"
                onClick={() => go(1)}
                className="glass-chip press absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full max-sm:sr-only sm:right-4"
                aria-label="Next photo"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          <div style={{ opacity: pull || fading || bare ? 0 : 1, pointerEvents: bare ? "none" : undefined }} className="shrink-0 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 transition-opacity duration-200 motion-safe:animate-in motion-safe:slide-in-from-bottom-3 fade-in-0 duration-300">
            {caption && <div className="select-text mx-auto mb-3 max-w-2xl text-[15px] leading-relaxed text-white/90">{caption}</div>}
            {actions && <div className="mx-auto mb-3 flex max-w-2xl items-center gap-2">{actions}</div>}
            {images.length > 1 && (
              <div className="flex justify-center gap-1.5">
                {images.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => onIndexChange(i)}
                    className="flex h-6 min-w-4 items-center justify-center"
                    aria-label={`Show photo ${i + 1}`}
                    aria-current={i === current}
                  >
                    <span className={cn("h-1.5 rounded-full transition-all duration-300", i === current ? "w-4 bg-white" : "w-1.5 bg-white/45")} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default PhotoViewer;
