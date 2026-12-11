import { useEffect, useRef, useState } from "react";
import LoadErrorCard from "@/components/LoadErrorCard";
import PullToRefresh from "@/components/PullToRefresh";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSEO } from "@/hooks/useSEO";
import { useToast } from "@/hooks/use-toast";
import Navigation from "@/components/Navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Bell, MessageCircle, UserPlus, UserCheck, CheckCheck, Users, Share2, MoreHorizontal, BellOff, Trash2, AtSign, CalendarDays, AlertTriangle, Heart } from "@/components/icons";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuTrigger } from "@/components/ui/action-menu";
import { ToastAction } from "@/components/ui/toast";
import ReactionEmoji from "@/components/reactions/ReactionEmoji";
import { PageHeader, Chips } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import NotificationsSkeleton from "@/components/skeletons/NotificationsSkeleton";
import { differenceInCalendarDays } from "date-fns";
import { AnimatePresence, m as motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { cn, friendlyError, toDate } from "@/lib/utils";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { groupMessage, groupNotifications, type GroupableNotification, type NotificationGroup } from "@/lib/notification-groups";
import { dbChannel } from "@/lib/realtime";
import EnablePushBanner from "@/components/EnablePushBanner";
import EmptyState from "@/components/EmptyState";

interface Notification extends GroupableNotification {
  actor_profile?: { full_name: string | null; avatar_url: string | null } | null;
}

type NotificationRow = NotificationGroup<Notification>;

/** What a notification is about, in words: "post", "reel", "group"… */
const aboutWhat = (type: string) => (type.includes("reel") ? "reel" : type.includes("group") ? "group" : type.includes("story") ? "story" : type.includes("event") ? "event" : "post");

/** How many notifications load at a time. */
const PAGE = 30;

/** "now", "6m", "3h", "2d", "5w", as Instagram shows it. */
const shortAgo = (when: Date) => {
  const mins = Math.max(0, Math.round((Date.now() - when.getTime()) / 60000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days}d` : `${Math.round(days / 7)}w`;
};

/** The badge on each photo: what happened, in one small round icon. One ink, with Clay for likes, so the list stays calm. */
const BADGES: Record<string, { icon: typeof Bell; tone: string; fill?: boolean }> = {
  like: { icon: Heart, tone: "bg-primary text-primary-foreground", fill: true },
  comment: { icon: MessageCircle, tone: "bg-foreground text-background", fill: true },
  tag: { icon: UserPlus, tone: "bg-foreground text-background" },
  mention: { icon: AtSign, tone: "bg-foreground text-background" },
  event_reminder: { icon: CalendarDays, tone: "bg-foreground text-background" },
  usage_alert: { icon: AlertTriangle, tone: "bg-foreground text-background" },
  friend_request: { icon: UserPlus, tone: "bg-foreground text-background" },
  friend_accepted: { icon: UserCheck, tone: "bg-foreground text-background" },
  group_added: { icon: Users, tone: "bg-foreground text-background" },
  group_invite: { icon: Users, tone: "bg-foreground text-background" },
  share: { icon: Share2, tone: "bg-foreground text-background" },
};

const Notifications = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  useSEO({ title: "Notifications", description: "Your Ember notifications." });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  // 30 at a time, with "See previous notifications" at the bottom, as Facebook does.
  const [limit, setLimit] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const checkAuth = useEffectEvent(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      navigate("/auth");
      return;
    }
    setCurrentUserId(session.user.id);
  });

  useEffect(() => {
    checkAuth();
  }, [navigate, checkAuth]);

  const loadNotifications = useEffectEvent(async () => {
    if (!currentUserId) return;

    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", currentUserId)
      .order("created_at", { ascending: false })
      .limit(limit + 1);

    if (error) {
      // Keep what's on screen if there is something; otherwise say it didn't load.
      setLoadFailed(true);
      setIsLoading(false);
      setLoadingMore(false);
      return;
    }
    setLoadFailed(false);

    // One extra row tells us whether there are older ones.
    setHasMore((data?.length ?? 0) > limit);
    setLoadingMore(false);
    const notifs = (data || []).slice(0, limit);
    const actorIds = [...new Set(notifs.map(n => n.actor_id).filter((id): id is string => !!id))];
    let actorMap: Record<string, { full_name: string | null; avatar_url: string | null }> = {};
    if (actorIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url")
        .in("id", actorIds);
      if (profiles) {
        actorMap = Object.fromEntries(profiles.map(p => [p.id, { full_name: p.full_name, avatar_url: p.avatar_url }]));
      }
    }

    const enriched: Notification[] = notifs.map(n => ({
      ...n,
      actor_profile: n.actor_id ? actorMap[n.actor_id] || null : null,
    }));

    setNotifications(groupNotifications(enriched));
    setIsLoading(false);
  });

  const setupRealtimeSubscription = useEffectEvent(() => {
    const channel = dbChannel("notifications-page")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${currentUserId}`,
        },
        () => {
          loadNotifications();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  });

  useEffect(() => {
    if (currentUserId) {
      loadNotifications();
      return setupRealtimeSubscription();
    }
  }, [currentUserId, loadNotifications, setupRealtimeSubscription]);

  const markAsRead = async (notification: NotificationRow) => {
    await supabase
      .from("notifications")
      .update({ read: true })
      .in("id", notification.memberIds);

    loadNotifications();
  };

  const markAllAsRead = async () => {
    if (!currentUserId) return;
    await supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", currentUserId)
      .eq("read", false);

    loadNotifications();
  };

  const handleNotificationClick = async (notification: NotificationRow) => {
    // Mark as read first
    if (!notification.read) {
      await markAsRead(notification);
    }
    
    // Navigate based on notification type
    switch (notification.type) {
      case "like":
      case "comment":
      case "tag":
      case "mention":
        // Navigate to the post (related_id is post_id)
        if (notification.related_id) {
          navigate(`/post/${notification.related_id}`);
        }
        break;
      case "friend_request":
      case "friend_accepted":
        // Navigate to the friend's profile or friends page
        navigate("/friends");
        break;
      case "group_added":
        if (notification.related_id) navigate(`/groups/${notification.related_id}`);
        break;
      case "event_reminder":
        navigate("/events");
        break;
      case "usage_alert":
        navigate("/admin");
        break;
      case "group_invite": {
        // Group chat invites are answered in Messages, community invites on the Groups tab.
        const { data } = notification.related_id
          ? await supabase.from("groups").select("*").eq("id", notification.related_id).maybeSingle()
          : { data: null };
        navigate((data as { is_chat?: boolean } | null)?.is_chat ? "/messages" : "/groups");
        break;
      }
      default:
        // Default navigation
        break;
    }
  };

  const getNotificationIcon = (type: string, small = false) => {
    const size = small ? "h-[22px] w-[22px] ring-2 ring-background" : "h-12 w-12";
    const iconSize = small ? "h-3 w-3" : "h-5 w-5";
    if (type === "reaction") {
      return <div className={cn(size, "rounded-full bg-card")}><ReactionEmoji type="like" className="h-full w-full" /></div>;
    }
    const badge = BADGES[type] ?? { icon: Bell, tone: "bg-foreground text-background" };
    const Icon = badge.icon;
    return (
      <div className={cn(size, badge.tone, "flex items-center justify-center rounded-full")}>
        <Icon className={iconSize} {...(badge.fill ? { fill: "currentColor" } : {})} />
      </div>
    );
  };

  // Friend requests are answered right in the list, as on Instagram.
  const [pendingFrom, setPendingFrom] = useState<Set<string>>(new Set());
  const [answered, setAnswered] = useState<Record<string, "accepted" | "declined">>({});
  const requesters = notifications.filter((n) => n.type === "friend_request" && n.actor_id).map((n) => n.actor_id as string);
  const requestersKey = [...new Set(requesters)].sort().join(",");
  useEffect(() => {
    if (!currentUserId || !requestersKey) return;
    let cancelled = false;
    void supabase.from("friendships").select("user_id").eq("friend_id", currentUserId).eq("status", "pending").in("user_id", requestersKey.split(","))
      .then(({ data }) => { if (!cancelled) setPendingFrom(new Set((data ?? []).map((r: { user_id: string }) => r.user_id))); });
    return () => { cancelled = true; };
  }, [currentUserId, requestersKey]);

  const answerRequest = async (n: NotificationRow, accept: boolean) => {
    if (!currentUserId || !n.actor_id) return;
    const from = n.actor_id;
    setAnswered((a) => ({ ...a, [n.id]: accept ? "accepted" : "declined" }));
    const base = supabase.from("friendships");
    const { error } = accept
      ? await base.update({ status: "accepted" }).eq("user_id", from).eq("friend_id", currentUserId).eq("status", "pending")
      : await base.delete().eq("user_id", from).eq("friend_id", currentUserId).eq("status", "pending");
    if (error) {
      setAnswered((a) => { const next = { ...a }; delete next[n.id]; return next; });
      toast({ title: accept ? "Couldn't accept the request" : "Couldn't delete the request", description: friendlyError(error), variant: "destructive" });
      return;
    }
    if (!n.read) void markAsRead(n);
  };

  // ⋯ on a notification, as on Facebook: remove it, or stop notifications about that thing.
  const removeNotification = async (n: NotificationRow) => {
    setNotifications((prev) => prev.filter((x) => x.id !== n.id));
    const { error } = await supabase.from("notifications").delete().in("id", n.memberIds);
    if (error) {
      toast({ title: "Couldn't remove it", variant: "destructive" });
      loadNotifications();
    } else {
      toast({ title: "Notification removed" });
    }
  };

  const muteAbout = async (n: NotificationRow) => {
    if (!currentUserId || !n.related_id) return;
    const relatedId = n.related_id;
    const { error } = await supabase.from("notification_mutes").upsert({ user_id: currentUserId, related_id: relatedId });
    if (error) {
      toast({ title: "Couldn't turn them off", variant: "destructive" });
      return;
    }
    toast({
      title: `You won't get notifications about this ${aboutWhat(n.type)}`,
      action: (
        <ToastAction altText="Undo" onClick={() => void supabase.from("notification_mutes").delete().eq("user_id", currentUserId).eq("related_id", relatedId)}>
          Undo
        </ToastAction>
      ),
    });
  };

  const seeMore = () => {
    setLoadingMore(true);
    setLimit((l) => l + PAGE);
  };
  // Older notifications, when asked for.
  useEffect(() => {
    if (limit > PAGE) loadNotifications();
  }, [limit, loadNotifications]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const shown = filter === "unread" ? notifications.filter((n) => !n.read) : notifications;

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation currentUserId={currentUserId || undefined} />
        <NotificationsSkeleton />
      </div>
    );
  }

  // New (not read yet) first, then the rest by when: Today, This week, Earlier.
  const sections = (() => {
    const out: { title: string; rows: NotificationRow[]; offset: number }[] = [];
    const add = (title: string, rows: NotificationRow[]) => {
      if (rows.length) out.push({ title, rows, offset: out.reduce((n, s) => n + s.rows.length, 0) });
    };
    const read = shown.filter((n) => n.read);
    const age = (n: NotificationRow) => differenceInCalendarDays(new Date(), toDate(n.created_at));
    add("New", shown.filter((n) => !n.read));
    add("Today", read.filter((n) => age(n) < 1));
    add("This week", read.filter((n) => age(n) >= 1 && age(n) < 7));
    add("Earlier", read.filter((n) => age(n) >= 7));
    return out;
  })();

  return (
    <div className="content-fade min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} />
      
      <PullToRefresh onRefresh={async () => { await loadNotifications(); }}>
      <div className="page-flush max-w-[800px] mx-auto px-0 sm:px-4 pb-6 sm:py-6">
        <PageHeader
          back
          title="Notifications"
          subtitle={unreadCount > 0 ? `${unreadCount} unread` : undefined}
          actions={unreadCount > 0 ? (
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 rounded-full px-3 text-[13px] font-semibold text-primary hover:text-primary" onClick={markAllAsRead}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </Button>
          ) : undefined}
          className="sm:mb-4"
        >
          <Chips
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "unread", label: unreadCount > 0 ? `Unread · ${unreadCount}` : "Unread" },
            ]}
          />
        </PageHeader>

        <EnablePushBanner />

        {loadFailed && notifications.length === 0 ? (
          <LoadErrorCard what="your notifications" onRetry={() => loadNotifications()} className="mt-2 sm:mt-0" />
        ) : (
        <Card className="feed-section flat-list overflow-hidden mt-2 sm:mt-0">
          {shown.length === 0 ? (
            <EmptyState
              emoji={filter === "unread" && notifications.length > 0 ? "party" : "bell"}
              title={filter === "unread" && notifications.length > 0 ? "You're all caught up" : "No notifications yet"}
              text={filter === "unread" && notifications.length > 0 ? "Nothing new since you last looked." : "Likes, comments and friend requests will show up here."}
            />
          ) : (
            <div className="pb-2">
              {sections.map((sec, si) => (
                <section key={sec.title} aria-label={sec.title}>
                  <motion.h2
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.3, delay: si * 0.06 }}
                    className="px-4 pb-1.5 pt-5 font-display text-[19px] font-medium"
                  >
                    {sec.title}
                  </motion.h2>
                  <AnimatePresence initial={false}>
                    {sec.rows.map((notification, i) => (
                      <NotificationItem
                        key={notification.id}
                        n={notification}
                        index={sec.offset + i}
                        badge={getNotificationIcon(notification.type, true)}
                        icon={getNotificationIcon(notification.type)}
                        onOpen={() => handleNotificationClick(notification)}
                        onRemove={() => void removeNotification(notification)}
                        onMute={notification.related_id && !notification.type.startsWith("friend_") ? () => void muteAbout(notification) : undefined}
                        about={aboutWhat(notification.type)}
                        request={notification.type === "friend_request" && notification.actor_id && (pendingFrom.has(notification.actor_id) || answered[notification.id])
                          ? { state: answered[notification.id] ?? "pending", onAnswer: (yes) => void answerRequest(notification, yes) }
                          : undefined}
                      />
                    ))}
                  </AnimatePresence>
                </section>
              ))}
              {hasMore && filter === "all" && (
                <div className="p-3">
                  <Button variant="secondary" className="w-full rounded-xl" onClick={seeMore} disabled={loadingMore}>
                    {loadingMore ? "Loading…" : "See previous notifications"}
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>
        )}
      </div>
      </PullToRefresh>
      
    </div>
  );
};

/** The name at the start of a notification, in bold ("Tunde Bakare liked your photo"). */
function Message({ n }: { n: NotificationRow }) {
  const text = groupMessage(n);
  const names = [n.actors[0]?.name, n.actor_profile?.full_name].filter((x): x is string => !!x);
  const lead = names.find((name) => text.startsWith(`${name} `));
  if (!lead) return <>{text}</>;
  return <><span className="font-semibold text-foreground">{lead}</span>{text.slice(lead.length)}</>;
}

/**
 * One notification. It slides in with the rest, swipes left to remove (or use ⋯), and a friend
 * request carries its own Confirm and Delete.
 */
function NotificationItem({ n, index, badge, icon, onOpen, onRemove, onMute, about, request }: {
  n: NotificationRow;
  index: number;
  badge: React.ReactNode;
  icon: React.ReactNode;
  onOpen: () => void;
  onRemove: () => void;
  onMute?: () => void;
  about: string;
  request?: { state: "pending" | "accepted" | "declined"; onAnswer: (yes: boolean) => void };
}) {
  const unread = !n.read;
  // A swipe isn't a tap: letting go after dragging doesn't open the notification.
  const dragged = useRef(false);
  const x = useMotionValue(0);
  const reveal = useTransform(x, [-120, -8, 0], [1, 0.5, 0]);
  const onDragEnd = (_: unknown, info: PanInfo) => {
    setTimeout(() => { dragged.current = false; }, 0);
    if (info.offset.x < -110 || info.velocity.x < -650) onRemove();
  };
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0, transition: { duration: 0.36, delay: Math.min(index, 12) * 0.03, ease: [0.22, 1, 0.36, 1] } }}
      exit={{ opacity: 0, height: 0, x: -60, transition: { duration: 0.25 } }}
      className="relative mx-1.5 overflow-hidden rounded-2xl sm:mx-2"
    >
      {/* Behind the row: what a swipe to the left does. */}
      <motion.div style={{ opacity: reveal }} className="absolute inset-0 flex items-center justify-end rounded-2xl bg-destructive pr-5 text-sm font-semibold text-white" aria-hidden="true">
        <Trash2 className="mr-1.5 h-4 w-4" /> Remove
      </motion.div>
      <motion.div
        drag="x"
        style={{ x }}
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.6, right: 0 }}
        onDragStart={() => { dragged.current = true; }}
        onDragEnd={onDragEnd}
        className={cn("relative flex flex-wrap items-start rounded-2xl bg-card", unread && "bg-[color-mix(in_srgb,hsl(var(--primary))_7%,hsl(var(--card)))]")}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl py-3 pl-3 pr-1 text-left transition-colors active:bg-accent/60 focus-visible:bg-accent focus-visible:outline-none"
          onClick={() => { if (!dragged.current) onOpen(); }}
        >
          <div className="relative flex-shrink-0">
            {n.actor_profile && n.actors.length > 1 ? (
              // Two people stacked, as Facebook shows a group.
              <div className="relative h-12 w-12">
                {n.actors.slice(0, 2).reverse().map((actor, i) => (
                  <Avatar key={actor.id ?? i} className={cn("absolute h-9 w-9 border-2 border-card", i === 0 ? "right-0 top-0" : "bottom-0 left-0")}>
                    <AvatarImage src={actor.avatar_url || ""} />
                    <AvatarFallback className="bg-secondary text-xs">{actor.name[0]?.toUpperCase() || "U"}</AvatarFallback>
                  </Avatar>
                ))}
                <div className="absolute -bottom-0.5 -right-0.5">{badge}</div>
              </div>
            ) : n.actor_profile ? (
              <div className="relative">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={n.actor_profile.avatar_url || ""} />
                  <AvatarFallback className="bg-secondary text-sm">{n.actor_profile.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                </Avatar>
                <div className="absolute -bottom-0.5 -right-0.5">{badge}</div>
              </div>
            ) : icon}
          </div>

          <div className="min-w-0 flex-1 pt-0.5">
            <p className={cn("text-[15px] leading-snug", unread ? "text-foreground" : "text-foreground/80")}>
              <Message n={n} />
              <span className={cn("ml-1.5 whitespace-nowrap text-[13px]", unread ? "font-medium text-primary" : "text-muted-foreground")}>
                {shortAgo(toDate(n.created_at))}
              </span>
            </p>
          </div>

          {unread && <span className="mt-4 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-primary" aria-label="Unread" />}
        </button>
        <ActionMenu>
          <ActionMenuTrigger asChild>
            <button type="button" aria-label="Notification options" className="tap-target mr-1.5 mt-3.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent">
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </ActionMenuTrigger>
          <ActionMenuContent align="end" className="w-64">
            <ActionMenuItem onSelect={onRemove}>
              <Trash2 className="mr-2 h-4 w-4" /> Remove this notification
            </ActionMenuItem>
            {onMute && (
              <ActionMenuItem onSelect={onMute}>
                <BellOff className="mr-2 h-4 w-4" /> Turn off notifications about this {about}
              </ActionMenuItem>
            )}
          </ActionMenuContent>
        </ActionMenu>
        {request && (
          <div className="basis-full pb-3 pl-[72px] pr-3">
            <AnimatePresence mode="wait" initial={false}>
              {request.state === "pending" ? (
                <motion.div key="ask" exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }} className="flex gap-2">
                  <motion.button type="button" whileTap={{ scale: 0.95 }} onClick={() => request.onAnswer(true)}
                    className="inline-flex h-9 flex-1 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground sm:flex-none sm:px-6">
                    Confirm
                  </motion.button>
                  <motion.button type="button" whileTap={{ scale: 0.95 }} onClick={() => request.onAnswer(false)}
                    className="inline-flex h-9 flex-1 items-center justify-center rounded-full bg-secondary text-sm font-semibold sm:flex-none sm:px-6">
                    Delete
                  </motion.button>
                </motion.div>
              ) : (
                <motion.p key="done" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground" role="status">
                  {request.state === "accepted" && <UserCheck className="h-4 w-4 text-primary" />}
                  {request.state === "accepted" ? "You're now friends" : "Request deleted"}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

export default Notifications;
