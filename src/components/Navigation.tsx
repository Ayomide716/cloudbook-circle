import { Link, useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { UsersRound, Home, LogOut, MessageCircle, Users, Film, Bell, UserPlus, CalendarDays, Bookmark, Settings, Search, Send, Shield } from "@/components/icons";
import { supabase } from "@/integrations/supabase/client";
import { NavShellContext } from "@/lib/nav-shell";
import { playSound } from "@/lib/sounds";
import { CHAT_PREFS_EVENT, readChatPrefs } from "@/lib/chat-prefs";
import { groupNotifications } from "@/lib/notification-groups";
import { useToast } from "@/hooks/use-toast";
import { useState, useEffect, useContext, useLayoutEffect, useRef } from "react";
import BottomNav from "./BottomNav";
import { cn } from "@/lib/utils";
import Wordmark from "@/components/Wordmark";
import ThemeToggle from "./ThemeToggle";
import GlobalSearch from "./GlobalSearch";
import MobileSearchOverlay from "./MobileSearchOverlay";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { prefetchRoute } from "@/lib/prefetch";
import { m as motion } from "framer-motion";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHideOnScroll } from "@/hooks/use-hide-on-scroll";
import { dbChannel } from "@/lib/realtime";
import { markMessagesDelivered } from "@/lib/delivered";
import { useResync } from "@/hooks/use-resync";
import { disablePush } from "@/lib/web-push";
import { useSession } from "@/hooks/use-session";
import { isSubPage } from "@/lib/sub-pages";

interface NavigationProps {
  currentUserId?: string;
  /** Phones only: leave out the top bar (the profile draws its own over the cover photo). */
  hideMobileTopBar?: boolean;
}

export const AppNavigation = ({ currentUserId: pageUserId, hideMobileTopBar = false }: NavigationProps) => {
  // Pages pass their user once they've loaded it; until then (a slow feed, a page still fetching)
  // the signed-in session stands in, so the tab bar is there from the first frame.
  const session = useSession();
  const currentUserId = pageUserId ?? session?.user.id;
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  // The bell swings once when the count goes up (a new notification), not on first load.
  const [bellRing, setBellRing] = useState(0);
  const lastUnread = useRef<number | null>(null);
  useEffect(() => {
    if (lastUnread.current !== null && unreadNotifications > lastUnread.current) setBellRing((n) => n + 1);
    lastUnread.current = unreadNotifications;
  }, [unreadNotifications]);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [userProfile, setUserProfile] = useState<{ full_name: string | null; avatar_url: string | null } | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  
  usePushNotifications(currentUserId);

  const checkAdmin = useEffectEvent(async () => {
    if (!currentUserId) return;
    const { data } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", currentUserId)
      .eq("role", "admin")
      .maybeSingle();
    setIsAdmin(!!data);
  });

  const loadUserProfile = useEffectEvent(async () => {
    if (!currentUserId) return;
    const { data } = await supabase
      .from("profiles")
      .select("full_name, avatar_url")
      .eq("id", currentUserId)
      .single();
    if (data) setUserProfile(data);
  });

  // Last counts seen, so a new notification or message (not the first load) plays a chime.
  const lastCounts = useRef<{ notifications: number; messages: number; requests: number } | null>(null);

  // Muted chats don't count towards the Messages badge and don't chime.
  const unreadMessagesQuery = (userId: string) => {
    const muted = readChatPrefs(userId).muted.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    const query = supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("receiver_id", userId)
      .eq("read", false);
    return muted.length ? query.not("sender_id", "in", `(${muted.join(",")})`) : query;
  };

  const loadCounts = useEffectEvent(async () => {
    if (!currentUserId) return;
    const [notifResult, requestsResult, messagesResult] = await Promise.all([
      // The rows themselves, so the badge counts groups ("Alice and 3 others liked your post"
      // is one) the same way the Notifications page shows them.
      supabase
        .from("notifications")
        .select("id, type, content, read, created_at, related_id, actor_id")
        .eq("user_id", currentUserId)
        .eq("read", false)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .eq("friend_id", currentUserId)
        .eq("status", "pending"),
      unreadMessagesQuery(currentUserId),
    ]);
    const next = { notifications: groupNotifications(notifResult.data ?? []).length, messages: messagesResult.count || 0, requests: requestsResult.count || 0 };
    const before = lastCounts.current;
    if (before && document.visibilityState === "visible") {
      // On the Messages page the chat itself is open, so stay quiet there.
      if (next.messages > before.messages && location.pathname !== "/messages") playSound("message");
      else if (next.notifications > before.notifications || next.requests > before.requests) playSound("notification");
    }
    lastCounts.current = next;
    setUnreadNotifications(next.notifications);
    setUnreadMessages(next.messages);
    setPendingRequests(next.requests);
  });

  const setupRealtimeSubscriptions = useEffectEvent(() => {
    const channel = dbChannel("nav-counts")
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, () => loadCounts())
      .on("postgres_changes", { event: "*", schema: "public", table: "friendships" }, () => loadCounts())
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `receiver_id=eq.${currentUserId}` }, (payload) => {
        if (payload.eventType === "INSERT") markMessagesDelivered();
        loadCounts();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  });

  // Back on screen (or online): catch up on counts, and tell senders their messages arrived.
  useResync(() => { loadCounts(); markMessagesDelivered(); }, undefined, !!currentUserId);

  // Muting or unmuting a chat changes the Messages badge straight away.
  useEffect(() => {
    const recount = () => loadCounts();
    window.addEventListener(CHAT_PREFS_EVENT, recount);
    return () => window.removeEventListener(CHAT_PREFS_EVENT, recount);
  }, [loadCounts]);

  useEffect(() => {
    if (currentUserId) {
      loadCounts();
      markMessagesDelivered();
      loadUserProfile();
      const cleanupRealtime = setupRealtimeSubscriptions();
      checkAdmin();
      
      // Global online status tracking
      updateOnlineStatus(currentUserId, true);
      // Only while the page is on screen: a hidden tab mustn't keep saying "online".
      const presenceInterval = setInterval(() => {
        if (!document.hidden) updateOnlineStatus(currentUserId, true);
      }, 30000);
      const handleUnload = () => updateOnlineStatus(currentUserId, false);
      const handleVisibility = () => {
        if (document.hidden) updateOnlineStatus(currentUserId, false);
        else updateOnlineStatus(currentUserId, true);
      };
      window.addEventListener("beforeunload", handleUnload);
      document.addEventListener("visibilitychange", handleVisibility);
      
      return () => {
        cleanupRealtime();
        clearInterval(presenceInterval);
        window.removeEventListener("beforeunload", handleUnload);
        document.removeEventListener("visibilitychange", handleVisibility);
        updateOnlineStatus(currentUserId, false);
      };
    }
  }, [currentUserId, checkAdmin, loadCounts, loadUserProfile, setupRealtimeSubscriptions]);

  const updateOnlineStatus = async (userId: string, isOnline: boolean) => {
    const { data: existing } = await supabase.from("user_status").select("id").eq("user_id", userId).maybeSingle();
    if (existing) {
      await supabase.from("user_status").update({ is_online: isOnline, last_seen: new Date().toISOString() }).eq("user_id", userId);
    } else {
      await supabase.from("user_status").insert({ user_id: userId, is_online: isOnline, last_seen: new Date().toISOString() });
    }
  };

  const handleLogout = async () => {
    // This phone stops getting the account's alerts once you've logged out.
    await disablePush();
    await supabase.auth.signOut();
    navigate("/auth");
  };

  const isActive = (path: string) => location.pathname === path;

  // Messages has its own full-height layout, and Reels plays full-screen behind the dock.
  const showDock = !!currentUserId && location.pathname !== "/messages" && !location.pathname.startsWith("/reels");
  useEffect(() => {
    document.body.classList.toggle("has-dock", showDock);
    return () => document.body.classList.remove("has-dock");
  }, [showDock]);

  // Phones: the top bar slides away while you scroll down and comes back when you scroll up.
  const isPhone = useIsMobile();
  // Pages opened from somewhere else have their own header with a back arrow instead.
  const subPage = isSubPage(location.pathname);
  const noMobileTopBar = hideMobileTopBar || subPage;
  const topBarHidden = useHideOnScroll(isPhone && !noMobileTopBar);

  const dockItems = [
    { icon: Home, path: "/", label: "Home" },
    { icon: Film, path: "/reels", label: "Reels" },
    { icon: Users, path: "/friends", label: "Friends" },
    { icon: UsersRound, path: "/groups", label: "Groups" },
    { icon: Send, path: "/messages", label: "Messages" },
  ];

  return (
    <>
      {/* Top bar - minimal brand + search + actions */}
      <header className={cn(
        "sticky top-0 z-50 safe-area-top glass-strong border-b border-border/60 max-md:bg-background/80 max-md:backdrop-blur-xl max-md:backdrop-saturate-150 max-md:border-x-0 max-md:border-t-0",
        "transition-transform duration-200 ease-out",
        noMobileTopBar && "max-md:hidden",
        // Reels draws its own top bar (For you / Friends on phones, a full bar on bigger screens).
        location.pathname.startsWith("/reels") && "hidden",
        topBarHidden && "max-md:-translate-y-full"
      )}>
        <div className="max-w-[1400px] mx-auto px-3 sm:px-4 lg:px-6">
          <div className="flex items-center justify-between h-[var(--nav-height)]">
            {/* Left - Logo (phones: the Menu is the last tab, with your photo, as in Facebook's app) */}
            <div className="flex items-center gap-1 shrink-0">
            {/* The wordmark: "ember." in the display font. */}
            <Link to="/" className="shrink-0 flex items-center" aria-label="Ember home">
              <Wordmark className="text-[30px]" />
            </Link>
            </div>

            {/* Search: centred on tablets; on wide screens it sits by the logo so the main tabs can take the centre. */}
            <div className="hidden md:flex flex-1 justify-center mx-8 lg:flex-none lg:justify-start lg:mx-0 lg:ml-4 lg:w-52 xl:w-72">
              <div className="w-full max-w-lg">
                <GlobalSearch />
              </div>
            </div>

            {/* Wide screens: the main destinations as tabs in the top bar (the floating dock is for tablets) */}
            {currentUserId && (
              <nav aria-label="Main" className="hidden lg:flex flex-1 justify-center self-stretch gap-1 mx-2 xl:mx-4">
                {dockItems.map((item) => {
                  const active = isActive(item.path);
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      onFocus={() => prefetchRoute(item.path)}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      title={item.label}
                      className={cn(
                        "group relative flex items-center px-1 xl:px-2",
                        "text-foreground"
                      )}
                    >
                      <span className={cn(
                        "flex h-11 w-14 xl:w-24 items-center justify-center rounded-xl transition-colors",
                        !active && "group-hover:bg-secondary"
                      )}>
                        <item.icon className="h-[26px] w-[26px]" fill={active ? "currentColor" : undefined} />
                      </span>
                      {/* One underline that slides to the tab you pick. */}
                      {active && <motion.span layoutId="top-tab-underline" transition={{ type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-x-1 xl:inset-x-2 bottom-0 h-[2px] rounded-t-full bg-foreground" />}
                    </Link>
                  );
                })}
              </nav>
            )}

            {/* Right - Action Icons */}
            <div className="flex items-center gap-1.5">
              {/* Mobile top bar: plain search and notifications icons. Chats is a tab in the bottom bar. */}
              {currentUserId && (
                <div className="-mr-2 flex md:hidden items-center">
                  {/* Plain ink icons, no circles behind them (style A). */}
                  {[
                    { label: "Search", icon: <Search className="h-6 w-6" />, onClick: () => setMobileSearchOpen(true) },
                    // Notifications: the bell, with how many are new (Create is the ➕ in the tab bar).
                    {
                      label: unreadNotifications > 0 ? `Notifications, ${unreadNotifications} new` : "Notifications",
                      icon: <Bell key={bellRing} className={cn("h-6 w-6 origin-top", bellRing > 0 && "motion-safe:animate-bell-ring")} fill={location.pathname === "/notifications" ? "currentColor" : undefined} />,
                      onClick: () => navigate("/notifications"),
                      count: unreadNotifications,
                    },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={b.onClick}
                      aria-label={b.label}
                      className="relative flex h-11 w-11 items-center justify-center rounded-full text-foreground transition-colors active:bg-secondary"
                    >
                      {b.icon}
                      {!!b.count && (
                        <span className="absolute right-0.5 top-0.5 min-w-[18px] h-[18px] rounded-full bg-badge px-1 text-center text-[10px] font-bold leading-[18px] text-white ring-2 ring-background" aria-hidden="true">
                          {b.count > 9 ? "9+" : b.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {currentUserId && (
                <div className="hidden md:flex items-center gap-1.5">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }} transition={{ type: "spring", stiffness: 400, damping: 17 }}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 rounded-full text-foreground hover:bg-secondary relative [&_svg]:size-6"
                          onClick={() => navigate("/friends")}
                          onMouseEnter={() => prefetchRoute("/friends")}
                        >
                          <UserPlus className="h-5 w-5" />
                          {pendingRequests > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 bg-badge text-white text-[10px] font-bold rounded-full h-5 min-w-5 px-1 flex items-center justify-center ring-2 ring-background">
                              {pendingRequests > 9 ? "9+" : pendingRequests}
                            </span>
                          )}
                        </Button>
                      </motion.div>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs font-medium">Friends</TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }} transition={{ type: "spring", stiffness: 400, damping: 17 }}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 rounded-full text-foreground hover:bg-secondary relative [&_svg]:size-6"
                          onClick={() => navigate("/notifications")}
                          onMouseEnter={() => prefetchRoute("/notifications")}
                        >
                          <Bell key={bellRing} className={cn("h-5 w-5 origin-top", bellRing > 0 && "motion-safe:animate-bell-ring")} />
                          {unreadNotifications > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 bg-badge text-white text-[10px] font-bold rounded-full h-5 min-w-5 px-1 flex items-center justify-center ring-2 ring-background">
                              {unreadNotifications > 9 ? "9+" : unreadNotifications}
                            </span>
                          )}
                        </Button>
                      </motion.div>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs font-medium">Notifications</TooltipContent>
                  </Tooltip>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <motion.div whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }} transition={{ type: "spring", stiffness: 400, damping: 17 }}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 rounded-full p-0 overflow-hidden ring-1 ring-border hover:ring-foreground/30 transition-all duration-200"
                        >
                          <Avatar className="h-10 w-10">
                            <AvatarImage src={userProfile?.avatar_url || undefined} />
                            <AvatarFallback className="font-semibold">
                              {userProfile?.full_name?.[0]?.toUpperCase() || "U"}
                            </AvatarFallback>
                          </Avatar>
                        </Button>
                      </motion.div>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72 p-2 border-border animate-scale-in">
                      <DropdownMenuItem
                        className="p-3 cursor-pointer rounded-xl focus:bg-accent/10"
                        onClick={() => navigate(`/profile/${currentUserId}`)}
                      >
                        <div className="flex items-center gap-3">
                          <Avatar className="h-12 w-12 ring-2 ring-border/50">
                            <AvatarImage src={userProfile?.avatar_url || undefined} />
                            <AvatarFallback className="font-semibold">
                              {userProfile?.full_name?.[0]?.toUpperCase() || "U"}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="font-medium font-display">{userProfile?.full_name || "User"}</p>
                            <p className="text-xs text-muted-foreground">View your profile</p>
                          </div>
                        </div>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="my-1.5 bg-border/50" />
                      <DropdownMenuItem className="p-3 cursor-pointer rounded-xl focus:bg-accent/10" onClick={() => navigate("/saved")}>
                        <Bookmark className="h-4 w-4 mr-3" />
                        Saved posts
                      </DropdownMenuItem>
                      <DropdownMenuItem className="p-3 cursor-pointer rounded-xl focus:bg-accent/10" onClick={() => navigate("/events")}>
                        <CalendarDays className="h-4 w-4 mr-3" />
                        Events
                      </DropdownMenuItem>
                      <DropdownMenuItem className="p-3 cursor-pointer rounded-xl focus:bg-accent/10" onClick={() => navigate("/settings")}>
                        <Settings className="h-4 w-4 mr-3" />
                        Settings
                      </DropdownMenuItem>
                      {isAdmin && (
                        <DropdownMenuItem className="p-3 cursor-pointer rounded-xl focus:bg-accent/10" onClick={() => navigate("/admin")}>
                          <Shield className="h-4 w-4 mr-3" />
                          Admin
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator className="my-1.5 bg-border/50" />
                      <DropdownMenuItem
                        className="p-3 cursor-pointer rounded-xl text-destructive focus:text-destructive focus:bg-destructive/10"
                        onClick={handleLogout}
                      >
                        <LogOut className="h-4 w-4 mr-3" />
                        Log out
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <ThemeToggle />
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      {/* Sub-pages on phones: no top bar, but still clear of the status bar. */}
      {subPage && !hideMobileTopBar && <div className="safe-area-top md:hidden" aria-hidden="true" />}
      {/* Phones: a solid strip behind the status bar, so posts never scroll up under the clock
          and battery once the top bar slides away (as on Facebook). Not on the profile, whose
          cover photo runs up behind the status bar, or Reels, which is full-screen video. */}
      {!hideMobileTopBar && !location.pathname.startsWith("/reels") && <div className="fixed inset-x-0 top-0 z-50 h-[env(safe-area-inset-top,0px)] bg-background md:hidden" aria-hidden="true" />}

      {/* Tablet Floating Dock - centered bottom (hidden on Reels; wide screens use the top-bar tabs) */}
      {currentUserId && !location.pathname.startsWith("/reels") && location.pathname !== "/messages" && (
        <div className="app-dock hidden md:flex lg:hidden fixed bottom-6 left-1/2 -translate-x-1/2 z-50">
          <motion.nav
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 300, damping: 25, delay: 0.2 }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl glass-strong dock-nav"
          >
            {dockItems.map((item) => {
              const active = isActive(item.path);
              return (
                <Tooltip key={item.path}>
                  <TooltipTrigger asChild>
                    <motion.button aria-label={item.label}
                      onClick={() => navigate(item.path)}
                      onMouseEnter={() => prefetchRoute(item.path)}
                      onFocus={() => prefetchRoute(item.path)}
                      whileTap={{ scale: 0.94 }}
                      transition={{ type: "spring", stiffness: 500, damping: 30 }}
                      className={cn(
                        "relative flex items-center justify-center h-12 w-12 rounded-xl transition-colors duration-200",
                        // Ink when active, solid icon: the same language as the phone tab bar.
                        active
                          ? "bg-foreground text-background"
                          : "text-foreground hover:bg-secondary"
                      )}
                    >
                      <item.icon className="h-[22px] w-[22px]" fill={active ? "currentColor" : undefined} />
                    </motion.button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs font-medium glass border-border/50">
                    {item.label}
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </motion.nav>
        </div>
      )}

      <MobileSearchOverlay open={mobileSearchOpen} onClose={() => setMobileSearchOpen(false)} />

      {/* Mobile Bottom Navigation */}
      {currentUserId && (location.pathname !== "/messages" || !hideMobileTopBar) && <BottomNav currentUserId={currentUserId} friendRequests={pendingRequests} unreadMessages={unreadMessages} avatarUrl={userProfile?.avatar_url} name={userProfile?.full_name} />}
    </>
  );
};

/**
 * What pages render. Inside the app shell it draws nothing and only passes its settings on
 * (the shell draws the one header and bottom bar); elsewhere it draws the bars itself.
 */
const Navigation = (props: NavigationProps) => {
  const shell = useContext(NavShellContext);
  const hideTop = !!props.hideMobileTopBar;
  // Before paint, so the profile's cover never flashes under a top bar.
  useLayoutEffect(() => {
    if (!shell) return;
    shell.setHideMobileTopBar(hideTop);
    return () => shell.setHideMobileTopBar(false);
  }, [shell, hideTop]);
  if (shell) return null;
  return <AppNavigation {...props} />;
};

export default Navigation;
