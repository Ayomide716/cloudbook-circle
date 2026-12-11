import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { haptic } from "@/lib/haptics";
import { SWIPE_TABS, TAB_DRAG_EVENT } from "@/lib/tab-swipe";


const EDGE = 28; // px: swipes from the very edge are Android's (and EdgeSwipeBack's)

/** Something under the finger that scrolls sideways itself (chips, stories, carousels). */
function scrollsSideways(el: Element | null): boolean {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    if (n.closest("[data-no-tab-swipe], input, textarea, [role=slider], [role=dialog], [contenteditable=true]")) return true;
    const style = getComputedStyle(n);
    if ((style.overflowX === "auto" || style.overflowX === "scroll") && n.scrollWidth > n.clientWidth + 2) return true;
  }
  return false;
}

/**
 * Swipe left or right on a main tab to go to the next or previous one, as in Facebook's app.
 * Phones only (touch); scrolling down a page never counts.
 */
const TabSwipe = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const index = SWIPE_TABS.indexOf(pathname);
    if (index < 0 || pathname === "/reels" || pathname === "/messages") return;
    let start: { x: number; y: number; t: number } | null = null;
    // Set once the finger has clearly gone sideways: the page then follows it.
    let dragging = false;
    const page = () => document.querySelector<HTMLElement>("[data-tab-page]");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tell = (progress: number) => window.dispatchEvent(new CustomEvent(TAB_DRAG_EVENT, { detail: { progress } }));
    const settle = () => {
      const el = page();
      if (el && el.style.transform) {
        el.style.transition = "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease-out";
        el.style.transform = "";
        el.style.opacity = "";
        window.setTimeout(() => { el.style.transition = ""; }, 300);
      }
      tell(0);
    };
    const move = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x, dy = t.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        // No neighbour that way: let it be.
        if (!SWIPE_TABS[index + (dx < 0 ? 1 : -1)]) { start = null; return; }
        dragging = true;
      }
      const progress = Math.max(-1, Math.min(1, -dx / (innerWidth * 0.55)));
      tell(progress);
      if (reduced) return;
      const el = page();
      if (el) {
        el.style.transition = "none";
        el.style.transform = `translateX(${dx * 0.32}px)`;
        el.style.opacity = String(1 - Math.abs(progress) * 0.2);
      }
    };
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.clientX < EDGE || t.clientX > innerWidth - EDGE || scrollsSideways(e.target as Element)) { start = null; return; }
      start = { x: t.clientX, y: t.clientY, t: Date.now() };
      dragging = false;
    };
    const up = (e: TouchEvent) => {
      if (!start) { if (dragging) { dragging = false; settle(); } return; }
      const wasDragging = dragging;
      dragging = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x, dy = t.clientY - start.y;
      const speed = Math.abs(dx) / Math.max(1, Date.now() - start.t);
      start = null;
      // Clearly sideways, and far or fast enough; otherwise the page eases back.
      const blocked = !!document.querySelector('[role="dialog"][data-state="open"], [data-vaul-drawer][data-state="open"]');
      const next = SWIPE_TABS[index + (dx < 0 ? 1 : -1)];
      if (blocked || !next || Math.abs(dy) > Math.abs(dx) * 0.5 || (Math.abs(dx) < 90 && !(Math.abs(dx) > 50 && speed > 0.5))) {
        if (wasDragging) settle();
        return;
      }
      tell(0);
      haptic(8);
      navigate(next, { state: { tabSwipe: dx < 0 ? "next" : "prev" } });
    };
    const cancel = () => { start = null; if (dragging) { dragging = false; settle(); } };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", up, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", cancel);
    };
  }, [pathname, navigate]);

  return null;
};

export default TabSwipe;
