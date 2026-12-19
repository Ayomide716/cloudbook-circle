import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import PostingBar from "@/components/PostingBar";
import ConnectionBar from "@/components/ConnectionBar";
import OutageScreen from "@/components/OutageScreen";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { LazyMotion, MotionConfig } from "framer-motion";

// Animation features arrive just after the first screen (see src/lib/motion-features.ts).
const loadMotionFeatures = () => import("@/lib/motion-features").then((mod) => mod.default);
import SessionProvider from "@/components/SessionProvider";
import RequireAuth from "@/components/RequireAuth";
import ScrollToTop from "@/components/ScrollToTop";
import StatusBarColor from "@/components/StatusBarColor";
import CallProvider from "@/components/calls/CallProvider";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { useSession } from "@/hooks/use-session";
import { NavShellContext } from "@/lib/nav-shell";
import { AppNavigation } from "@/components/Navigation";
import EdgeSwipeBack from "@/components/EdgeSwipeBack";
import TabSwipe from "@/components/TabSwipe";
import BootBars from "@/components/skeletons/BootBars";

// Shown after a delay, so it shouldn't weigh down the first load.
const InstallPrompt = lazy(() => import("@/components/InstallPrompt"));
// Hold a profile or post link to peek at it.
const LinkPeek = lazy(() => import("@/components/LinkPeek"));

// Lazy-loaded page components
const Index = lazy(() => import("./pages/Index"));
const Auth = lazy(() => import("./pages/Auth"));
const Profile = lazy(() => import("./pages/Profile"));
const Messages = lazy(() => import("./pages/Messages"));
const Groups = lazy(() => import("./pages/Groups"));
const GroupDetail = lazy(() => import("./pages/GroupDetail"));
const Reels = lazy(() => import("./pages/Reels"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Friends = lazy(() => import("./pages/Friends"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Events = lazy(() => import("./pages/Events"));
const SavedPosts = lazy(() => import("./pages/SavedPosts"));
const Settings = lazy(() => import("./pages/Settings"));
const Marketplace = lazy(() => import("./pages/Marketplace"));
const Watch = lazy(() => import("./pages/Watch"));
const Pages = lazy(() => import("./pages/Pages"));
const PageDetail = lazy(() => import("./pages/PageDetail"));
const Ads = lazy(() => import("./pages/Ads"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const OfflineVideos = lazy(() => import("./pages/OfflineVideos"));
const StoryArchive = lazy(() => import("./pages/StoryArchive"));
const Explore = lazy(() => import("./pages/Explore"));
const PostDetail = lazy(() => import("./pages/PostDetail"));
const Menu = lazy(() => import("./pages/Menu"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const AuthConfirm = lazy(() => import("./pages/AuthConfirm"));

// Lazy-loaded skeletons
const FeedSkeleton = lazy(() => import("./components/skeletons/FeedSkeleton"));
const MessagesSkeleton = lazy(() => import("./components/skeletons/MessagesSkeleton"));
const NotificationsSkeleton = lazy(() => import("./components/skeletons/NotificationsSkeleton"));
const ProfileSkeleton = lazy(() => import("./components/skeletons/ProfileSkeleton"));
const GroupsSkeleton = lazy(() => import("./components/skeletons/GroupsSkeleton"));
const EventsSkeleton = lazy(() => import("./components/skeletons/EventsSkeleton"));
const MarketplaceSkeleton = lazy(() => import("./components/skeletons/MarketplaceSkeleton"));
const WatchSkeleton = lazy(() => import("./components/skeletons/WatchSkeleton"));
const ReelsSkeleton = lazy(() => import("./components/skeletons/ReelsSkeleton"));
const FriendsSkeleton = lazy(() => import("./components/skeletons/FriendsSkeleton"));

const queryClient = new QueryClient();

// Page changes as on an iPhone: a new page glides in from the right on a long, soft curve, going
// back glides the page in from the left, and the main tabs simply fade (tab bars don't slide).
// There is no exit animation, so the next page never waits for the previous one to animate out.
// (Plain CSS, so the animation library isn't needed before the first paint.)
const TAB_ROOTS = ["/", "/friends", "/groups", "/notifications", "/menu", "/messages"];

const AnimatedPage = ({ children }: { children: React.ReactNode }) => {
  const navigationType = useNavigationType();
  const { pathname, state } = useLocation();
  // Swiping between the main tabs slides the way your finger went.
  const tabSwipe = (state as { tabSwipe?: "next" | "prev" } | null)?.tabSwipe;
  const motion =
    tabSwipe === "next"
      ? "motion-safe:slide-in-from-right-[22%] duration-[380ms]"
      : tabSwipe === "prev"
        ? "motion-safe:slide-in-from-left-[22%] duration-[380ms]"
        : navigationType === "POP"
      ? "motion-safe:slide-in-from-left-[12%] duration-[380ms]"
      : TAB_ROOTS.includes(pathname)
        ? "duration-150"
        : "motion-safe:slide-in-from-right-[30%] duration-[420ms]";
  // overflow-x-clip: the sliding page never makes the screen scroll sideways.
  return <div data-tab-page="" className={`animate-in fade-in-0 overflow-x-clip [animation-timing-function:cubic-bezier(0.32,0.72,0,1)] ${motion}`}>{children}</div>;
};

/** Signed-in pages: wait for the session (showing the page skeleton), then render or redirect. */
const Protected = ({ children, redirectTo }: { children: React.ReactNode; redirectTo?: string }) => (
  <RequireAuth fallback={<PageFallback />} redirectTo={redirectTo}>
    <AnimatedPage>{children}</AnimatedPage>
  </RequireAuth>
);

// While a page's code loads: an empty page under the bars (no spinner), as in Facebook's app.
const MiniFallback = () => <div className="min-h-screen bg-background" aria-busy="true" />;

const PageFallback = () => {
  const location = useLocation();
  const path = location.pathname;
  // Before the sign-in check finishes the app's bars aren't up yet: draw still copies of them.
  const barsUp = !!useSession();

  const skeleton = (() => {
    if (path === "/" ) return <FeedSkeleton />;
    if (path === "/messages") return <MessagesSkeleton />;
    if (path === "/notifications") return <NotificationsSkeleton />;
    if (path.startsWith("/profile/")) return <ProfileSkeleton />;
    if (path === "/groups" || path.startsWith("/groups/")) return <GroupsSkeleton />;
    if (path === "/events") return <EventsSkeleton />;
    if (path === "/marketplace") return <MarketplaceSkeleton />;
    if (path === "/watch") return <WatchSkeleton />;
    if (path === "/reels") return <ReelsSkeleton />;
    if (path === "/friends") return <FriendsSkeleton />;
    return null;
  })();

  const page = !skeleton ? <MiniFallback /> : <Suspense fallback={<MiniFallback />}>{skeleton}</Suspense>;
  return barsUp || withoutBars(path) ? page : <BootBars path={path}>{page}</BootBars>;
};

// Pages that never show the app's bars: sign-in screens and full-screen Reels.
const withoutBars = (path: string) => path === "/auth" || path === "/auth/confirm" || path === "/forgot-password" || path === "/reset-password" || path.startsWith("/reels");
// Pages with no app frame at all: the sign-in screens. (Reels keeps the bottom bar, dark, as in the
// redesign, so you can always leave it; it has its own top bar.)
const withoutShell = (path: string) => path === "/auth" || path === "/forgot-password" || path === "/reset-password";

/**
 * One header and bottom bar for every signed-in page, kept on screen across page changes
 * (they used to be drawn by each page, so they vanished and slid back in every time).
 */
// The main tabs' code, fetched quietly once the app is idle, so switching tabs never waits.
const preloadTabs = () => {
  void import("./pages/Friends");
  void import("./pages/Reels");
  void import("./pages/Groups");
  void import("./pages/Notifications");
  void import("./pages/Menu");
  void import("./pages/Messages");
  void import("./pages/Profile");
  void import("./pages/Explore");
};

const AppShell = ({ children }: { children: ReactNode }) => {
  const session = useSession();
  const signedIn = !!session;
  useEffect(() => {
    if (!signedIn) return;
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = idle ? idle(preloadTabs) : window.setTimeout(preloadTabs, 2500);
    return () => { if (!idle) window.clearTimeout(id); };
  }, [signedIn]);
  const { pathname } = useLocation();
  const [hideMobileTopBar, setHideMobileTopBar] = useState(false);
  const shell = useMemo(() => ({ setHideMobileTopBar }), []);
  const active = !!session && !withoutShell(pathname);

  return (
    <NavShellContext.Provider value={active ? shell : null}>
      {active && <AppNavigation currentUserId={session.user.id} hideMobileTopBar={hideMobileTopBar} />}
      {session && <EdgeSwipeBack />}
      {session && <TabSwipe />}
      {session && <Suspense fallback={null}><LinkPeek /></Suspense>}
      {children}
    </NavShellContext.Provider>
  );
};

const AppRoutes = () => {
  const location = useLocation();

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes location={location} key={location.pathname}>
        <Route path="/" element={<Protected><Index /></Protected>} />
        {/* The marketing landing page was removed; keep old links working. */}
        <Route path="/landing" element={<Navigate to="/auth" replace />} />
        <Route path="/auth" element={<AnimatedPage><Auth /></AnimatedPage>} />
        <Route path="/auth/confirm" element={<AnimatedPage><AuthConfirm /></AnimatedPage>} />
        <Route path="/forgot-password" element={<AnimatedPage><ForgotPassword /></AnimatedPage>} />
        <Route path="/reset-password" element={<AnimatedPage><ResetPassword /></AnimatedPage>} />
        <Route path="/profile/:userId" element={<Protected><Profile /></Protected>} />
        <Route path="/messages" element={<Protected><Messages /></Protected>} />
        <Route path="/groups" element={<Protected><Groups /></Protected>} />
        <Route path="/groups/:groupId" element={<Protected><GroupDetail /></Protected>} />
        <Route path="/reels" element={<Protected><Reels /></Protected>} />
        <Route path="/reels/:reelId" element={<Protected><Reels /></Protected>} />
        <Route path="/notifications" element={<Protected><Notifications /></Protected>} />
        <Route path="/friends" element={<Protected><Friends /></Protected>} />
        <Route path="/events" element={<Protected><Events /></Protected>} />
        <Route path="/saved" element={<Protected><SavedPosts /></Protected>} />
        <Route path="/settings" element={<Protected><Settings /></Protected>} />
        <Route path="/menu" element={<Protected><Menu /></Protected>} />
        <Route path="/marketplace" element={<Protected><Marketplace /></Protected>} />
        <Route path="/watch" element={<Protected><Watch /></Protected>} />
        <Route path="/pages" element={<Protected><Pages /></Protected>} />
        <Route path="/pages/:pageId" element={<Protected><PageDetail /></Protected>} />
        <Route path="/ads" element={<Protected><Ads /></Protected>} />
        <Route path="/admin" element={<Protected><AdminDashboard /></Protected>} />
        <Route path="/terms" element={<AnimatedPage><TermsOfService /></AnimatedPage>} />
        <Route path="/privacy" element={<AnimatedPage><PrivacyPolicy /></AnimatedPage>} />
        <Route path="/offline-videos" element={<AnimatedPage><OfflineVideos /></AnimatedPage>} />
        <Route path="/story-archive" element={<AnimatedPage><StoryArchive /></AnimatedPage>} />
        <Route path="/explore" element={<Protected><Explore /></Protected>} />
        <Route path="/post/:postId" element={<Protected><PostDetail /></Protected>} />
        <Route path="*" element={<AnimatedPage><NotFound /></AnimatedPage>} />
      </Routes>
    </Suspense>
  );
};

const App = () => {
  useKeyboardInset();

  return (
  <QueryClientProvider client={queryClient}>
    <SessionProvider>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <TooltipProvider>
      {/* Animations follow the phone's "reduce motion" setting: movement is dropped, fades stay. */}
      <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotionFeatures} strict={import.meta.env.DEV}>
        <StatusBarColor />
        <Toaster />
        <BrowserRouter>
          <ScrollToTop />
          <CallProvider>
            <AppShell>
              <AppRoutes />
            </AppShell>
          </CallProvider>
          <PostingBar />
          <ConnectionBar />
          <OutageScreen />
          <Suspense fallback={null}>
            <InstallPrompt />
          </Suspense>
        </BrowserRouter>
      </LazyMotion>
      </MotionConfig>
      </TooltipProvider>
    </ThemeProvider>
    </SessionProvider>
  </QueryClientProvider>
  );
};

export default App;