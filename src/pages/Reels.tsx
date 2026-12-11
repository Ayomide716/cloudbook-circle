import { publicUrl } from "@/lib/native/platform";
import { REEL_MAX_SECONDS } from "@/lib/video-compress";
import { useState, useEffect, useRef } from "react";
import { useSingleFlight } from "@/hooks/use-single-flight";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSEO } from "@/hooks/useSEO";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import type { User } from "@supabase/supabase-js";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { Plus, Send, Film, ChevronUp, ChevronDown, ArrowLeft, Home, MessageCircle } from "@/components/icons";
import { Textarea } from "@/components/ui/textarea";
import VideoUpload from "@/components/VideoUpload";
// Navigation removed - Reels uses its own minimal top bar
import ReelCard from "@/components/ReelCard";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AvatarImage } from "@/components/ui/avatar";
import {
} from "@/components/ui/alert-dialog";
import { useMyProfile } from "@/hooks/use-my-profile";
import { CommentThread } from "@/components/comments/CommentThread";
import CommentsSheet from "@/components/comments/CommentsSheet";
import { sendOnEnter, useAutoGrow } from "@/lib/enter-key";
import { playSound } from "@/lib/sounds";
import { cn, friendlyError } from "@/lib/utils";
import { m as motion } from "framer-motion";
import { POSTED_EVENT, isVideoJobRef, postWhenReady } from "@/lib/video-jobs";
import { deleteWithUndo } from "@/lib/undo-delete";
import { useDarkStatusBar } from "@/lib/status-bar";

interface Reel {
  id: string;
  video_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  created_at: string;
  user_id: string;
  views_count: number | null;
  likes_count: number | null;
  shares_count: number | null;
  profiles: { full_name: string | null; avatar_url: string | null };
  reel_likes: { user_id: string }[];
  reel_comments: Array<{
    id: string; content: string; user_id: string; created_at: string | null;
    /** Missing until the database update for replies has been run. */
    parent_id?: string | null;
    profiles: { full_name: string | null; avatar_url: string | null };
  }>;
}

const PAGE = 8;
const REEL_SELECT = `*, profiles (full_name, avatar_url), reel_likes (user_id), reel_comments (*, profiles (full_name, avatar_url))`;

export default function Reels() {
  // Black status bar with light icons over the reels, whatever the theme.
  useDarkStatusBar();
  const navigate = useNavigate();
  const { reelId: paramReelId } = useParams();
  useSEO({ title: "Reels", description: "Watch short videos on Ember." });
  const [reels, setReels] = useState<Reel[]>([]);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const { toast } = useToast();
  const [activeReelId, setActiveReelId] = useState<string | null>(null);
  const [showComments, setShowComments] = useState(false);
  // How far the comment sheet is being dragged down, so the shrunk video grows back with it.
  const [sheetDrag, setSheetDrag] = useState<number | null>(null);
  // While the comment sheet is up, the tab bar steps aside (html[data-immersive] in index.css).
  useEffect(() => {
    document.documentElement.toggleAttribute("data-immersive", showComments);
    return () => document.documentElement.removeAttribute("data-immersive");
  }, [showComments]);
  const [commentText, setCommentText] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null);
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const reelCommentBox = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(reelCommentBox, commentText, 110);
  const [showUpload, setShowUpload] = useState(false);
  // The tab bar's ➕ → Reel opens the upload straight away (via /reels?create=1).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("create") !== "1") return;
    setShowUpload(true);
    const next = new URLSearchParams(searchParams);
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const [uploadCaption, setUploadCaption] = useState("");
  const [uploadVideoUrl, setUploadVideoUrl] = useState("");
  const [isMuted, setIsMuted] = useState(true);
  // Auto scroll: when a reel ends, the next one comes up. Off unless you turn it on (⋯ → Auto scroll);
  // until then a reel plays again when it ends.
  const [autoScroll, setAutoScroll] = useState(() => {
    try {
      return localStorage.getItem("ember:reels-autoscroll") === "on";
    } catch {
      return false;
    }
  });
  const toggleAutoScroll = () => {
    setAutoScroll((on) => {
      try {
        localStorage.setItem("ember:reels-autoscroll", on ? "off" : "on");
      } catch {
        // Private mode: only this visit remembers.
      }
      toast({ title: on ? "Auto scroll off" : "Auto scroll on", description: on ? "Reels play again when they end." : "The next reel comes up when one ends." });
      return !on;
    });
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const myProfile = useMyProfile();
  // "For you" is everyone's reels; "Friends" only your friends' (and yours).
  const [tab, setTab] = useState<"for-you" | "friends">("for-you");
  const shown = tab === "friends" ? reels.filter((r) => friendIds.has(r.user_id) || r.user_id === user?.id) : reels;

  const loadFriendIds = async (userId: string) => {
    const { data } = await supabase
      .from("friendships")
      .select("user_id, friend_id, status")
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`);
    const accepted = new Set<string>();
    const pending = new Set<string>();
    data?.forEach(f => {
      const otherId = f.user_id === userId ? f.friend_id : f.user_id;
      if (f.status === "accepted") accepted.add(otherId);
      else if (f.status === "pending") pending.add(otherId);
    });
    setFriendIds(accepted);
    setPendingIds(pending);
  };

  const handleFollow = async (targetUserId: string) => {
    if (!user) return;
    const isFriend = friendIds.has(targetUserId);
    const isPending = pendingIds.has(targetUserId);
    if (isFriend) {
      // Unfriending is done from their profile, never by one tap on a reel.
      return;
    } else if (isPending) {
      // Cancel pending request
      await supabase.from("friendships").delete()
        .or(`and(user_id.eq.${user.id},friend_id.eq.${targetUserId}),and(user_id.eq.${targetUserId},friend_id.eq.${user.id})`);
      setPendingIds(prev => { const n = new Set(prev); n.delete(targetUserId); return n; });
    } else {
      const { error } = await supabase.from("friendships").insert({ user_id: user.id, friend_id: targetUserId, status: "pending" });
      if (!error) {
        setPendingIds(prev => new Set(prev).add(targetUserId));
      }
    }
  };

  const checkAuth = useEffectEvent(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { navigate("/auth"); return; }
    setUser(session.user);
    loadFriendIds(session.user.id);
  });

  const loadReels = useEffectEvent(async () => {
    setLoading(true);
    // A few to start (the first plays sooner), more as you swipe (loadMore). A shared link
    // loads further back, to find its reel.
    const { data, error } = await supabase
      .from("reels")
      .select(REEL_SELECT)
      .order("created_at", { ascending: false })
      .limit(paramReelId ? 40 : PAGE);
    setHasMore((data?.length ?? 0) >= (paramReelId ? 40 : PAGE));
    if (error) {
      toast({ title: "Couldn't load reels", variant: "destructive" });
    } else {
      setReels(data || []);
      if (data && data.length > 0) {
        // If opened via shared link, start on that reel
        const targetId = paramReelId && data.find(r => r.id === paramReelId) ? paramReelId : data[0].id;
        setActiveReelId(targetId);
        // Scroll to the target reel after render
        if (paramReelId && targetId === paramReelId) {
          const idx = data.findIndex(r => r.id === paramReelId);
          if (idx > 0) {
            setTimeout(() => {
              containerRef.current?.scrollTo({ top: idx * (containerRef.current?.clientHeight || 0) });
            }, 100);
          }
        }
      }
    }
    setLoading(false);
  });

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Reload when opening a different shared reel link.
  useEffect(() => {
    loadReels();
  }, [paramReelId, loadReels]);

  const [hasMore, setHasMore] = useState(true);
  const loadingMore = useRef(false);
  const loadMore = async () => {
    const last = reels[reels.length - 1];
    if (!hasMore || loadingMore.current || !last) return;
    loadingMore.current = true;
    const { data } = await supabase.from("reels").select(REEL_SELECT).order("created_at", { ascending: false }).lt("created_at", last.created_at).limit(PAGE);
    loadingMore.current = false;
    if (!data) return;
    setHasMore(data.length >= PAGE);
    setReels((prev) => [...prev, ...data.filter((d) => !prev.some((p) => p.id === d.id))]);
  };

  const handleLike = async (reelId: string) => {
    if (!user) return;
    const reel = reels.find(r => r.id === reelId);
    if (!reel) return;
    const hasLiked = reel.reel_likes.some(l => l.user_id === user.id);
    setReels(prev => prev.map(r => r.id === reelId
      ? { ...r, reel_likes: hasLiked ? r.reel_likes.filter(l => l.user_id !== user.id) : [...r.reel_likes, { user_id: user.id }] }
      : r
    ));
    const { error } = hasLiked
      ? await supabase.from("reel_likes").delete().eq("reel_id", reelId).eq("user_id", user.id)
      : await supabase.from("reel_likes").insert({ reel_id: reelId, user_id: user.id });
    if (error) {
      // Put it back as it was.
      setReels(prev => prev.map(r => r.id === reelId ? { ...r, reel_likes: reel.reel_likes } : r));
      toast({ title: "Couldn't save your like", variant: "destructive" });
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const { error } = await supabase.from("reel_comments").delete().eq("id", commentId);
    if (error) return;
    setReels(prev => prev.map(r => ({ ...r, reel_comments: r.reel_comments.filter(c => c.id !== commentId) })));
  };

  // Extra taps while this is saving do nothing (no double posts on a slow network).
  const onceHandleComment = useSingleFlight();
  const handleComment = onceHandleComment(async () => {
    if (!user || !commentText.trim() || !activeReelId) return;
    const { data, error } = await supabase.from("reel_comments").insert({
      reel_id: activeReelId, user_id: user.id, content: commentText.trim(),
      ...(replyTo ? { parent_id: replyTo.id } : {}),
    }).select(`*, profiles (full_name, avatar_url)`).single();
    if (error) {
      toast({
        title: "Couldn't post your comment",
        description: replyTo && /parent_id/.test(error.message) ? "Replies need the latest database update." : undefined,
        variant: "destructive",
      });
    } else if (data) {
      setReels(prev => prev.map(r => r.id === activeReelId ? { ...r, reel_comments: [...r.reel_comments, data] } : r));
      if (replyTo) setOpenThreadId(replyTo.id);
      setCommentText("");
      setReplyTo(null);
      playSound("comment");
    }
  });

  const startReply = (parent: Reel["reel_comments"][number], mention: string | null) => {
    setReplyTo({ id: parent.id, name: parent.profiles.full_name || "User" });
    setCommentText(mention ? `@${mention.replace(/\s+/g, "")} ` : "");
    requestAnimationFrame(() => reelCommentBox.current?.focus());
  };

  const handleShare = async (reelId: string) => {
    const url = publicUrl(`/reels/${reelId}`);
    if (navigator.share) {
      try {
        await navigator.share({ url });
        return;
      } catch {
        // Cancelled: copy instead.
      }
    }
    // No share sheet (most desktop browsers): copy the link.
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copied!" });
    } catch {
      toast({ title: "Couldn't copy the link", description: url });
    }
  };

  // Extra taps while this is saving do nothing (no double posts on a slow network).
  const onceHandleUpload = useSingleFlight();
  const handleUpload = onceHandleUpload(async () => {
    if (!user || !uploadVideoUrl) return;
    const userId = user.id;
    const caption = uploadCaption.trim() || null;
    const save = async (videoUrl: string, thumbnailUrl: string | null = null) => {
      const { error } = await supabase.from("reels").insert({ user_id: userId, video_url: videoUrl, caption, thumbnail_url: thumbnailUrl });
      if (error) throw error;
    };
    // Still preparing or uploading: it's posted from the background when ready ("Posting…" bar).
    if (isVideoJobRef(uploadVideoUrl)) {
      try {
        postWhenReady(uploadVideoUrl, "reel", save);
      } catch (e) {
        toast({ title: "Couldn't post the reel", description: friendlyError(e), variant: "destructive" });
        return;
      }
      setShowUpload(false); setUploadCaption(""); setUploadVideoUrl("");
      return;
    }
    try {
      await save(uploadVideoUrl);
      setShowUpload(false); setUploadCaption(""); setUploadVideoUrl(""); loadReels();
    } catch {
      toast({ title: "Error uploading reel", variant: "destructive" });
    }
  });

  // A reel finished posting in the background: show it.
  useEffect(() => {
    const onPosted = (e: Event) => {
      if ((e as CustomEvent<{ label?: string }>).detail?.label === "reel") loadReels();
    };
    window.addEventListener(POSTED_EVENT, onPosted);
    return () => window.removeEventListener(POSTED_EVENT, onPosted);
  }, [loadReels]);

  // As on Facebook: gone at once with "Reel deleted · Undo", no "Are you sure?" first.
  const handleDeleteReel = (reelId: string) => {
    let removed: { reel: (typeof reels)[number]; index: number } | null = null;
    void deleteWithUndo({
      table: "reels",
      id: reelId,
      title: "Reel deleted",
      onHide: () => setReels((prev) => {
        const index = prev.findIndex((r) => r.id === reelId);
        if (index === -1) return prev;
        removed = { reel: prev[index], index };
        return prev.filter((r) => r.id !== reelId);
      }),
      onRestore: () => setReels((prev) => {
        if (!removed || prev.some((r) => r.id === reelId)) return prev;
        const next = [...prev];
        next.splice(Math.min(removed.index, next.length), 0, removed.reel);
        return next;
      }),
    });
  };

  // Which reel is playing changes once a swipe has settled on it, not halfway through (as on
  // TikTok), so videos don't start and stop under your finger.
  const settleTimer = useRef<number>();
  const settle = () => {
    window.clearTimeout(settleTimer.current);
    if (!containerRef.current) return;
    const { scrollTop, clientHeight } = containerRef.current;
    const index = Math.round(scrollTop / clientHeight);
    if (shown[index] && shown[index].id !== activeReelId) setActiveReelId(shown[index].id);
  };
  const handleScroll = () => {
    window.clearTimeout(settleTimer.current);
    // Browsers without "scrollend": a moment after the last movement.
    settleTimer.current = window.setTimeout(settle, 120);
  };
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !("onscrollend" in el)) return;
    el.addEventListener("scrollend", settle);
    return () => el.removeEventListener("scrollend", settle);
  });
  const activeIndex = Math.max(0, shown.findIndex((r) => r.id === activeReelId));
  // Near the end: the next few come in quietly.
  useEffect(() => {
    if (shown.length && activeIndex >= shown.length - 3) void loadMore();
  }, [activeIndex, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const scroll = (dir: number) => {
    if (!containerRef.current) return;
    containerRef.current.scrollBy({ top: dir * containerRef.current.clientHeight, behavior: "smooth" });
  };

  const activeReel = reels.find(r => r.id === activeReelId);

  // Up/down arrow keys move between reels on desktop.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (showComments || showUpload) return;
    const t = e.target as HTMLElement;
    if (t.closest("input, textarea, [contenteditable=true]")) return;
    if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); scroll(1); }
    if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); scroll(-1); }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const pickTab = (next: "for-you" | "friends") => {
    if (next === tab) return;
    setTab(next);
    const list = next === "friends" ? reels.filter((r) => friendIds.has(r.user_id) || r.user_id === user?.id) : reels;
    setActiveReelId(list[0]?.id ?? null);
    containerRef.current?.scrollTo({ top: 0 });
  };

  // As in the redesign: two bold words, the open one underlined. Drawn twice (phone and desktop
  // bars), so each copy gets its own sliding underline.
  const tabSwitch = (where: string) => (
    <div role="tablist" aria-label="Which reels" className="flex gap-5">
      {(["for-you", "friends"] as const).map((t) => (
        <button
          key={t}
          role="tab"
          aria-selected={tab === t}
          onClick={() => pickTab(t)}
          className={cn("relative h-11 text-[18px] transition-colors [text-shadow:0_1px_3px_rgb(0_0_0/0.45)]", tab === t ? "font-bold text-white" : "font-semibold text-white/70 hover:text-white")}
        >
          {t === "for-you" ? "For you" : "Friends"}
          {tab === t && <motion.span layoutId={`reels-tab-${where}`} className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-white" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
        </button>
      ))}
    </div>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black flex flex-col">
      {/* Desktop top bar for Reels (no floating dock on this page) */}
      <div className="hidden md:flex items-center justify-between px-6 py-3 bg-black/80 backdrop-blur-md border-b border-white/10 z-30">
        <div className="flex items-center gap-3">
          <button aria-label="Back" onClick={() => navigate("/")} className="text-white/70 hover:text-white transition-colors">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-white font-display font-medium text-xl">Reels</h1>
        </div>
        {tabSwitch("desktop")}
        <div className="flex items-center gap-4">
          <button onClick={() => navigate("/")} className="text-white/70 hover:text-white transition-colors flex items-center gap-1.5 text-sm">
            <Home className="h-4 w-4" /> Home
          </button>
          <button onClick={() => navigate("/messages")} className="text-white/70 hover:text-white transition-colors flex items-center gap-1.5 text-sm">
            <MessageCircle className="h-4 w-4" /> Messages
          </button>
          <button onClick={() => setShowUpload(true)} className="text-white/70 hover:text-white transition-colors flex items-center gap-1.5 text-sm">
            <Plus className="h-5 w-5" /> Create
          </button>
        </div>
      </div>

      {/* Phones: For you / Friends on the left, create on the right. Reels is a tab, so no back arrow. */}
      <div className={cn("md:hidden absolute top-0 left-0 right-0 z-20 flex items-center justify-between pl-4 pr-2 pt-[calc(env(safe-area-inset-top)+0.4rem)] transition-opacity duration-200", showComments && "pointer-events-none opacity-0")}>
        {tabSwitch("phone")}
        <button onClick={() => setShowUpload(true)} className="flex h-11 w-11 items-center justify-center text-white [filter:drop-shadow(0_1px_3px_rgb(0_0_0/0.45))]" aria-label="Create reel">
          <Plus className="h-7 w-7" />
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center text-white min-h-[100dvh] md:min-h-0">
          <span className="mb-5 flex h-20 w-20 items-center justify-center rounded-[28px] bg-primary">
            <Film className="h-9 w-9" />
          </span>
          <p className="font-display text-xl font-medium">{tab === "friends" && reels.length > 0 ? "No reels from friends yet" : "No reels yet"}</p>
          <p className="mt-1.5 max-w-xs text-sm text-white/60">{tab === "friends" && reels.length > 0 ? "When your friends post reels, they'll show up here." : "Share a short video and be the first."}</p>
          <Button onClick={() => setShowUpload(true)} className="mt-6 rounded-full px-6">
            <Plus className="h-4 w-4 mr-1.5" /> Create a reel
          </Button>
        </div>
      ) : (
        <div className="flex-1 flex items-start md:items-center justify-center relative">
          <div
            ref={containerRef}
            onScroll={handleScroll}
            // Full height on phones: the reel runs under the glass tab bar, as on TikTok.
            className={cn("h-[100dvh] md:h-[calc(100dvh-57px)] w-full md:w-auto snap-y snap-mandatory scrollbar-hide overscroll-contain", showComments ? "overflow-hidden" : "overflow-y-scroll")}
          >
            {shown.map((reel, i) => (
              <ReelCard
                key={reel.id}
                reel={reel}
                isActive={reel.id === activeReelId}
                commentsOpen={showComments}
                sheetDrag={sheetDrag}
                isNext={i === activeIndex + 1 || i === activeIndex + 2}
                mounted={i >= activeIndex - 1 && i <= activeIndex + 2}
                isMuted={isMuted}
                currentUserId={user?.id || null}
                onToggleMute={() => setIsMuted(p => !p)}
                onLike={handleLike}
                onComment={(id) => { setActiveReelId(id); setShowComments(true); }}
                onShare={handleShare}
                onDelete={handleDeleteReel}
                onShowUpload={() => setShowUpload(true)}
                onVideoError={(id) => {
                  if (id === activeReelId) toast({ title: "Video couldn't play", description: "Re-upload from your device.", variant: "destructive" });
                }}
                onNavigateToProfile={(userId) => navigate(`/profile/${userId}`)}
                onFollow={handleFollow}
                isFollowing={friendIds.has(reel.user_id)}
                isPending={pendingIds.has(reel.user_id)}
                autoScroll={autoScroll}
                onToggleAutoScroll={toggleAutoScroll}
                onEnded={(id) => { if (autoScroll && id === activeReelId) scroll(1); }}
              />
            ))}
          </div>

          <div className="hidden md:flex flex-col gap-2 absolute right-8 top-1/2 -translate-y-1/2 z-20">
            <button onClick={() => scroll(-1)} aria-label="Previous reel" className="h-12 w-12 rounded-full bg-secondary hover:bg-secondary/80 flex items-center justify-center shadow-lg transition-colors">
              <ChevronUp className="h-6 w-6" />
            </button>
            <button onClick={() => scroll(1)} aria-label="Next reel" className="h-12 w-12 rounded-full bg-secondary hover:bg-secondary/80 flex items-center justify-center shadow-lg transition-colors">
              <ChevronDown className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}

      {/* Comments: a sheet you can pull up, with replies folded under each comment. */}
      <CommentsSheet
        open={showComments}
        onOpenChange={(open) => { setShowComments(open); setSheetDrag(null); if (!open) setReplyTo(null); }}
        clearOverlay
        onDragProgress={setSheetDrag}
        title={`${activeReel?.reel_comments.length || 0} ${activeReel?.reel_comments.length === 1 ? "comment" : "comments"}`}
        footer={
          <form onSubmit={(e) => { e.preventDefault(); handleComment(); }} className="flex flex-col gap-1.5">
            {replyTo && (
              <div className="ml-11 flex items-center gap-2 text-xs text-muted-foreground">
                <span>Replying to <strong>{replyTo.name}</strong></span>
                <button type="button" className="text-primary hover:underline" onClick={() => { setReplyTo(null); setCommentText(""); }}>Cancel</button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <Avatar className="mb-0.5 h-9 w-9">
                <AvatarImage src={myProfile?.avatar_url || undefined} alt="" />
                <AvatarFallback>{myProfile?.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
              </Avatar>
              <textarea
                ref={reelCommentBox}
                rows={1}
                aria-label={replyTo ? "Write a reply" : "Add a comment"}
                placeholder={replyTo ? `Reply to ${replyTo.name}...` : "Add a comment..."}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={sendOnEnter}
                className="min-h-10 flex-1 resize-none rounded-[20px] bg-secondary px-4 py-2.5 text-[15px] leading-5 outline-none placeholder:text-muted-foreground"
              />
              <Button type="submit" size="icon" className="h-10 w-10 shrink-0 rounded-full" disabled={!commentText.trim()} aria-label="Post comment">
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </form>
        }
      >
        {!activeReel || activeReel.reel_comments.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">No comments yet. Be the first!</p>
        ) : (
          <CommentThread
            comments={activeReel.reel_comments}
            currentUserId={user?.id}
            onReply={startReply}
            onDelete={handleDeleteComment}
            initialCount={20}
            openThreadId={openThreadId}
          />
        )}
      </CommentsSheet>


      {/* Upload Dialog */}
      <Dialog open={showUpload} onOpenChange={setShowUpload}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create reel</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground">Video</label>
              {uploadVideoUrl ? (
                <div className="mt-2">
                  {user && <VideoUpload bucket="post-videos" userId={user.id} currentVideo={uploadVideoUrl} onUploadComplete={setUploadVideoUrl} label="" maxSeconds={REEL_MAX_SECONDS} />}
                </div>
              ) : (
                <div className="mt-2 flex items-center justify-between rounded-lg border p-3">
                  <p className="text-sm text-muted-foreground">Upload from your device (up to {REEL_MAX_SECONDS} seconds)</p>
                  {user && <VideoUpload bucket="post-videos" userId={user.id} currentVideo={uploadVideoUrl} onUploadComplete={setUploadVideoUrl} label="" maxSeconds={REEL_MAX_SECONDS} />}
                </div>
              )}
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">Caption</label>
              <Textarea aria-label="Caption" maxLength={300} placeholder="Write something fun..." value={uploadCaption} onChange={(e) => setUploadCaption(e.target.value)} className="mt-1" rows={3} />
            </div>
            <DialogFooter>
              <Button onClick={handleUpload} className="w-full" disabled={!uploadVideoUrl}>Post Reel</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
