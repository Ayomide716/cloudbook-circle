import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bookmark,
  ScanLine,
  CalendarDays,
  ChevronRight,
  Compass,
  FileText,
  LogOut,
  Megaphone,
  MonitorPlay,
  Settings,
  Shield,
  ShoppingBag,
  Users,
  UsersRound,
  type LucideIcon,
  Download,
  History,
  LayoutDashboard,
  UserPlus,
} from "@/components/icons";
import Navigation from "@/components/Navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useSEO } from "@/hooks/useSEO";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { cn } from "@/lib/utils";
import { features } from "@/lib/features";
import { disablePush } from "@/lib/web-push";
import { inviteUrl } from "@/lib/referral";
import GroupShortcuts from "@/components/GroupShortcuts";
import QrScanner from "@/components/QrScanner";

/** A place in the grid of small ink icons. */
interface Place {
  icon: LucideIcon;
  label: string;
  path: string;
  /** Muted for now (see features.extras): Watch, Marketplace, Pages and Ad Manager come back here. */
  extra?: boolean;
}

/**
 * Every place, as one tidy grid of small icons, four across. Adding Watch, Marketplace or Ad
 * Manager later adds a row, not a screen of scrolling. (Home, Reels and Chats are tabs.)
 */
const PLACES: Place[] = [
  { icon: Users, label: "Friends", path: "/friends" },
  { icon: UsersRound, label: "Groups", path: "/groups" },
  { icon: Bookmark, label: "Saved", path: "/saved" },
  { icon: CalendarDays, label: "Events", path: "/events" },
  { icon: Compass, label: "Explore", path: "/explore" },
  { icon: History, label: "Archive", path: "/story-archive" },
  { icon: Download, label: "Downloads", path: "/offline-videos" },
  { icon: MonitorPlay, label: "Watch", path: "/watch", extra: true },
  { icon: ShoppingBag, label: "Marketplace", path: "/marketplace", extra: true },
  { icon: FileText, label: "Pages", path: "/pages", extra: true },
  { icon: Megaphone, label: "Ads", path: "/ads", extra: true },
];

/** One quiet row at the bottom: an icon, its name and a chevron. */
const MenuRow = ({ icon: Icon, label, onClick, danger }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn("flex h-12 w-full items-center gap-3 px-4 text-left transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-accent/60 active:bg-accent", danger && "text-destructive")}
  >
    <Icon className={cn("h-5 w-5 shrink-0", danger ? "text-destructive" : "text-muted-foreground")} />
    <span className="flex-1 text-[15px] font-medium">{label}</span>
    {!danger && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" />}
  </button>
);

/** Settings, the legal pages and (for admins) the admin page, then log out. */
const ROWS: { icon: LucideIcon; label: string; path: string; adminOnly?: boolean }[] = [
  { icon: Settings, label: "Settings and privacy", path: "/settings" },
  { icon: FileText, label: "Terms of service", path: "/terms" },
  { icon: Shield, label: "Privacy policy", path: "/privacy" },
  { icon: LayoutDashboard, label: "Admin", path: "/admin", adminOnly: true },
];

/**
 * The Menu tab, as in Facebook's app: a full page (not a pop-up) with your profile,
 * a simple list of shortcuts to every other section, then settings, help and log out.
 */
/** What the menu showed last time, so coming back to it doesn't flash "Your profile" and "–". */
let lastSeen: {
  userId: string;
  profile: { full_name: string | null; avatar_url: string | null; cover_url: string | null } | null;
  friendCount: number | null;
  requestCount: number;
  isAdmin: boolean;
} | null = null;

const Menu = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  useSEO({ title: "Menu", description: "Shortcuts to everything on Ember." });
  const [userId, setUserId] = useState<string | null>(lastSeen?.userId ?? null);
  const [profile, setProfile] = useState(lastSeen?.profile ?? null);
  const [friendCount, setFriendCount] = useState<number | null>(lastSeen?.friendCount ?? null);
  const [requestCount, setRequestCount] = useState(lastSeen?.requestCount ?? 0);
  const [isAdmin, setIsAdmin] = useState(lastSeen?.isAdmin ?? false);
  // The header couldn't load (patchy data): show a retry instead of placeholders that never fill.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useEffectEvent(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate("/auth");
      return;
    }
    const id = session.user.id;
    setUserId(id);
    setLoadFailed(false);
    const [{ data: profileData, error: profileError }, { data: role }, friends, requests] = await Promise.all([
      supabase.from("profiles").select("full_name, avatar_url, cover_url").eq("id", id).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", id).eq("role", "admin").maybeSingle(),
      supabase
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .eq("status", "accepted")
        .or(`user_id.eq.${id},friend_id.eq.${id}`),
      supabase
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .eq("friend_id", id),
    ]);
    if (profileData) setProfile(profileData);
    if (profileError || friends.error) setLoadFailed(true);
    setIsAdmin(!!role);
    if (!friends.error) setFriendCount(friends.count ?? 0);
    if (!requests.error) setRequestCount(requests.count ?? 0);
    lastSeen = {
      userId: id,
      profile: profileData ?? null,
      friendCount: friends.error ? null : friends.count ?? 0,
      requestCount: requests.error ? 0 : requests.count ?? 0,
      isAdmin: !!role,
    };
  });

  useEffect(() => {
    load();
    // Back online after a failed load: fill the header in without a tap.
    const retry = () => load();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [load]);

  const [scanning, setScanning] = useState(false);
  const closeScanner = useCallback(() => setScanning(false), []);

  const handleLogout = async () => {
    // This phone stops getting the account's alerts once you've logged out.
    await disablePush();
    lastSeen = null;
    await supabase.auth.signOut();
    navigate("/auth");
  };

  const initial = profile?.full_name?.[0]?.toUpperCase() || "U";

  const card = "rounded-2xl bg-card dark:border dark:border-border";
  const places = PLACES.filter((p) => !p.extra || features.extras);

  // Invite is a tile too: the phone's share sheet, or the link copied where there's none.
  const invite = async () => {
    if (!userId) return;
    const url = inviteUrl(userId);
    if (navigator.share) {
      try { await navigator.share({ title: "Join me on Ember", url }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); toast({ title: "Invite link copied", variant: "success" }); }
    catch { toast({ title: "Your invite link", description: url }); }
  };

  const tile = "relative flex flex-col items-center gap-1.5 rounded-xl py-1.5 text-[12px] font-medium text-foreground active:opacity-60";
  const iconBox = "flex h-11 w-11 items-center justify-center rounded-[14px] bg-foreground/[0.05] dark:bg-foreground/10";

  return (
    // A soft page with cards on it. The colour runs on under the floating tab bar too, so no
    // lighter strip shows.
    <div className="min-h-screen bg-secondary dark:bg-background max-md:-mb-[calc(6.75rem+env(safe-area-inset-bottom,0px))] max-md:pb-[calc(6.75rem+env(safe-area-inset-bottom,0px))]">
      <Navigation currentUserId={userId || undefined} />

      <div className="page-stagger mx-auto max-w-2xl px-4 pb-6 pt-3 sm:py-4">
        <div className="mb-2 flex h-11 items-center justify-between">
          <h1 className="font-display text-[28px] font-medium leading-tight tracking-tight">Menu</h1>
          <button type="button" onClick={() => navigate("/settings")} aria-label="Settings and privacy" className="-mr-2.5 flex h-11 w-11 items-center justify-center rounded-full text-foreground active:bg-card">
            <Settings className="h-[22px] w-[22px]" />
          </button>
        </div>

        {/* You, in one slim row: photo and name open your profile; the icon scans a friend's code. */}
        <section className={cn(card, "overflow-hidden")}>
          <div className="flex items-center gap-3 py-2.5 pl-3 pr-2">
            <button type="button" onClick={() => userId && navigate(`/profile/${userId}`)} aria-label="View your profile" className="flex min-w-0 flex-1 items-center gap-3 text-left">
              <Avatar className="h-10 w-10 shrink-0">
                <AvatarImage src={profile?.avatar_url || undefined} alt="" />
                <AvatarFallback className={cn("text-sm font-bold", profile ? "bg-secondary text-foreground" : "animate-pulse bg-muted text-transparent")}>{initial}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1">
                {profile || loadFailed ? (
                  <span className="block truncate text-[16px] font-semibold leading-5">{profile?.full_name || "Your profile"}</span>
                ) : (
                  <Skeleton className="mb-1 h-4 w-28" />
                )}
                <span className="block truncate text-[13px] text-muted-foreground">
                  {friendCount === null && loadFailed ? "Couldn't load. Check your connection." : "View your profile"}
                </span>
              </span>
            </button>
            <button type="button" onClick={() => setScanning(true)} aria-label="Scan a QR code" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-foreground active:bg-secondary">
              <ScanLine className="h-5 w-5" />
            </button>
          </div>
          {loadFailed && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
              <span className="text-[13px] text-muted-foreground">Some details didn't load.</span>
              <Button variant="secondary" size="sm" onClick={() => load()} className="h-8 rounded-lg px-3 text-[13px] font-semibold">
                Try again
              </Button>
            </div>
          )}
        </section>
        <QrScanner open={scanning} onClose={closeScanner} />

        {/* Every place in one grid of small ink icons. Friends shows how many requests are waiting. */}
        <nav aria-label="Shortcuts" className={cn(card, "mt-3 grid grid-cols-4 gap-y-1 px-1.5 py-2.5")}>
          {places.map((p) => {
            const count = p.path === "/friends" ? requestCount : 0;
            return (
              <button
                key={p.path}
                type="button"
                onClick={() => navigate(p.path)}
                aria-label={count > 0 ? `${p.label}, ${count} ${count === 1 ? "request" : "requests"}` : p.label}
                className={tile}
              >
                <span className={iconBox}><p.icon className="h-[22px] w-[22px]" /></span>
                <span className="max-w-full truncate px-0.5">{p.label}</span>
                {count > 0 && (
                  <span className="absolute left-1/2 top-0.5 ml-2.5 h-[17px] min-w-[17px] rounded-full bg-badge px-1 text-center text-[10.5px] font-bold leading-[17px] text-white ring-2 ring-card">
                    {count > 9 ? "9+" : count}
                  </span>
                )}
              </button>
            );
          })}
          <button type="button" onClick={() => void invite()} className={tile} aria-label="Invite friends">
            <span className={iconBox}><UserPlus className="h-[22px] w-[22px]" /></span>
            Invite
          </button>
        </nav>

        {/* Your groups, as small thumbnails in one sideways row. */}
        {userId && <div className="mt-3 empty:hidden">
          <GroupShortcuts userId={userId} compact />
        </div>}

        {/* The rest: a short, quiet list. */}
        <section className={cn(card, "mt-3 divide-y divide-border/50")}>
          {ROWS.filter((r) => !r.adminOnly || isAdmin).map((r) => (
            <MenuRow key={r.path} icon={r.icon} label={r.label} onClick={() => navigate(r.path)} />
          ))}
          <MenuRow icon={LogOut} label="Log out" onClick={() => void handleLogout()} danger />
        </section>
      </div>
    </div>
  );
};

export default Menu;
