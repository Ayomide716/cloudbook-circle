import { useEffect, useLayoutEffect, useState, useCallback, useRef } from "react";
import { storyReplyImage } from "@/lib/story-reply";
import { features } from "@/lib/features";
import CloseFriendsDialog from "@/components/stories/CloseFriendsDialog";
import { useSingleFlight } from "@/hooks/use-single-flight";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogTitle, fullScreenOnPhones } from "@/components/ui/dialog";
import { Plus, X, Loader2, ChevronLeft, ChevronRight, Play, Trash2, Volume2, VolumeX, User, ImagePlus, Type, BarChart3, History } from "@/components/icons";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuTrigger } from "@/components/ui/action-menu";
import { useLongPress } from "@/hooks/use-long-press";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import VideoUpload from "./VideoUpload";
import StoryViewers from "@/components/stories/StoryViewers";
import SeekFlash from "@/components/SeekFlash";
import { SEEK_SECONDS, seekBy, seekSideAt } from "@/lib/video-seek";
import { POSTED_EVENT, isVideoJobRef, postWhenReady } from "@/lib/video-jobs";
import { BLANK_POSTER } from "@/lib/video-poster";
import LiveRoomStories from "./LiveRoomStories";
import { useMyProfile } from "@/hooks/use-my-profile";
import { formatDistanceToNow } from "date-fns";
import { cn, friendlyError } from "@/lib/utils";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { dbChannel } from "@/lib/realtime";
import StoryReplyBar from "@/components/stories/StoryReplyBar";
import DarkStatusBar from "@/components/DarkStatusBar";
import { MY_STORY_EVENT, setMyStory } from "@/lib/my-story";
import StoryEditor from "@/components/stories/StoryEditor";
import AudiencePill from "@/components/stories/AudiencePill";
import { readStoryAudience, writeStoryAudience, type StoryAudience } from "@/lib/story-audience";
import TextStoryComposer from "@/components/stories/TextStoryComposer";
import { TEXT_STORY_COLORS } from "@/lib/text-story";
import { uploadPhoto } from "@/lib/upload-photo";
import { readOverlay, STORY_BACKGROUNDS, type StoryOverlay } from "@/lib/story-overlay";
import type { Json } from "@/integrations/supabase/types";
import StoryOverlayLayer from "@/components/stories/StoryOverlayLayer";
import { useNavigate } from "react-router-dom";

/** Where a person's story ring is on screen (if it's showing), for the viewer's iris. */
function storyRingRect(userId: string): DOMRect | null {
  const el = document.querySelector(`[data-story-ring="${CSS.escape(userId)}"]`);
  const r = el?.getBoundingClientRect();
  return r && r.width && r.bottom > 0 && r.top < innerHeight ? r : null;
}
const irisAt = (r: DOMRect) => `circle(${r.width / 2}px at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)`;
const irisFull = (r: DOMRect) => `circle(${Math.hypot(innerWidth, innerHeight) * 1.05}px at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)`;

/** The emoji for each face, in the message the story's owner gets. */
const REACTION_CHARS: Record<string, string> = {
  love: "❤️", haha: "😂", wow: "😮", sad: "😢", like: "👍", fire: "🔥", party: "🥳", angry: "😡",
};

interface Story {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  caption: string | null;
  created_at: string;
  /** "close_friends": only your close friends see it (green ring). */
  audience?: string;
  /** Polls, mentions and a shared post to tap (lib/story-overlay). */
  overlay?: unknown;
  profiles: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
  };
}

interface UserStoryGroup {
  userId: string;
  profile: { id: string; full_name: string | null; avatar_url: string | null };
  stories: Story[];
  hasUnviewed: boolean;
  /** Some story you haven't watched was shared to close friends only. */
  closeFriends?: boolean;
  /** How many times these stories were viewed (only counted where you may see the views). */
  views: number;
}

interface StoriesBarProps {
  currentUserId: string;
}

const STORY_DURATION = 5000; // 5 seconds per photo story
/** Video stories, as on Facebook and WhatsApp status. */
const STORY_MAX_SECONDS = 60;

const StoriesBar = ({ currentUserId }: StoriesBarProps) => {
  const navigate = useNavigate();
  const myProfile = useMyProfile();
  const [storyGroups, setStoryGroups] = useState<UserStoryGroup[]>([]);
  const myGroup = storyGroups.find((g) => g.userId === currentUserId);
  // Your photo by "What's on your mind?" glows while your story is up, and opens it from there.
  useEffect(() => {
    setMyStory({ has: !!myGroup, closeFriends: !!myGroup?.closeFriends });
  }, [myGroup]);
  useEffect(() => () => setMyStory({ has: false, closeFriends: false }), []);
  const [isCreating, setIsCreating] = useState(false);
  const [storyImage, setStoryImage] = useState("");
  // A video story (its address, or a "videojob:…" reference while it's prepared in the background).
  const [storyVideo, setStoryVideo] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const [storyCaption, setStoryCaption] = useState("");
  // Who sees the story: everyone, or just your close friends (and the list to pick them).
  // Asked once: the last pick is remembered on this phone and shown as a small pill.
  const [storyAudience, setStoryAudienceState] = useState<StoryAudience>(() => readStoryAudience(currentUserId));
  const setStoryAudience = (next: StoryAudience) => { setStoryAudienceState(next); writeStoryAudience(currentUserId, next); };
  const [editingCloseFriends, setEditingCloseFriends] = useState(false);
  // "Add to story" on your profile opens this dialog (via /?story=1).
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("story") !== "1") return;
    setIsCreating(true);
    const next = new URLSearchParams(searchParams);
    next.delete("story");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Viewer state
  const [viewerOpen, setViewerOpen] = useState(false);
  // The viewer opens out of the story's ring like an iris, and closes back into it.
  const viewerRef = useRef<HTMLDivElement>(null);
  const viewerUserRef = useRef<string | null>(null);
  const closingRef = useRef(false);
  // Set once a touch on the viewer has moved, so lifting it isn't read as a tap.
  const movedRef = useRef(false);
  const dragRef = useRef<{ x: number; y: number; dy: number } | null>(null);
  const closeViewer = useCallback(() => {
    const el = viewerRef.current;
    const ring = viewerUserRef.current ? storyRingRect(viewerUserRef.current) : null;
    if (!el || !ring || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setViewerOpen(false);
      return;
    }
    if (closingRef.current) return;
    closingRef.current = true;
    const anim = el.animate(
      [
        { clipPath: irisFull(ring), transform: el.style.transform || "none", borderRadius: el.style.borderRadius || "0px" },
        { clipPath: irisAt(ring), transform: "none", borderRadius: "0px" },
      ],
      { duration: 320, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    anim.onfinish = () => { closingRef.current = false; setViewerOpen(false); };
  }, []);
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);
  const [activeStoryIndex, setActiveStoryIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  // Typing a reply or picking a face: paused, without the big play sign.
  const [replying, setReplying] = useState(false);
  // Sound on video stories; stays as you leave it for the next ones.
  const [storyMuted, setStoryMuted] = useState(false);
  const [progress, setProgress] = useState(0);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { toast } = useToast();

  const loadStories = useEffectEvent(async () => {
    try {
      const { data: friendships } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .or(`user_id.eq.${currentUserId},friend_id.eq.${currentUserId}`)
        .eq("status", "accepted");

      const friendIds = friendships?.map(f =>
        f.user_id === currentUserId ? f.friend_id : f.user_id
      ) || [];

      const allowedUserIds = [currentUserId, ...friendIds];

      const { data, error } = await supabase
        .from("stories")
        .select(`*, profiles:user_id (id, full_name, avatar_url)`)
        .in("user_id", allowedUserIds)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: true });

      if (error || !data) return;

      // Fetch viewed story IDs
      const storyIds = data.map((s) => s.id);
      const { data: views } = await supabase
        .from("story_views")
        .select("story_id")
        .eq("viewer_id", currentUserId)
        .in("story_id", storyIds);

      const viewedIds = new Set((views || []).map((v) => v.story_id));
      // View counts, shown on the cards as "3.4K views".
      const { data: allViews } = await supabase.from("story_views").select("story_id").in("story_id", storyIds);
      const viewsPerStory = new Map<string, number>();
      for (const v of allViews ?? []) viewsPerStory.set(v.story_id, (viewsPerStory.get(v.story_id) ?? 0) + 1);

      // Group by user
      const groupMap = new Map<string, UserStoryGroup>();
      data.forEach((story) => {
        const uid = story.user_id;
        if (!groupMap.has(uid)) {
          groupMap.set(uid, {
            userId: uid,
            profile: story.profiles,
            stories: [],
            hasUnviewed: false,
            views: 0,
          });
        }
        const group = groupMap.get(uid)!;
        group.stories.push(story);
        group.views += viewsPerStory.get(story.id) ?? 0;
        if (!viewedIds.has(story.id)) {
          group.hasUnviewed = true;
          if (story.audience === "close_friends") group.closeFriends = true;
        }
      });

      // Current user first, then unviewed, then viewed
      const groups = Array.from(groupMap.values());
      groups.sort((a, b) => {
        if (a.userId === currentUserId) return -1;
        if (b.userId === currentUserId) return 1;
        if (a.hasUnviewed && !b.hasUnviewed) return -1;
        if (!a.hasUnviewed && b.hasUnviewed) return 1;
        return 0;
      });

      setStoryGroups(groups);
    } catch (e) {
      console.log("Error loading stories:", e);
    }
  });

  const setupRealtimeSubscription = useEffectEvent(() => {
    const channel = dbChannel("stories-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "stories" }, () => loadStories())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  });

  useEffect(() => {
    loadStories();
    const cleanup = setupRealtimeSubscription();
    return cleanup;
  }, [currentUserId, loadStories, setupRealtimeSubscription]);

  // A video story finished uploading in the background: show it.
  useEffect(() => {
    const onPosted = (e: Event) => {
      if ((e as CustomEvent<{ label?: string }>).detail?.label === "story") loadStories();
    };
    window.addEventListener(POSTED_EVENT, onPosted);
    return () => window.removeEventListener(POSTED_EVENT, onPosted);
  }, [loadStories]);

  // The story editor (photo or text story): the create sheet steps aside while it's open.
  const [editorPhoto, setEditorPhoto] = useState<File | null | undefined>(undefined);
  const [storyOverlay, setStoryOverlay] = useState<StoryOverlay | null>(null);
  const [uploadingStory, setUploadingStory] = useState(false);
  const openEditor = (file: File | null) => { setIsCreating(false); setEditorPhoto(file); };
  // Text stories are made and shared in one full-screen step, as on WhatsApp.
  const [writingText, setWritingText] = useState(false);
  const postTextStory = async (file: File, audience: StoryAudience) => {
    try {
      const url = await uploadPhoto("post-images", currentUserId, file);
      const { error } = await supabase.from("stories").insert({
        user_id: currentUserId, media_url: url, media_type: "image", caption: null,
        ...(features.closeFriends ? { audience } : {}),
      });
      if (error) throw error;
    } catch (e) {
      toast({ title: "Couldn't share your story", description: friendlyError(e), variant: "destructive" });
      return;
    }
    setWritingText(false);
    toast({ title: "Story shared", variant: "success" });
    loadStories();
  };
  const editorDone = async ({ file, overlay }: { file: File; overlay: StoryOverlay | null }) => {
    setEditorPhoto(undefined);
    setIsCreating(true);
    setUploadingStory(true);
    try {
      setStoryImage(await uploadPhoto("post-images", currentUserId, file));
      setStoryOverlay(overlay);
    } catch (e) {
      toast({ title: "Couldn't upload your story", description: friendlyError(e), variant: "destructive" });
    } finally {
      setUploadingStory(false);
    }
  };

  // Extra taps while this is saving do nothing (no double posts on a slow network).
  const onceHandleCreateStory = useSingleFlight();
  const handleCreateStory = onceHandleCreateStory(async () => {
    if (!storyImage && !storyVideo) {
      toast({ title: "Add a photo or a video", variant: "destructive" });
      return;
    }
    const caption = storyCaption || null;
    const audience = storyAudience;
    const overlay = storyOverlay;
    const save = async (mediaUrl: string, type: "image" | "video") => {
      const { error } = await supabase.from("stories").insert({
        user_id: currentUserId, media_url: mediaUrl, media_type: type, caption,
        ...(features.closeFriends ? { audience } : {}),
        ...(features.storyStickers && overlay && type === "image" ? { overlay: overlay as unknown as Json } : {}),
      });
      if (error) throw error;
    };
    const done = () => { setIsCreating(false); setStoryImage(""); setStoryVideo(""); setStoryCaption(""); setStoryOverlay(null); };
    // A video still being prepared or uploaded: posted from the background when it's ready.
    if (isVideoJobRef(storyVideo)) {
      postWhenReady(storyVideo, "story", (url) => save(url, "video"));
      done();
      return;
    }
    try {
      await save(storyVideo || storyImage, storyVideo ? "video" : "image");
    } catch (e) {
      toast({ title: "Error creating story", description: friendlyError(e), variant: "destructive" });
      return;
    }
    done();
    loadStories();
  });

  // ---- Viewer Logic ----
  const activeGroup = storyGroups[activeGroupIndex];
  const activeStory = activeGroup?.stories[activeStoryIndex];
  const isOwnStory = activeGroup?.userId === currentUserId;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteStory = async () => {
    if (!activeStory) return;
    setIsDeleting(true);
    const { error } = await supabase.from("stories").delete().eq("id", activeStory.id).eq("user_id", currentUserId);
    setIsDeleting(false);
    setConfirmDelete(false);
    if (error) {
      toast({ title: "Couldn't delete story", description: friendlyError(error), variant: "destructive" });
      setIsPaused(false);
      return;
    }
    const remaining = activeGroup.stories.filter((st) => st.id !== activeStory.id);
    setStoryGroups((groups) =>
      remaining.length
        ? groups.map((g, i) => (i === activeGroupIndex ? { ...g, stories: remaining } : g))
        : groups.filter((_, i) => i !== activeGroupIndex)
    );
    if (remaining.length === 0) {
      closeViewer();
    } else {
      setActiveStoryIndex((idx) => Math.min(idx, remaining.length - 1));
      setIsPaused(false);
    }
  };

  const goNext = useCallback(() => {
    if (!activeGroup) return;
    if (activeStoryIndex < activeGroup.stories.length - 1) {
      setActiveStoryIndex(prev => prev + 1);
    } else if (activeGroupIndex < storyGroups.length - 1) {
      setActiveGroupIndex(prev => prev + 1);
      setActiveStoryIndex(0);
    } else {
      closeViewer();
    }
  }, [activeGroup, activeStoryIndex, activeGroupIndex, storyGroups.length, closeViewer]);

  // Read the latest pause state inside the timer without restarting it (pausing must not reset progress).
  const isPausedRef = useRef(isPaused);
  const isVideoRef = useRef(false);
  isVideoRef.current = activeStory?.media_type === "video";
  // Holding a video story pauses the video too.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isPaused) v.pause();
    else void v.play().catch(() => {});
  }, [isPaused, activeStory?.id]);
  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);
  // Moving on from a video story (or closing): stop it and let go of the file. Android's web view
  // otherwise keeps the old video's sound, and sometimes its picture, going under the next one.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    return () => {
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, [activeStory?.id, viewerOpen]);
  // Only the story plays: feed videos and reels behind the viewer pause while it's open.
  useEffect(() => {
    if (!viewerOpen) return;
    document.querySelectorAll("video").forEach((el) => { if (el !== videoRef.current) el.pause(); });
  }, [viewerOpen, activeStory?.id]);
  const advanceStory = useEffectEvent(() => goNext());

  // Taps on the story, as on Instagram and Facebook: hold anywhere to pause (let go to play on),
  // tap the left side for back, the right side for next, and the middle to pause or play.
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const onStoryPointerDown = () => {
    held.current = false;
    window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => { held.current = true; setIsPaused(true); }, 220);
  };
  // On a video story, a double tap on the left or right goes back or forward 10 seconds, so a
  // single tap waits a moment to be sure it isn't the first of two.
  const tapTimer = useRef<number>();
  const lastTapAt = useRef(0);
  const [seekFlash, setSeekFlash] = useState<{ side: -1 | 1; n: number } | null>(null);
  useEffect(() => () => window.clearTimeout(tapTimer.current), []);
  const onStoryPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    window.clearTimeout(holdTimer.current);
    if (movedRef.current) { if (held.current) { held.current = false; setIsPaused(false); } return; }
    if (held.current) { held.current = false; setIsPaused(false); return; }
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    const singleTap = () => {
      if (x < 0.3) goPrev();
      else if (x > 0.7) goNext();
      else setIsPaused((p) => !p);
    };
    if (!isVideoRef.current) { singleTap(); return; }
    const now = Date.now();
    const side = seekSideAt(e.clientX, box);
    if (now - lastTapAt.current < 280 && side !== 0) {
      window.clearTimeout(tapTimer.current);
      lastTapAt.current = 0;
      seekBy(videoRef.current, side * SEEK_SECONDS);
      setSeekFlash((f) => ({ side, n: (f?.n ?? 0) + 1 }));
      return;
    }
    lastTapAt.current = now;
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(singleTap, side === 0 ? 0 : 280);
  };
  const onStoryPointerCancel = () => {
    window.clearTimeout(holdTimer.current);
    if (held.current) { held.current = false; setIsPaused(false); }
  };

  const startTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    setProgress(0);
    const interval = 50;
    let elapsed = 0;
    timerRef.current = setInterval(() => {
      // A video story moves on when the video ends (its progress comes from the video itself).
      if (isPausedRef.current || isVideoRef.current) return;
      elapsed += interval;
      setProgress(Math.min((elapsed / STORY_DURATION) * 100, 100));
      if (elapsed >= STORY_DURATION) {
        advanceStory();
      }
    }, interval);
  }, [advanceStory]);

  const goPrev = useCallback(() => {
    if (activeStoryIndex > 0) {
      setActiveStoryIndex(prev => prev - 1);
    } else if (activeGroupIndex > 0) {
      setActiveGroupIndex(prev => prev - 1);
      const prevGroup = storyGroups[activeGroupIndex - 1];
      setActiveStoryIndex(prevGroup.stories.length - 1);
    }
  }, [activeStoryIndex, activeGroupIndex, storyGroups]);

  useEffect(() => {
    if (!viewerOpen) { if (timerRef.current) clearInterval(timerRef.current); return; }
    startTimer();
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [viewerOpen, activeGroupIndex, activeStoryIndex, startTimer]);

  // Mark as viewed when story changes
  const activeStoryId = activeStory?.id;
  const watched = useRef(new Set<string>());
  useEffect(() => {
    if (!viewerOpen || !activeStoryId) return;
    watched.current.add(activeStoryId);
    supabase.from("story_views").insert({ story_id: activeStoryId, viewer_id: currentUserId }).then(() => {});
  }, [viewerOpen, activeStoryId, currentUserId]);
  // Closing the viewer: people whose stories you've now watched get the faded "seen" ring.
  useEffect(() => {
    if (viewerOpen) return;
    setStoryGroups((groups) => {
      let changed = false;
      const next = groups.map((g) => {
        if (!g.hasUnviewed || !g.stories.every((st) => watched.current.has(st.id))) return g;
        changed = true;
        return { ...g, hasUnviewed: false };
      });
      return changed ? next : groups;
    });
  }, [viewerOpen]);

  // Grow out of the ring you tapped.
  useLayoutEffect(() => {
    const el = viewerRef.current;
    if (!viewerOpen || !el || !viewerUserRef.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ring = storyRingRect(viewerUserRef.current);
    if (!ring) return;
    el.animate([{ clipPath: irisAt(ring) }, { clipPath: irisFull(ring) }], { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [viewerOpen]);
  // Closing goes back into the ring of the person you're watching now.
  useEffect(() => { viewerUserRef.current = activeGroup?.userId ?? null; }, [activeGroup?.userId]);

  const openViewer = (groupIndex: number) => {
    viewerUserRef.current = storyGroups[groupIndex]?.userId ?? null;
    setActiveGroupIndex(groupIndex);
    setActiveStoryIndex(0);
    setIsPaused(false);
    setViewerOpen(true);
  };

  useEffect(() => {
    const onRequest = (e: Event) => {
      const action = (e as CustomEvent<"view" | "create">).detail;
      const mine = storyGroups.findIndex((g) => g.userId === currentUserId);
      if (action === "view" && mine >= 0) openViewer(mine);
      else setIsCreating(true);
    };
    window.addEventListener(MY_STORY_EVENT, onRequest);
    return () => window.removeEventListener(MY_STORY_EVENT, onRequest);
  });

  const handleSendReply = async (text: string) => {
    if (!activeStory) return;
    const { error } = await supabase.from("messages").insert({
      sender_id: currentUserId,
      receiver_id: activeStory.user_id,
      content: `💬 Replied to your story: "${text}"`,
      image_url: storyReplyImage(activeStory.media_url, activeStory.media_type),
    });
    toast(error ? { title: "Couldn't send your reply", variant: "destructive" } : { title: "Reply sent" });
  };

  // The face shows as sent straight away (StoryReplyBar); this saves it in the background.
  const handleReaction = async (type: string) => {
    if (!activeStory) return;
    const story = activeStory;
    await supabase.from("story_reactions").delete().eq("story_id", story.id).eq("user_id", currentUserId);
    const [{ error }] = await Promise.all([
      supabase.from("story_reactions").insert({ story_id: story.id, user_id: currentUserId, reaction_type: type }),
      supabase.from("messages").insert({
        sender_id: currentUserId,
        receiver_id: story.user_id,
        content: `${REACTION_CHARS[type] ?? "❤️"} Reacted to your story`,
        image_url: storyReplyImage(story.media_url, story.media_type),
      }),
    ]);
    if (error) toast({ title: "Couldn't send that", variant: "destructive" });
  };

  return (
    <>
      {/* Stories as round bubbles, as on Instagram: yours first (tap + to add one), a coloured
          ring on anything you haven't watched, and the name underneath. */}
      {/* Always there, as in the redesign: "Your story" first (tap to add one), then friends'. */}
      <div className="feed-stories sm:mb-4">
        <div className="story-track flex gap-3.5 overflow-x-auto px-4 py-2 scrollbar-hide sm:px-1">
          {!myGroup && (
            <StoryBubble label="Your story" onClick={() => setIsCreating(true)} ariaLabel="Create a story" ring="none" add>
              <Avatar className="h-full w-full">
                <AvatarImage src={myProfile?.avatar_url || undefined} className="object-cover" />
                <AvatarFallback className="bg-secondary font-display text-xl font-medium text-foreground">{myProfile?.full_name?.[0]?.toUpperCase() || <User className="h-7 w-7 text-muted-foreground" />}</AvatarFallback>
              </Avatar>
            </StoryBubble>
          )}

          {/* Live voice rooms in your groups */}
          <LiveRoomStories currentUserId={currentUserId} />

          {storyGroups.map((group, index) => {
            const mine = group.userId === currentUserId;
            return (
              <StoryBubble
                key={group.userId}
                label={mine ? "Your story" : group.profile.full_name?.split(" ")[0] || "User"}
                ariaLabel={mine ? "Your story" : `${group.profile.full_name || "User"}'s story`}
                onClick={() => openViewer(index)}
                ringId={group.userId}
                ring={group.hasUnviewed ? (group.closeFriends ? "close" : "new") : "seen"}
                onAdd={mine ? () => setIsCreating(true) : undefined}
                onArchive={mine ? () => navigate("/story-archive") : undefined}
              >
                <Avatar className="h-full w-full">
                  <AvatarImage src={group.profile.avatar_url || undefined} className="object-cover" />
                  <AvatarFallback className="bg-secondary text-lg font-bold">{group.profile.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                </Avatar>
              </StoryBubble>
            );
          })}
        </div>
      </div>

      {/* Create Story Dialog */}
      <Dialog open={isCreating} onOpenChange={setIsCreating}>
        <DialogContent hideHandle className={`sm:max-w-md ${fullScreenOnPhones}`}>
          <div className="space-y-4">
            <DialogTitle>New story</DialogTitle>
            {/* A photo or a text story goes through the editor (text, drawing, stickers). */}
            {!storyVideo && (storyImage ? (
              <div className="relative mx-auto w-40 overflow-hidden rounded-2xl bg-black">
                <img src={storyImage} alt="Your story" className="aspect-[9/16] w-full object-cover" />
                <button type="button" onClick={() => { setStoryImage(""); setStoryOverlay(null); }} className="tap-target absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white" aria-label="Remove">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : uploadingStory ? (
              <div className="flex h-28 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="press flex h-36 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-3xl bg-secondary text-sm font-semibold hover:bg-secondary/80">
                  <ImagePlus className="h-7 w-7" />
                  Photo
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) openEditor(f); }} />
                </label>
                <button type="button" onClick={() => { setIsCreating(false); setWritingText(true); }} className="press flex h-36 flex-col items-center justify-center gap-2.5 rounded-3xl text-sm font-semibold text-white" style={{ background: TEXT_STORY_COLORS[0] }}>
                  <Type className="h-7 w-7" />
                  Text
                </button>
              </div>
            ))}
            {!storyImage && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border p-3">
                {!storyVideo && <p className="text-sm text-muted-foreground">Or a video (up to {STORY_MAX_SECONDS} seconds)</p>}
                <div className={storyVideo ? "w-full" : undefined}>
                  <VideoUpload bucket="post-videos" userId={currentUserId} currentVideo={storyVideo} onUploadComplete={setStoryVideo} label="" maxSeconds={STORY_MAX_SECONDS} />
                </div>
              </div>
            )}
            <Input className="h-11 rounded-xl" placeholder="Add a caption" value={storyCaption} onChange={(e) => setStoryCaption(e.target.value)} />
            {features.closeFriends && (
              <div className="flex items-center justify-between gap-3">
                <AudiencePill audience={storyAudience} onChange={setStoryAudience} />
                <button type="button" onClick={() => setEditingCloseFriends(true)} className="text-[13.5px] font-medium text-muted-foreground hover:text-foreground">Edit close friends</button>
              </div>
            )}
            <DialogFooter>
              <Button variant="ghost" className="rounded-full" onClick={() => setIsCreating(false)}>Cancel</Button>
              <Button className="rounded-full px-6" onClick={handleCreateStory} disabled={!storyImage && !storyVideo}>Share story</Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {editorPhoto !== undefined && (
        <StoryEditor
          photo={editorPhoto}
          currentUserId={currentUserId}
          onCancel={() => { setEditorPhoto(undefined); setIsCreating(true); }}
          onDone={(r) => void editorDone(r)}
        />
      )}

      {writingText && (
        <TextStoryComposer
          closeFriends={features.closeFriends}
          audience={storyAudience}
          onAudienceChange={setStoryAudience}
          onCancel={() => { setWritingText(false); setIsCreating(true); }}
          onSend={postTextStory}
        />
      )}

      {features.closeFriends && (
        <CloseFriendsDialog open={editingCloseFriends} onOpenChange={setEditingCloseFriends} currentUserId={currentUserId} />
      )}

      {/* Full-Screen Story Viewer */}
      {/* Rendered at <body> level so no transformed/filtered ancestor (pull-to-refresh, page
          animations) can offset the full-screen viewer. */}
      {viewerOpen && activeGroup && activeStory && createPortal(
        <div
          ref={viewerRef}
          className={cn("fixed inset-x-0 top-0 bottom-[var(--keyboard-inset,0px)] z-[100] bg-black flex items-center justify-center overflow-hidden motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 duration-300", isPaused && held.current && "reel-held")}
          // Pull down to close: the story follows your finger, shrinking a little, and goes back
          // into its ring once you've pulled far enough.
          onTouchStart={(e) => {
            movedRef.current = false;
            const t = e.touches[0];
            dragRef.current = e.touches.length === 1 && !(e.target as Element).closest("input, textarea, button, a") ? { x: t.clientX, y: t.clientY, dy: 0 } : null;
          }}
          onTouchMove={(e) => {
            const d = dragRef.current;
            const el = viewerRef.current;
            if (!d || !el) return;
            const t = e.touches[0];
            const dx = t.clientX - d.x, dy = t.clientY - d.y;
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) movedRef.current = true;
            if (dy <= 0 || Math.abs(dy) < Math.abs(dx)) return;
            d.dy = dy;
            el.style.transition = "none";
            el.style.transform = `translateY(${dy}px) scale(${1 - Math.min(dy / 1600, 0.15)})`;
            el.style.borderRadius = `${Math.min(dy / 4, 28)}px`;
          }}
          onTouchEnd={() => {
            const d = dragRef.current;
            const el = viewerRef.current;
            dragRef.current = null;
            if (!d || !el || !d.dy) return;
            if (d.dy > 110) { closeViewer(); return; }
            el.style.transition = "transform 320ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 320ms ease-out";
            el.style.transform = "";
            el.style.borderRadius = "";
          }}
        >
          <DarkStatusBar />
          {/* A soft shade at the top so the name and bars read on any photo. */}
          <div className="reel-chrome pointer-events-none absolute inset-x-0 top-0 z-[11] h-36 bg-gradient-to-b from-black/55 to-transparent transition-opacity" aria-hidden="true" />
          {/* Progress bars */}
          {/* Below the phone's status bar (the Android app and installed apps draw under it). */}
          <div className="reel-chrome transition-opacity absolute top-0 left-0 right-0 z-20 flex gap-1 px-2 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] sm:pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] sm:px-4">
            {activeGroup.stories.map((_, i) => (
              <div key={i} className="flex-1 h-[2.5px] bg-white/30 rounded-full overflow-hidden">
                <div
                  className="h-full bg-white rounded-full transition-all duration-100 ease-linear"
                  style={{
                    width: i < activeStoryIndex ? "100%" : i === activeStoryIndex ? `${progress}%` : "0%",
                  }}
                />
              </div>
            ))}
          </div>

          {/* Header */}
          <div className="reel-chrome transition-opacity absolute top-[calc(env(safe-area-inset-top,0px)+1.25rem)] sm:top-[calc(env(safe-area-inset-top,0px)+1.75rem)] left-0 right-0 z-20 flex items-center justify-between px-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <Avatar className="h-9 w-9 ring-1 ring-white/40">
                <AvatarImage src={activeGroup.profile.avatar_url || undefined} className="object-cover" />
                <AvatarFallback className="bg-white/15 text-sm font-medium text-white">{activeGroup.profile.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
              </Avatar>
              <div>
                <p className="text-white text-[15px] font-semibold leading-tight [text-shadow:0_1px_2px_rgb(0_0_0/0.3)]">{activeGroup.userId === currentUserId ? "Your Story" : activeGroup.profile.full_name || "User"}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-white/70 text-xs">
                  {formatDistanceToNow(new Date(activeStory.created_at), { addSuffix: true })}
                  {activeStory.audience === "close_friends" && (
                    <span className="rounded-full bg-green-500 px-1.5 py-px text-[10px] font-semibold text-white">Close friends</span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {isOwnStory && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="tap-target text-white hover:bg-white/20 h-10 w-10 rounded-full [&_svg]:size-5"
                  onClick={() => { setIsPaused(true); setConfirmDelete(true); }}
                  aria-label="Delete story"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              {activeStory.media_type === "video" && (
                <Button variant="ghost" size="icon" className="tap-target text-white hover:bg-white/20 h-10 w-10 rounded-full [&_svg]:size-5" onClick={() => setStoryMuted((m) => !m)} aria-label={storyMuted ? "Turn sound on" : "Mute"}>
                  {storyMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </Button>
              )}
              <Button variant="ghost" size="icon" className="tap-target text-white hover:bg-white/20 h-10 w-10 rounded-full [&_svg]:size-5" onClick={() => closeViewer()} aria-label="Close">
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>

          {/* The story: a photo, or a video that plays through once */}
          {activeStory.media_type === "video" ? (
            <video
              key={activeStory.id}
              ref={videoRef}
              src={activeStory.media_url}
              poster={BLANK_POSTER}
              muted={storyMuted}
              autoPlay
              playsInline
              preload="auto"
              className="max-w-full max-h-full object-contain select-none"
              onPlay={(e) => { if (isPausedRef.current) e.currentTarget.pause(); }}
              onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(Math.min((v.currentTime / v.duration) * 100, 100)); }}
              onEnded={() => goNext()}
              onError={() => goNext()}
            />
          ) : (
            // The photo, with what can be tapped on it (poll, mentions, a shared post) placed on top.
            // Above the tap areas, but only its stickers catch taps.
            <div className="pointer-events-none relative z-[15]">
              <img
                src={activeStory.media_url}
                alt="Story"
                className="block max-h-[100dvh] max-w-[100vw] select-none object-contain"
              />
              <StoryOverlayLayer
                storyId={activeStory.id}
                overlay={readOverlay(activeStory.overlay)}
                isOwn={isOwnStory}
                onPause={(p) => setIsPaused(p)}
                onOpen={(path) => { closeViewer(); navigate(path); }}
              />
            </div>
          )}

          {/* Caption */}
          {/* Caption: centred just above the reply bar, as on WhatsApp. */}
          {activeStory.caption && (
            <div className="reel-chrome transition-opacity absolute bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] left-0 right-0 z-20 text-center px-6">
              <p className="select-text text-white text-[15px] leading-snug bg-black/40 backdrop-blur-md inline-block px-4 py-2 rounded-2xl">{activeStory.caption}</p>
            </div>
          )}

          {/* Tap areas */}
          <div
            className="absolute inset-0 z-10 select-none [-webkit-touch-callout:none]"
            onPointerDown={onStoryPointerDown}
            onPointerUp={onStoryPointerUp}
            onPointerCancel={onStoryPointerCancel}
            onPointerLeave={onStoryPointerCancel}
            onContextMenu={(e) => e.preventDefault()}
            aria-hidden="true"
          />
          {seekFlash && <SeekFlash key={seekFlash.n} side={seekFlash.side} />}
          {/* Paused with a tap: a play sign in the middle (tap again to carry on). */}
          {isPaused && !held.current && !confirmDelete && !replying && (
            <span className="pointer-events-none absolute left-1/2 top-1/2 z-10 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-md motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in-0 duration-200">
              <Play className="ml-1 h-8 w-8 fill-white" />
            </span>
          )}
          <button className="sr-only" onClick={goPrev}>Previous story</button>
          <button className="sr-only" onClick={goNext}>Next story</button>

          {/* Nav arrows (desktop) */}
          {activeGroupIndex > 0 && (
            <button aria-label="Previous story" className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm items-center justify-center text-white hover:bg-white/30" onClick={goPrev}>
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {(activeStoryIndex < activeGroup.stories.length - 1 || activeGroupIndex < storyGroups.length - 1) && (
            <button aria-label="Next story" className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm items-center justify-center text-white hover:bg-white/30" onClick={goNext}>
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {/* Your own story: who has seen it */}
          {activeGroup.userId === currentUserId && (
            <div className="reel-chrome transition-opacity"><StoryViewers storyId={activeStory.id} ownerId={currentUserId} onOpenChange={(o) => setIsPaused(o)} /></div>
          )}

          {/* Reply and faces (not your own story), as on WhatsApp */}
          {activeGroup.userId !== currentUserId && (
            <div className="reel-chrome transition-opacity"><StoryReplyBar key={`reply-${activeStory.id}`} onReply={handleSendReply} onReact={handleReaction} onPause={(p) => { setIsPaused(p); setReplying(p); }} /></div>
          )}
        </div>,
        document.body
      )}

      <AlertDialog
        open={confirmDelete}
        onOpenChange={(open) => { setConfirmDelete(open); if (!open) setIsPaused(false); }}
      >
        {/* Above the full-screen story viewer (z-[100]). */}
        <AlertDialogContent className="z-[110]">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this story?</AlertDialogTitle>
            <AlertDialogDescription>It will be removed for everyone. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDeleteStory(); }}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default StoriesBar;

interface StoryBubbleProps {
  label: string;
  ariaLabel: string;
  onClick: () => void;
  /** "new": a tangerine ring (not watched yet); "close": green, shared to close friends; "seen": a faint ring; "none": no ring. */
  ring: "new" | "close" | "seen" | "none";
  /** Show the + badge that adds a story (on "Your story" with no story yet). */
  add?: boolean;
  /** A + badge that adds another story (on your own bubble when you have one). */
  onAdd?: () => void;
  /** Your own bubble: hold it for a small menu (view, add, archive). */
  onArchive?: () => void;
  /** Whose ring this is, so the story viewer can open out of it and close back into it. */
  ringId?: string;
  children: React.ReactNode;
}

/**
 * One round story bubble with the name under it. On your own bubble the two jobs have two
 * separate places, as on Instagram: the photo watches your story, and the + in its corner adds
 * one. The +'s touch area reaches out past the bubble's corner, not in over the photo, so a
 * thumb on the photo never adds a story by mistake. Holding your bubble opens a small menu.
 */
const StoryBubble = ({ label, ariaLabel, onClick, ring, add, onAdd, onArchive, ringId, children }: StoryBubbleProps) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const own = !!onAdd;
  const hold = useLongPress(() => setMenuOpen(true));
  const bubble = (
    <button
      type="button"
      {...(own ? hold.handlers : {})}
      onClick={(e) => {
        if (own) { e.preventDefault(); if (hold.fired.current) { hold.fired.current = false; return; } }
        onClick();
      }}
      aria-label={own ? `${ariaLabel}. Hold for more` : ariaLabel}
      data-story-ring={ringId}
      className={cn(
        "block h-[64px] w-[64px] rounded-full p-[2px] transition-transform duration-150 active:scale-95 [-webkit-touch-callout:none]",
        ring === "new" ? "bg-brand" : ring === "close" ? "bg-green-500" : ring === "seen" ? "bg-border" : "bg-transparent"
      )}
    >
      {/* Stories you've already watched fade back, so new ones stand out. */}
      <span className={cn("block h-full w-full overflow-hidden rounded-full border-[2.5px] border-background bg-muted", ring === "seen" && "opacity-60")}>{children}</span>
    </button>
  );
  return (
    <div className="flex w-[68px] flex-shrink-0 flex-col items-center gap-1">
      <div className="relative">
        {own ? (
          <ActionMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <ActionMenuTrigger asChild>{bubble}</ActionMenuTrigger>
            <ActionMenuContent align="start" title="Your story">
              <ActionMenuItem onSelect={onClick}><Play className="mr-2 h-4 w-4" /> View your story</ActionMenuItem>
              <ActionMenuItem onSelect={onAdd}><Plus className="mr-2 h-4 w-4" /> Add to your story</ActionMenuItem>
              {onArchive && <ActionMenuItem onSelect={onArchive}><History className="mr-2 h-4 w-4" /> Story archive</ActionMenuItem>}
            </ActionMenuContent>
          </ActionMenu>
        ) : bubble}
        {(add || onAdd) && (
          <button
            type="button"
            onClick={onAdd ?? onClick}
            aria-label="Add to your story"
            // The visible badge is small; its touch area (the ::after) grows out past the corner.
            className="absolute -bottom-0.5 -right-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-background bg-foreground text-background transition-transform duration-150 active:scale-90 after:absolute after:-bottom-3.5 after:-left-1.5 after:-right-3.5 after:-top-1.5 after:content-['']"
          >
            <Plus className="h-3 w-3" strokeWidth={3} />
          </button>
        )}
      </div>
      <span className={cn("w-full truncate text-center text-[11px] font-normal", ring === "seen" ? "text-muted-foreground" : "text-foreground")}>{label}</span>
    </div>
  );
};

