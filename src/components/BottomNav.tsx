import { Camera, Film, Home, MessageCircle, Pencil, Plus } from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNavigate, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { prefetchRoute } from "@/lib/prefetch";
import { m as motion } from "framer-motion";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useBottomSpace } from "@/hooks/use-bottom-space";
import { haptic } from "@/lib/haptics";
import { useEffect, useRef, useState } from "react";
import { SWIPE_TABS, TAB_DRAG_EVENT } from "@/lib/tab-swipe";

/** Which tab the glass highlight sat on last time, so on a new page it slides over from there. */
let lastPillColumn: number | null = null;

/** Sent when the current tab is tapped again while already at the top of the page. */
export const TAB_RESELECT_EVENT = "cloudbook:tab-reselect";

interface BottomNavProps {
  currentUserId?: string;
  /** Pending friend requests, shown on the Menu tab (Friends is the first thing in the menu). */
  friendRequests?: number;
  /** Unread chats, shown on the Chats tab. */
  unreadMessages?: number;
  /** Your photo for the Menu tab, as Facebook shows it. */
  avatarUrl?: string | null;
  name?: string | null;
}

/**
 * The tab bar, floating above the bottom edge as a frosted glass pill: Home, Reels, Create (a post, story or reel), Chats
 * and Menu (your photo; your profile, Friends, Groups and the rest are in the menu). A small
 * label under each icon; the tab you're on turns solid, in the brand colour, with a bold label.
 * Notifications are the bell in the top bar.
 */
const BottomNav = ({ currentUserId, friendRequests = 0, unreadMessages = 0, avatarUrl, name }: BottomNavProps) => {
  const navigate = useNavigate();
  const location = useLocation();
  // Toasts sit just above the tab bar (phones only; it's hidden on bigger screens).
  useBottomSpace("--dock-space", typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches ? "4.75rem" : null);

  const tabs = [
    { icon: Home, path: "/", label: "Home", badge: 0 },
    { icon: Film, path: "/reels", label: "Reels", badge: 0 },
    { icon: MessageCircle, path: "/messages", label: "Chats", badge: unreadMessages },
  ];
  const isActive = (path: string) => (path === "/" ? location.pathname === "/" : location.pathname.startsWith(path));
  // The Menu tab also stands for your own profile, which you open from the menu.
  const menuActive = location.pathname === "/menu" || (!!currentUserId && location.pathname === `/profile/${currentUserId}`);

  // Tapping the tab you're on scrolls back to the top; at the top, it refreshes (the feed listens).
  const reselect = () => {
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
    else window.dispatchEvent(new CustomEvent(TAB_RESELECT_EVENT, { detail: location.pathname }));
  };

  const tabClass = "relative z-[1] flex min-w-0 items-center justify-center";

  // The column the soft glass highlight sits under (Create, in the middle, never takes it).
  const pillColumn = isActive("/") ? 0 : isActive("/reels") ? 1 : isActive("/messages") ? 3 : menuActive ? 4 : null;
  const fromColumn = lastPillColumn;
  lastPillColumn = pillColumn;

  // While you swipe sideways between tabs, the highlight leans toward the tab you're heading to.
  const [drag, setDrag] = useState(0);
  useEffect(() => {
    const onDrag = (e: Event) => setDrag((e as CustomEvent<{ progress: number }>).detail.progress);
    window.addEventListener(TAB_DRAG_EVENT, onDrag);
    return () => window.removeEventListener(TAB_DRAG_EVENT, onDrag);
  }, []);
  const COLUMN: Record<string, number> = { "/": 0, "/reels": 1, "/messages": 3, "/menu": 4 };
  const swipeIndex = SWIPE_TABS.indexOf(location.pathname);
  const towards = drag && swipeIndex >= 0 ? SWIPE_TABS[swipeIndex + (drag > 0 ? 1 : -1)] : undefined;
  const swipePill = pillColumn !== null && towards ? pillColumn + (COLUMN[towards] - pillColumn) * Math.abs(drag) : pillColumn;

  // Drag the highlight itself, as on iOS: press anywhere on the bar and slide; the pill follows
  // your finger, ticks as it passes each tab, and opens the tab you let go on.
  const PATHS: Record<number, string> = { 0: "/", 1: "/reels", 3: "/messages", 4: "/menu" };
  const gridRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; id: number; active: boolean; over: number } | null>(null);
  const justDragged = useRef(false);
  const [pillDrag, setPillDrag] = useState<number | null>(null);
  const columnAt = (clientX: number) => {
    const box = gridRef.current!.getBoundingClientRect();
    const inner = box.width - 12; // px-1.5 each side
    return Math.min(4, Math.max(0, (clientX - box.left - 6) / (inner / 5) - 0.5));
  };
  // Create, in the middle, is never a place to land: the nearer neighbour takes it.
  const landingColumn = (at: number) => { const c = Math.round(at); return c === 2 ? (at < 2 ? 1 : 3) : c; };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || (e.target as Element).closest('[aria-label="Create"]')) return;
    press.current = { x: e.clientX, id: e.pointerId, active: false, over: landingColumn(columnAt(e.clientX)) };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.active) {
      if (Math.abs(e.clientX - p.x) < 8) return;
      p.active = true;
      gridRef.current?.setPointerCapture(e.pointerId);
    }
    const at = columnAt(e.clientX);
    setPillDrag(at);
    const over = landingColumn(at);
    if (over !== p.over) { p.over = over; haptic(6); }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || !p.active) return;
    justDragged.current = true;
    window.setTimeout(() => { justDragged.current = false; }, 0);
    const target = landingColumn(columnAt(e.clientX));
    setPillDrag(null);
    if (location.pathname !== PATHS[target]) { haptic(10); navigate(PATHS[target]); }
  };
  const onPointerCancel = () => { press.current = null; setPillDrag(null); };
  const pillAt = pillDrag ?? swipePill;

  // Scrolling down slims the bar (labels tuck away); scrolling up, or reaching the top, brings it back.
  const [slim, setSlim] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let run = 0;
    const onScroll = () => {
      const y = window.scrollY;
      const d = y - last;
      last = y;
      if (y < 80) { run = 0; setSlim(false); return; }
      run = Math.sign(run) === Math.sign(d) ? run + d : d;
      if (run > 28) setSlim(true);
      else if (run < -18) setSlim(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const renderTab = (tab: (typeof tabs)[number]) => {
    const active = isActive(tab.path);
    return (
      <motion.button
        key={tab.label}
        onClick={() => { haptic(8); if (active) reselect(); else navigate(tab.path); }}
        onTouchStart={() => prefetchRoute(tab.path)}
        whileTap={{ scale: 0.9 }}
        aria-current={active ? "page" : undefined}
        aria-label={tab.badge > 0 ? `${tab.label}, ${tab.badge} new` : tab.label}
        className={tabClass}
      >
        <span className={cn("relative flex flex-col items-center gap-[3px]", active ? "text-foreground" : "text-muted-foreground")}>
          {/* Outlines, solid and in the brand colour on the tab you're on. */}
          <tab.icon className="h-[22px] w-[22px]" fill={active ? "currentColor" : undefined} />
          <span className="dock-label text-[10px] font-medium leading-none tracking-[0.01em]" aria-hidden="true">{tab.label}</span>
          {tab.badge > 0 && (
            <span className="absolute -top-1.5 left-1/2 ml-1.5 min-w-[18px] h-[18px] rounded-full bg-badge px-1 text-[10px] font-semibold leading-[18px] text-white text-center ring-2 ring-[hsl(var(--background)/0.9)]">
              {tab.badge > 9 ? "9+" : tab.badge}
            </span>
          )}
        </span>
      </motion.button>
    );
  };

  // The one filled button in the bar.
  const createDot = (
    <span className={cn("flex items-center justify-center rounded-full bg-foreground text-background shadow-[0_4px_12px_-4px_hsl(var(--foreground)/0.45)] transition-[width,height] duration-300", slim ? "h-[30px] w-[30px]" : "h-[34px] w-[34px]")}>
      <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} />
    </span>
  );
  return (
    // A floating pill of frosted glass, lifted off the edge and clear of the phone's gesture bar;
    // the page scrolls on underneath it (see .glass-dock in index.css).
    <nav
      aria-label="Main"
      // The glass pill is the tab bar's only press feedback: no ripple or grey flash on top.
      data-no-ripple=""
      className={cn(
        "app-dock glass-dock fixed inset-x-3 z-50 mx-auto rounded-full bottom-[calc(env(safe-area-inset-bottom,0px)+10px)] md:hidden",
        slim ? "max-w-[300px]" : "max-w-[440px]",
        // Over full-screen reels it turns dark glass.
        location.pathname.startsWith("/reels") && "dark"
      )}
    >
      <div
        ref={gridRef}
        data-slim={slim || undefined}
        className={cn("dock-grid relative grid touch-none select-none grid-cols-5 px-1.5", slim ? "h-[50px]" : "h-[62px]")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        // A drag that ends on a tab isn't also a tap on it.
        onClickCapture={(e) => { if (justDragged.current) { e.stopPropagation(); e.preventDefault(); } }}
      >
        {/* The tab you're on sits in a lighter pill of glass that glides from tab to tab. */}
        {(pillColumn !== null || pillDrag !== null) && (
          <div className="pointer-events-none absolute inset-y-[5px] left-1.5 right-1.5" aria-hidden="true">
            <motion.span
              className="glass-dock-pill absolute inset-y-0 left-0 w-1/5 rounded-full"
              initial={{ x: `${(fromColumn ?? pillColumn ?? pillAt ?? 0) * 100}%`, scale: 1 }}
              animate={{ x: `${(pillAt ?? 0) * 100}%`, scale: pillDrag !== null ? 1.1 : 1 }}
              // Follows the finger during a swipe or a drag of the pill; springs everywhere else.
              transition={
                drag ? { duration: 0 }
                  : pillDrag !== null ? { x: { type: "spring", stiffness: 900, damping: 50, mass: 0.5 }, scale: { type: "spring", stiffness: 500, damping: 30 } }
                    : { type: "spring", stiffness: 380, damping: 32, mass: 0.9 }
              }
            />
          </div>
        )}
        {tabs.slice(0, 2).map(renderTab)}

        {/* Create, in the middle: a post, a story or a reel. On Reels it opens the reel camera
            straight away, since a reel is what you'd make there. */}
        <div className="flex items-center justify-center">
          {location.pathname.startsWith("/reels") ? (
            <motion.button
              whileTap={{ scale: 0.9 }}
              aria-label="Create"
              onClick={() => { haptic(8); navigate("/reels?create=1"); }}
              className="flex min-h-11 min-w-14 items-center justify-center outline-none"
            >
              {createDot}
            </motion.button>
          ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <motion.button
                whileTap={{ scale: 0.9 }}
                aria-label="Create"
                // No outline: closing the menu hands focus back here, which drew a box around the button.
                className="flex min-h-11 min-w-14 items-center justify-center outline-none"
              >
                {createDot}
              </motion.button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="center" sideOffset={10} className="w-48 rounded-2xl p-1.5">
              <DropdownMenuItem className="gap-3 rounded-xl py-2.5 text-[15px]" onSelect={() => navigate("/?compose=1")}>
                <Pencil className="h-5 w-5" /> Post
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-3 rounded-xl py-2.5 text-[15px]" onSelect={() => navigate("/?story=1")}>
                <Camera className="h-5 w-5" /> Story
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-3 rounded-xl py-2.5 text-[15px]" onSelect={() => navigate("/reels?create=1")}>
                <Film className="h-5 w-5" /> Reel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>

        {tabs.slice(2).map(renderTab)}

        {/* Menu: your photo, as Facebook's last tab. */}
        <motion.button
          onClick={() => { haptic(8); if (location.pathname === "/menu") reselect(); else navigate("/menu"); }}
          onTouchStart={() => prefetchRoute("/menu")}
          whileTap={{ scale: 0.9 }}
          aria-current={menuActive ? "page" : undefined}
          aria-label={friendRequests > 0 ? `Menu, ${friendRequests} friend ${friendRequests === 1 ? "request" : "requests"}` : "Menu"}
          className={tabClass}
        >
          <span className={cn("relative flex flex-col items-center gap-[3px]", menuActive ? "text-foreground" : "text-muted-foreground")}>
            <Avatar className={cn("h-[22px] w-[22px] transition-shadow", menuActive ? "ring-[1.5px] ring-foreground ring-offset-1 ring-offset-background" : "ring-1 ring-border")}>
              <AvatarImage src={avatarUrl || undefined} alt="" />
              <AvatarFallback className="text-[10px] font-bold">{name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
            </Avatar>
            <span className="dock-label text-[10px] font-medium leading-none tracking-[0.01em]" aria-hidden="true">Menu</span>
            {friendRequests > 0 && (
              <span className="absolute -top-1.5 left-1/2 ml-1.5 min-w-[18px] h-[18px] rounded-full bg-badge px-1 text-[10px] font-semibold leading-[18px] text-white text-center ring-2 ring-[hsl(var(--background)/0.9)]">
                {friendRequests > 9 ? "9+" : friendRequests}
              </span>
            )}
          </span>
        </motion.button>
      </div>
    </nav>
  );
};

export default BottomNav;
