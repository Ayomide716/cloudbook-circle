import StoryHighlights from "@/components/stories/StoryHighlights";
import PhotoViewer from "@/components/PhotoViewer";
import ProfileQrDialog from "@/components/ProfileQrDialog";
import EmptyState from "@/components/EmptyState";
import { uploadMedia } from "@/lib/media-upload";
import { shrinkImage } from "@/lib/image-compress";
import { publicUrl } from "@/lib/native/platform";
import { postImages } from "@/lib/post-images";
import { features } from "@/lib/features";
import { useEffect, useState, useRef } from "react";
import { displayUrl, safeWebsiteUrl } from "@/lib/safe-url";
import { fetchPostInteractions, usePostInteractions } from "@/hooks/use-post-interactions";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSEO } from "@/hooks/useSEO";
import { useToast } from "@/hooks/use-toast";
import Navigation from "@/components/Navigation";
import PostCard from "@/components/PostCard";
import FriendshipButton from "@/components/FriendshipButton";
import EditProfileModal from "@/components/EditProfileModal";
import OnlineStatusIndicator from "@/components/OnlineStatusIndicator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  ChevronRight,
  Edit,
  MessageCircle,
  MapPin,
  Briefcase,
  GraduationCap,
  Link as LinkIcon,
  Heart,
  History,
  QrCode,
  Users,
  Plus,
  FolderOpen,
  Trash2,
  X,
  Loader2,
  Images,
  ChevronLeft,
  MoreHorizontal,
  Search,
  Home,
  Cake,
  Clock,
  Play,
  Ban,
  Flag,
  Share2 } from
"@/components/icons";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuSeparator, ActionMenuTrigger } from "@/components/ui/action-menu";
import ReportDialog from "@/components/ReportDialog";
import BlockDialog from "@/components/BlockDialog";
import { isBlockedWith, unblockUser } from "@/lib/blocking";
import { birthdayLabel, relationshipLabel } from "@/lib/profile-details";
import ImageUpload from "@/components/ImageUpload";
import VerifiedBadge from "@/components/VerifiedBadge";
import ProfileSkeleton from "@/components/skeletons/ProfileSkeleton";
import { m as motion, useScroll, useTransform, AnimatePresence } from "framer-motion";
import { cn, friendlyError } from "@/lib/utils";
import AnonymousQA from "@/components/AnonymousQA";
import ProfileReels, { type ProfileReel } from "@/components/ProfileReels";
import { POSTED_EVENT } from "@/lib/video-jobs";
import { deleteWithUndo } from "@/lib/undo-delete";
import CreatorSubscriptions from "@/components/CreatorSubscriptions";
import type { LucideIcon } from "@/components/icons";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { softImage } from "@/lib/soft-image";

interface ProfileData {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  work: string | null;
  education: string | null;
  hometown?: string | null;
  birthday?: string | null;
  relationship_status?: string | null;
  is_verified?: boolean;
  created_at?: string | null;
}

interface Post {
  id: string;
  content: string;
  image_url: string | null;
  image_urls?: string[] | null;
  video_url?: string | null;
  created_at: string | null;
  user_id: string;
  profiles: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
  };
}

interface Album {
  id: string;
  name: string;
  description: string | null;
  user_id: string;
  created_at: string | null;
  photos: AlbumPhoto[];
}

interface AlbumPhoto {
  id: string;
  album_id: string;
  image_url: string;
  caption: string | null;
  created_at: string | null;
}

const spring = { type: "spring" as const, stiffness: 260, damping: 28 };

const Profile = () => {
  const { userId } = useParams();
  const navigate = useNavigate();
  const [seoName, setSeoName] = useState<string | null>(null);
  useSEO({ title: seoName ?? "Profile", description: seoName ? `${seoName} on Ember.` : "View user profile on Ember." });
  const { toast } = useToast();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Loading failed (as opposed to no such profile): offer a retry rather than "not found".
  const [loadFailed, setLoadFailed] = useState(false);
  const location = useLocation();
  // Menu's "Edit profile" lands here with the editor already open.
  const [isEditingProfile, setIsEditingProfile] = useState(() => !!(location.state as { edit?: boolean } | null)?.edit);
  useEffect(() => {
    if ((location.state as { edit?: boolean } | null)?.edit) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);
  const { reactionsData, setReactionsData, commentsData, setCommentsData, toggleReaction, reloadComments } = usePostInteractions();
  const [friendCount, setFriendCount] = useState<number | null>(0);
  const [activeTab, setActiveTab] = useState<"posts" | "photos" | "videos" | "reels" | "albums" | "about" | "qa">("posts");
  const [reels, setReels] = useState<ProfileReel[]>([]);

  // Albums state
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [newAlbumName, setNewAlbumName] = useState("");
  const [newAlbumDesc, setNewAlbumDesc] = useState("");
  const [isCreatingAlbum, setIsCreatingAlbum] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [createAlbumOpen, setCreateAlbumOpen] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<{ kind: "album"; id: string } | { kind: "photo"; id: string } | null>(null);
  // An album's photos in the full-screen viewer (swipe between them, pinch to zoom).
  const [viewPhotos, setViewPhotos] = useState<{ images: string[]; index: number } | null>(null);


  // Mutual friends state
  // Your own profile: a few friends' faces under the count, as on Facebook.
  const [friendFaces, setFriendFaces] = useState<{ id: string; full_name: string | null; avatar_url: string | null }[]>([]);
  const [mutualFriends, setMutualFriends] = useState<{id: string;full_name: string | null;avatar_url: string | null;}[]>([]);
  // Someone else's profile: groups you're both in, and the same town or school.
  const [thingsInCommon, setThingsInCommon] = useState<string[]>([]);
  // Blocking: "by_me" shows an Unblock button; "by_them" shows that the profile isn't available.
  const [blockState, setBlockState] = useState<"none" | "by_me" | "by_them">("none");
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);

  const coverRef = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll();
  const coverY = useTransform(scrollY, [0, 300], [0, 100]);
  const coverScale = useTransform(scrollY, [0, 300], [1, 1.15]);

  const checkAuth = useEffectEvent(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {navigate("/auth");return;}
    setCurrentUserId(session.user.id);
  });

  useEffect(() => {
    checkAuth();
  }, [navigate, checkAuth]);

  // Runs once both the profile id and who you are are known: reactions, comments and
  // mutual friends depend on the signed-in user (they silently loaded nothing before).
  const loadProfile = useEffectEvent(async () => {
    if (!userId || !currentUserId) return;
    setIsLoading(true);
    setLoadFailed(false);
    const { data: profileData, error: profileError } = await supabase.
    from("profiles").select("*").eq("id", userId).maybeSingle();
    if (profileError) {
      setLoadFailed(true);
      setIsLoading(false);
      return;
    }
    if (!profileData) {
      setIsLoading(false);
      return;
    }
    setProfile(profileData);
    setSeoName(profileData.full_name);

    if (features.blocking && userId !== currentUserId && await isBlockedWith(userId)) {
      const { data: mine } = await supabase.from("blocks").select("id").eq("blocker_id", currentUserId).eq("blocked_id", userId).maybeSingle();
      setBlockState(mine ? "by_me" : "by_them");
      setPosts([]);
      setIsLoading(false);
      return;
    }
    setBlockState("none");

    loadFriendStats();
    loadThingsInCommon(profileData);

    const { data: postsData, error: postsError } = await supabase.
    from("posts").
    select(`*, profiles:user_id (id, full_name, avatar_url)`).
    eq("user_id", userId).
    order("created_at", { ascending: false });

    if (postsError) {
      toast({ title: "Error loading posts", description: friendlyError(postsError), variant: "destructive" });
    } else {
      setPosts(postsData || []);
      loadPostsData(postsData || []);
    }
    // Load albums
    loadAlbums();
    loadReels();
    setIsLoading(false);
  });

  const loadReels = useEffectEvent(async () => {
    if (!userId) return;
    const { data } = await supabase
      .from("reels")
      .select("id, video_url, thumbnail_url, caption, reel_likes (id)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    setReels(
      ((data ?? []) as unknown as (Omit<ProfileReel, "likes"> & { reel_likes: { id: string }[] | null })[]).map((r) => ({
        id: r.id, video_url: r.video_url, thumbnail_url: r.thumbnail_url, caption: r.caption, likes: r.reel_likes?.length ?? 0,
      })),
    );
  });

  // A reel posted in the background shows up here too.
  useEffect(() => {
    const onPosted = (e: Event) => {
      if ((e as CustomEvent<{ label?: string }>).detail?.label === "reel") loadReels();
    };
    window.addEventListener(POSTED_EVENT, onPosted);
    return () => window.removeEventListener(POSTED_EVENT, onPosted);
  }, [loadReels]);

  const deleteReel = (id: string) => {
    let removed: { reel: ProfileReel; index: number } | null = null;
    void deleteWithUndo({
      table: "reels",
      id,
      title: "Reel deleted",
      onHide: () => setReels((prev) => {
        const index = prev.findIndex((r) => r.id === id);
        if (index === -1) return prev;
        removed = { reel: prev[index], index };
        return prev.filter((r) => r.id !== id);
      }),
      onRestore: () => setReels((prev) => {
        if (!removed || prev.some((r) => r.id === id)) return prev;
        const next = [...prev];
        next.splice(Math.min(removed.index, next.length), 0, removed.reel);
        return next;
      }),
    });
  };

  useEffect(() => {
    if (userId && currentUserId) loadProfile();
  }, [userId, currentUserId, loadProfile]);

  /**
   * Friend count and mutual friends. Other people's friendships are private, so this uses a
   * database function that returns only the counts; until it's installed, someone else's
   * count is hidden rather than shown as 0.
   */
  const loadFriendStats = async () => {
    if (!userId || !currentUserId) return;
    const { data, error } = await supabase.rpc("profile_friend_stats", { _user_id: userId });
    const stats = data?.[0];
    if (error || !stats) {
      setMutualFriends([]);
      if (currentUserId !== userId) { setFriendCount(null); return; }
      const { count } = await supabase
        .from("friendships")
        .select("id", { count: "exact", head: true })
        .eq("status", "accepted")
        .or(`user_id.eq.${userId},friend_id.eq.${userId}`);
      setFriendCount(count ?? 0);
      return;
    }
    setFriendCount(Number(stats.friend_count));
    if (userId === currentUserId) {
      const { data: rows } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .eq("status", "accepted")
        .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
        .limit(6);
      const ids = (rows ?? []).map((r) => (r.user_id === userId ? r.friend_id : r.user_id));
      const { data: faces } = ids.length ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids) : { data: [] };
      setFriendFaces(faces ?? []);
    }
    // Never the person themselves (or you) in "Friends with…".
    const mutualIds = (stats.mutual_ids ?? []).filter((id: string) => id !== userId && id !== currentUserId);
    if (!mutualIds.length) { setMutualFriends([]); return; }
    const { data: profiles } = await supabase.from("profiles").select("id, full_name, avatar_url").in("id", mutualIds.slice(0, 20));
    setMutualFriends(profiles || []);
  };

  const loadThingsInCommon = async (other: ProfileData) => {
    if (!currentUserId || other.id === currentUserId) { setThingsInCommon([]); return; }
    const [{ data: me }, { data: mine }] = await Promise.all([
      supabase.from("profiles").select((features.profileDetails ? "location, education, hometown" : "location, education") as "location, education, hometown").eq("id", currentUserId).maybeSingle(),
      supabase.from("group_members").select("group_id").eq("user_id", currentUserId),
    ]);
    const myGroups = (mine ?? []).map((g) => g.group_id);
    const { data: shared } = myGroups.length
      ? await supabase.from("group_members").select("groups(name)").eq("user_id", other.id).in("group_id", myGroups).limit(3)
      : { data: [] };
    const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
    const items = (shared ?? []).map((row) => (row as { groups: { name: string } | null }).groups?.name).filter(Boolean) as string[];
    if (same(me?.location, other.location)) items.push(other.location!);
    if (same(me?.hometown, other.hometown) && !items.includes(other.hometown!)) items.push(other.hometown!);
    if (same(me?.education, other.education)) items.push(other.education!);
    setThingsInCommon(items.slice(0, 4));
  };

  const [qrOpen, setQrOpen] = useState(false);
  const shareProfile = async () => {
    const url = publicUrl(`/profile/${userId}`);
    try {
      if (navigator.share) { await navigator.share({ title: profile?.full_name || "Ember profile", url }); return; }
      await navigator.clipboard.writeText(url);
      toast({ title: "Profile link copied" });
    } catch { /* share sheet closed */ }
  };

  const loadAlbums = async () => {
    if (!userId) return;
    const { data: albumsData } = await supabase.
    from("albums").
    select("*").
    eq("user_id", userId).
    order("created_at", { ascending: false });

    if (albumsData) {
      // All albums' photos in one query rather than one per album.
      const { data: photos } = albumsData.length
        ? await supabase.from("album_photos").select("*").in("album_id", albumsData.map((a) => a.id)).order("created_at", { ascending: false })
        : { data: [] as AlbumPhoto[] };
      setAlbums(albumsData.map((album) => ({ ...album, photos: (photos ?? []).filter((ph) => ph.album_id === album.id) })));
    }
  };

  const createAlbum = async () => {
    if (!currentUserId || !newAlbumName.trim()) return;
    setIsCreatingAlbum(true);
    const { error } = await supabase.from("albums").insert({
      name: newAlbumName.trim(),
      description: newAlbumDesc.trim() || null,
      user_id: currentUserId
    });
    if (error) {
      toast({ title: "Error creating album", description: friendlyError(error), variant: "destructive" });
    } else {
      setNewAlbumName("");
      setNewAlbumDesc("");
      setCreateAlbumOpen(false);
      loadAlbums();
    }
    setIsCreatingAlbum(false);
  };

  const deleteAlbum = async (albumId: string) => {
    const { error } = await supabase.from("albums").delete().eq("id", albumId);
    if (error) {
      toast({ title: "Error", description: friendlyError(error), variant: "destructive" });
    } else {
      setSelectedAlbum(null);
      loadAlbums();
    }
  };

  const uploadPhotoToAlbum = async (albumId: string, picked: File) => {
    if (!currentUserId) return;
    setIsUploadingPhoto(true);
    try {
      const file = await shrinkImage(picked);
      const fileExt = file.name.split(".").pop();
      const fileName = `${currentUserId}/${Date.now()}.${fileExt}`;
      const imageUrl = await uploadMedia("post-images", fileName, file);

      const { error: insertError } = await supabase.from("album_photos").insert({
        album_id: albumId,
        image_url: imageUrl
      });
      if (insertError) throw insertError;
      loadAlbums();
    } catch (error) {
      toast({ title: "Upload failed", description: friendlyError(error), variant: "destructive" });
    }
    setIsUploadingPhoto(false);
  };

  const deletePhoto = async (photoId: string) => {
    const { error } = await supabase.from("album_photos").delete().eq("id", photoId);
    if (error) {
      toast({ title: "Error", description: friendlyError(error), variant: "destructive" });
    } else {
      loadAlbums();
    }
  };

  const loadPostsData = async (postsData: Post[]) => {
    if (!currentUserId || postsData.length === 0) return;
    const { reactions, comments } = await fetchPostInteractions(postsData.map((p) => p.id), currentUserId);
    setReactionsData(reactions);
    setCommentsData(comments);
  };

  const handleAvatarUpload = async (url: string) => {
    if (!profile) return;
    const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", profile.id);
    if (error) {toast({ title: "Error", description: friendlyError(error), variant: "destructive" });return;}
    setProfile({ ...profile, avatar_url: url });
  };

  const handleCoverUpload = async (url: string) => {
    if (!profile) return;
    const { error } = await supabase.from("profiles").update({ cover_url: url }).eq("id", profile.id);
    if (error) {toast({ title: "Error", description: friendlyError(error), variant: "destructive" });return;}
    setProfile({ ...profile, cover_url: url });
  };

  const [isFriend, setIsFriend] = useState(false);
  const startMessage = () => {
    if (!userId) return;
    navigate(`/messages?user=${userId}`);
  };

  // The same skeleton the app shows while this page's code loads (it draws its own bars, with no
  // top bar on phones, like the real profile), so nothing jumps when one hands over to the other.
  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <ProfileSkeleton />
      </div>);

  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation currentUserId={currentUserId || undefined} />
        {loadFailed ? (
          <EmptyState
            emoji="people"
            title="Couldn't load this profile"
            text="Check your connection and try again."
            className="min-h-[60vh] justify-center"
            action={<Button onClick={() => loadProfile()} className="rounded-full px-6">Try again</Button>}
          />
        ) : (
          <EmptyState
            emoji="people"
            title="This profile isn't available"
            text="The link may be wrong, or the account may have been deleted."
            className="min-h-[60vh] justify-center"
            action={<Button asChild className="rounded-full px-6"><Link to="/">Go to your feed</Link></Button>}
          />
        )}
      </div>);

  }

  const isOwnProfile = currentUserId === userId;

  if (blockState !== "none") {
    const name = profile.full_name || "this person";
    return (
      <div className="min-h-screen bg-background">
        <Navigation currentUserId={currentUserId || undefined} />
        <main className="max-w-md mx-auto px-6 py-16 text-center">
          {blockState === "by_me" ?
          <>
              <Avatar className="h-24 w-24 mx-auto mb-4">
                <AvatarImage src={profile.avatar_url || undefined} alt="" />
                <AvatarFallback className="text-3xl">{profile.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
              </Avatar>
              <h1 className="font-display text-2xl font-medium mb-1">You blocked {name}</h1>
              <p className="text-muted-foreground mb-6">You won't see each other's posts, and you can't message or add each other as friends.</p>
              <Button
              variant="secondary"
              onClick={async () => {
                try {
                  await unblockUser(currentUserId!, profile.id);
                  toast({ title: `You unblocked ${name}` });
                  loadProfile();
                } catch (error) {
                  toast({ title: "Couldn't unblock", description: friendlyError(error), variant: "destructive" });
                }
              }}>
                Unblock
              </Button>
            </> :
          <>
              <Ban className="h-12 w-12 text-muted-foreground mx-auto mb-4" aria-hidden="true" />
              <h1 className="font-display text-2xl font-medium mb-1">This profile isn't available</h1>
              <p className="text-muted-foreground mb-6">The link may be broken, or the profile may have been removed.</p>
              <Button variant="secondary" onClick={() => navigate("/")}>Go to feed</Button>
            </>
          }
        </main>
      </div>);
  }

  // ··· on the cover (phones) and beside Message: share, and for others report or block.
  const profileMenu = (trigger: React.ReactNode) =>
  <ActionMenu>
      <ActionMenuTrigger asChild>{trigger}</ActionMenuTrigger>
      <ActionMenuContent align="end">
        <ActionMenuItem onSelect={shareProfile}>
          <Share2 className="h-4 w-4 mr-2" /> Share profile
        </ActionMenuItem>
        <ActionMenuItem onSelect={() => setQrOpen(true)}>
          <QrCode className="h-4 w-4 mr-2" /> QR code
        </ActionMenuItem>
        {isOwnProfile &&
      <ActionMenuItem onSelect={() => navigate("/story-archive")}>
            <History className="h-4 w-4 mr-2" /> Story archive
          </ActionMenuItem>
      }
        {!isOwnProfile &&
      <>
            <ActionMenuSeparator />
            <ActionMenuItem onSelect={() => setReportOpen(true)}>
              <Flag className="h-4 w-4 mr-2" /> Report profile
            </ActionMenuItem>
            {features.blocking &&
          <ActionMenuItem onSelect={() => setBlockOpen(true)} className="text-destructive focus:text-destructive">
                <Ban className="h-4 w-4 mr-2" /> Block
              </ActionMenuItem>
          }
          </>
      }
      </ActionMenuContent>
    </ActionMenu>;

  const photoPosts = posts.filter((p) => postImages(p).length > 0);
  const videoPosts = posts.filter((p) => p.video_url);
  const relationship = relationshipLabel(profile.relationship_status);
  const birthday = birthdayLabel(profile.birthday);

  // The short line under the bio, as on Facebook: "📍 Lagos · 🎓 UNILAG · ❤ Single".
  const summaryItems = [
  profile.location && { icon: MapPin, label: profile.location },
  (profile.education || profile.work) && { icon: profile.education ? GraduationCap : Briefcase, label: (profile.education || profile.work)! },
  relationship && { icon: Heart, label: relationship }].
  filter(Boolean) as {icon: LucideIcon;label: string;}[];

  const infoItems = [
  profile.location && { icon: Home, label: profile.location, prefix: "Lives in" },
  profile.hometown && { icon: MapPin, label: profile.hometown, prefix: "From" },
  // Work holds a job title or a company ("Frontend Developer", "Paystack"), so it stands alone.
  profile.work && { icon: Briefcase, label: profile.work },
  profile.education && { icon: GraduationCap, label: profile.education, prefix: "Studied at" },
  birthday && { icon: Cake, label: birthday, prefix: "Birthday" },
  relationship && { icon: Heart, label: relationship },
  profile.created_at && { icon: Clock, label: new Date(profile.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" }), prefix: "Joined" },
  // Only http(s) links, so a "javascript:" website can't run code when clicked.
  profile.website && { icon: LinkIcon, label: profile.website, href: safeWebsiteUrl(profile.website) }].
  filter(Boolean) as {icon: LucideIcon;label: string;prefix?: string;href?: string | null;}[];
  const hasDetails = infoItems.some((item) => item.prefix !== "Joined");

  // Personal details, shown beside posts and on their own in About.
  const personalDetails = (
    <>
              {isOwnProfile && !hasDetails &&
            <section className="profile-section flex items-center gap-3" aria-label="Add personal details">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">Tell people about yourself</p>
                    <p className="text-sm text-muted-foreground">Where you live, work and studied, so friends can find you.</p>
                  </div>
                  <Button size="sm" variant="secondary" className="shrink-0 rounded-full" onClick={() => setIsEditingProfile(true)}>Add details</Button>
                </section>
            }
              {hasDetails &&
            <section className="profile-section" aria-labelledby="personal-details">
                  <div className="mb-3 flex items-baseline justify-between">
                    <h2 id="personal-details" className="profile-section-title">About</h2>
                    {isOwnProfile &&
                <button type="button" onClick={() => setIsEditingProfile(true)} className="text-[14px] font-medium text-muted-foreground hover:text-foreground">Edit</button>
                }
                  </div>
                  <ul className="space-y-3">
                    {infoItems.map((item) =>
                <li key={`${item.prefix ?? ""}${item.label}`} className="flex items-center gap-3 text-[15px] leading-snug">
                        <item.icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                        {item.href ?
                  <a href={item.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline truncate">
                            {displayUrl(item.href)}
                          </a> :
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                            {item.prefix && <span className="text-muted-foreground">{item.prefix} </span>}
                            <span className="text-foreground">{item.label}</span>
                          </span>
                  }
                      </li>
                )}
                  </ul>
                </section>
            }
    </>
  );

  return (
    <div className="content-fade min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} hideMobileTopBar />

      {/* ─── Cover: runs to the top of the screen on phones, with back / more / search over it ─── */}
      <div className="max-w-5xl mx-auto sm:px-6">
        <div ref={coverRef} className="relative h-48 sm:h-72 overflow-hidden bg-muted sm:rounded-b-2xl">
          <motion.div style={{ y: coverY, scale: coverScale }} className="absolute inset-0">
            {profile.cover_url ?
            <img src={profile.cover_url} alt="" {...softImage} className={`${softImage.className} w-full h-full object-cover`} /> :
            // No cover yet: soft ember glows on the page colour, calmer than a flat gradient.
            <div className="h-full w-full bg-secondary" />
            }
          </motion.div>
          <div className="md:hidden absolute inset-x-0 top-0 z-10 flex items-center justify-between px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/"))} aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm">
              <ChevronLeft className="h-6 w-6" />
            </button>
            <div className="flex gap-2">
              {profileMenu(
              <button type="button" aria-label="Profile options"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm">
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              )}
              <button type="button" onClick={() => navigate("/explore")} aria-label="Search"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-sm">
                <Search className="h-5 w-5" />
              </button>
            </div>
          </div>
          {isOwnProfile &&
          <div className="absolute right-3 bottom-8 sm:bottom-3 z-10">
              <ImageUpload
              bucket="avatars"
              userId={currentUserId!}
              onUploadComplete={handleCoverUpload}
              label="Edit cover"
              variant="pill" />
            </div>
          }
        </div>
      </div>

      <div className="page-flush max-w-5xl mx-auto px-0 sm:px-6 pb-28 md:pb-10">
        {/* ─── Header, as in Facebook: a white sheet over the cover with the photo, name and stats ─── */}
        <header className="relative -mt-5 sm:mt-0 rounded-t-3xl sm:rounded-none bg-card sm:bg-transparent px-4 sm:px-0 pt-3 pb-3 sm:pb-4 mb-0 sm:mb-4">
          {/* Phones, as on Facebook: the photo over the cover, then the name across the full width
              underneath (side by side, a long name wrapped into a tall block). */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-4">
            <div className="relative -mt-16 sm:-mt-20 w-fit flex-shrink-0">
              <Avatar className="h-28 w-28 sm:h-40 sm:w-40 border-4 border-card sm:border-background shadow-lg">
                <AvatarImage src={profile.avatar_url || undefined} alt="" />
                <AvatarFallback className="text-4xl sm:text-5xl font-display bg-secondary text-foreground">
                  {profile.full_name?.[0]?.toUpperCase() || "U"}
                </AvatarFallback>
              </Avatar>
              {/* Own profile: camera button to change the photo. Others: online dot. Never both in one corner. */}
              {isOwnProfile ?
              <div className="absolute bottom-1 right-1 sm:bottom-2 sm:right-2">
                  <ImageUpload
                  bucket="avatars"
                  userId={currentUserId!}
                  onUploadComplete={handleAvatarUpload}
                  label="Change profile photo"
                  variant="avatar" />
                </div> :
              <div className="absolute bottom-3 right-3">
                  <OnlineStatusIndicator userId={userId || ""} />
                </div>
              }
            </div>

            <div className="min-w-0 flex-1 sm:pb-3">
              {/* The tick sits right after the last word of the name, wherever it wraps. */}
              <h1 className="text-[24px] sm:text-3xl font-bold leading-tight [overflow-wrap:anywhere]">
                {profile.full_name || "Anonymous User"}
                {profile.is_verified && <span className="ml-1.5 inline-flex align-[-2px]"><VerifiedBadge size="md" /></span>}
              </h1>
              {/* One line, as in the redesign: friends' faces and the count (yours opens your
                  friends), then mutual friends on someone else's profile. */}
              <button
                type="button"
                onClick={() => isOwnProfile && navigate("/friends")}
                disabled={!isOwnProfile}
                aria-label={isOwnProfile ? `${friendCount ?? 0} ${friendCount === 1 ? "friend" : "friends"}, see all` : undefined}
                className="mt-1.5 flex min-h-8 items-center gap-2 text-[15px] text-muted-foreground disabled:cursor-default"
              >
                {isOwnProfile && friendFaces.length > 0 && (
                  <span className="flex -space-x-1.5" aria-hidden="true">
                    {friendFaces.slice(0, 3).map((f) => (
                      <Avatar key={f.id} className="h-7 w-7 ring-2 ring-card">
                        <AvatarImage src={f.avatar_url || undefined} alt="" />
                        <AvatarFallback className="text-[10px]">{f.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                      </Avatar>
                    ))}
                  </span>
                )}
                <span>
                  <strong className="font-semibold text-foreground">{friendCount ?? "–"}</strong> {friendCount === 1 ? "friend" : "friends"}
                  {!isOwnProfile && mutualFriends.length > 0 && <> · <strong className="font-semibold text-foreground">{mutualFriends.length}</strong> mutual</>}
                </span>
                {isOwnProfile && <ChevronRight className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </div>

          {profile.bio &&
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed whitespace-pre-wrap break-words">{profile.bio}</p>
          }

          {/* Short details line: 📍 Lagos · 🎓 UNILAG · ❤ Single */}
          {/* The All tab lists these in Personal details just below, so they're not repeated here. */}
          {summaryItems.length > 0 && !((activeTab === "posts" || activeTab === "about") && hasDetails) &&
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[15px]">
              {summaryItems.map((item, i) =>
            <span key={item.label} className="inline-flex items-center gap-1">
                  {i > 0 && <span className="text-muted-foreground" aria-hidden="true">·</span>}
                  <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {item.label}
                </span>
            )}
            </p>
          }

          {/* Mutual friends: faces and names */}
          {!isOwnProfile && mutualFriends.length > 0 &&
          <div className="mt-3 flex items-center gap-2.5">
              <div className="flex -space-x-2 shrink-0" aria-hidden="true">
                {mutualFriends.slice(0, 3).map((f) =>
              <Avatar key={f.id} className="h-8 w-8 ring-2 ring-card">
                    <AvatarImage src={f.avatar_url || undefined} alt="" />
                    <AvatarFallback className="text-[10px]">{f.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                  </Avatar>
              )}
              </div>
              <p className="text-sm text-muted-foreground leading-snug">
                Friends with {mutualFriends.slice(0, 3).map((f, i, arr) =>
              <span key={f.id}>
                    <strong className="font-semibold text-foreground">{f.full_name || "someone"}</strong>
                    {i < arr.length - 2 ? ", " : i === arr.length - 2 ? (mutualFriends.length > 3 ? ", " : " and ") : ""}
                  </span>
              )}
                {mutualFriends.length > 3 && <> and {mutualFriends.length - 3} {mutualFriends.length - 3 === 1 ? "other" : "others"}</>}
              </p>
            </div>
          }

          <div className="mt-4 grid grid-cols-[1fr_1fr_auto] gap-2 sm:flex sm:max-w-md">
            {isOwnProfile ?
            <>
                <Button onClick={() => navigate("/?story=1")} className="h-9 sm:flex-1 rounded-lg text-[14px]">
                  <Plus className="h-4 w-4 mr-1.5" /> Add to story
                </Button>
                <Button variant="secondary" onClick={() => setIsEditingProfile(true)} className="h-9 sm:flex-1 rounded-lg text-[14px]">
                  <Edit className="h-4 w-4 mr-1.5" /> Edit profile
                </Button>
                {profileMenu(
                <Button variant="secondary" size="icon" className="h-9 w-9 rounded-lg" aria-label="More options">
                    <MoreHorizontal className="h-5 w-5" />
                  </Button>
                )}
              </> :
            <>
                <FriendshipButton currentUserId={currentUserId || ""} profileUserId={userId || ""} className="h-9 w-full sm:flex-1 rounded-lg text-[14px]" onFriendsChange={setIsFriend} />
                {/* As on Facebook: Message is the main button once you're friends, grey before. */}
                <Button onClick={startMessage} variant={isFriend ? "default" : "secondary"} className="h-9 sm:flex-1 rounded-lg text-[14px]">
                  <MessageCircle className="h-4 w-4 mr-1.5" /> Message
                </Button>
                {profileMenu(
                <Button variant="secondary" size="icon" className="h-9 w-9 rounded-lg" aria-label="More options">
                    <MoreHorizontal className="h-5 w-5" />
                  </Button>
                )}
              </>
            }
          </div>

          {userId && <StoryHighlights userId={userId} isOwn={isOwnProfile} />}
          <ProfileQrDialog
            open={qrOpen}
            onOpenChange={setQrOpen}
            url={publicUrl(`/profile/${userId}`)}
            name={profile.full_name || "Ember user"}
            avatarUrl={profile.avatar_url}
            onShare={() => void shareProfile()}
          />

          {/* Things in common (someone else's profile) */}
          {!isOwnProfile && thingsInCommon.length > 0 &&
          <section className="mt-3 flex items-start gap-2.5 sm:max-w-md" aria-label="Things in common">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm text-muted-foreground leading-snug">
                {thingsInCommon.map((t, i) =>
              <span key={t}>
                    {i > 0 && (i === thingsInCommon.length - 1 ? " and " : ", ")}
                    <strong className="font-semibold text-foreground">{t}</strong>
                  </span>
              )}
                {thingsInCommon.length === 1 ? " is" : " are"} something you share.
              </p>
            </section>
          }

          <div className="mt-3">
            <OnlineStatusIndicator userId={userId || ""} showText />
          </div>
        </header>

        {/* ─── Tabs: Facebook's pill chips (All, Photos, Videos …), sticky under the top bar ─── */}
        {/* Phones: the tabs are the bottom row of the header's sheet (a thin line above them, a
            rounded bottom), not a separate box after a gap. */}
        <nav aria-label="Profile sections" className="sticky top-0 md:top-[var(--nav-height)] z-30 sm:mb-5 border-b border-border bg-background/90 backdrop-blur-xl backdrop-saturate-150">
          <div className="flex gap-6 overflow-x-auto scrollbar-hide px-4 sm:px-0">
            {/* The same tabs on every profile (yours and other people's): Posts, Photos and About
                always; Videos, Reels and Albums once there are some. You make an album from Photos. */}
            {(["posts", "photos", "videos", "reels", "albums", "about", "qa"] as const).filter((tab) =>
              tab === "posts" || tab === "about" || tab === "photos" ||
              (tab === "videos" && videoPosts.length > 0) ||
              (tab === "reels" && reels.length > 0) ||
              (tab === "albums" && albums.length > 0) ||
              (tab === "qa" && features.extras)
            ).map((tab) => {
              const count = tab === "photos" ? photoPosts.length : tab === "videos" ? videoPosts.length : tab === "reels" ? reels.length : null;
              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  aria-current={activeTab === tab ? "page" : undefined}
                  className={cn(
                    "relative h-11 shrink-0 whitespace-nowrap text-[15px] transition-colors",
                    activeTab === tab ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground"
                  )}>
                  {{ posts: "Posts", photos: "Photos", videos: "Videos", reels: "Reels", albums: "Albums", about: "About", qa: "Q&A" }[tab]}
                  {count !== null && count > 0 && <span className="ml-1 font-normal opacity-60">{count}</span>}
                  {/* The line under the open tab slides across to the one you tap. */}
                  {activeTab === tab && (
                    <motion.span layoutId="profile-tab-underline" className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-foreground" transition={{ type: "spring", stiffness: 500, damping: 40 }} />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* ─── Bento grid content ─── */}
        {activeTab === "posts" &&
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-2 sm:gap-5">
            {/* Left column — Info + Timeline */}
            <div className="lg:col-span-1 sm:space-y-5">
              {/* Personal details, as on Facebook: "Lives in Lagos", "From Ibadan", … */}
              {/* Only "Joined" isn't worth a card: others see nothing, you get a nudge to add details. */}
              {personalDetails}

              {/* Photos grid card */}
              {photoPosts.length > 0 &&
            <section className="profile-section" aria-labelledby="profile-photos">
                  <div className="mb-3 flex items-baseline justify-between">
                    <h3 id="profile-photos" className="profile-section-title">Photos</h3>
                    <button type="button" onClick={() => setActiveTab("photos")} className="text-[14px] font-medium text-muted-foreground hover:text-foreground">
                      See all
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {photoPosts.slice(0, 6).map((p) =>
                <button key={p.id} type="button" onClick={() => navigate(`/post/${p.id}`)} className="press aspect-square overflow-hidden rounded-[10px] bg-muted" aria-label="Open photo post">
                        <img src={postImages(p)[0]} alt="" loading="lazy" className="h-full w-full object-cover" />
                      </button>
                )}
                  </div>
                </section>
            }

              {/* Achievements card */}

              {/* Mutual friends card */}
              {!isOwnProfile && mutualFriends.length > 0 &&
            <section className="profile-section" aria-labelledby="mutual-friends">
                  <h3 id="mutual-friends" className="profile-section-title mb-3">
                    {mutualFriends.length} mutual {mutualFriends.length === 1 ? "friend" : "friends"}
                  </h3>
                  <div className="grid grid-cols-3 gap-x-2 gap-y-4">
                    {mutualFriends.slice(0, 6).map((friend) =>
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => navigate(`/profile/${friend.id}`)}
                  className="press flex min-w-0 flex-col items-center gap-1.5 text-center">
                        <Avatar className="h-14 w-14">
                          <AvatarImage src={friend.avatar_url || undefined} alt="" />
                          <AvatarFallback className="bg-secondary text-sm font-medium">
                            {friend.full_name?.[0]?.toUpperCase() || "U"}
                          </AvatarFallback>
                        </Avatar>
                        <span className="w-full truncate text-[13px] text-foreground">{friend.full_name?.split(" ")[0] || "User"}</span>
                      </button>
                )}
                  </div>
                  {mutualFriends.length > 6 &&
              <p className="mt-3 text-[13px] text-muted-foreground">and {mutualFriends.length - 6} more</p>
              }
                </section>
            }

            </div>

            {/* Right column — Posts feed */}
            <div className="lg:col-span-2 space-y-2 sm:space-y-5">
              {posts.length === 0 ?
            <EmptyState className="bento-card" emoji="chat" title="No posts yet" text={isOwnProfile ? "Share a first thought, a photo or what you're up to." : "Nothing posted here yet."} action={isOwnProfile ? <Button variant="secondary" className="rounded-full px-5" onClick={() => navigate("/?compose=1")}>Write a post</Button> : undefined} /> :

            posts.map((post, i) =>
            <motion.div
              key={post.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...spring, delay: Math.min(i * 0.06, 0.3) }}>
              
                    <PostCard
                post={post}
                currentUserId={currentUserId || ""}
                reactions={reactionsData[post.id]?.reactions || {}}
                userReaction={reactionsData[post.id]?.userReaction || null}
                firstReactorName={reactionsData[post.id]?.firstReactor}
                comments={commentsData[post.id] || []}
                onReactionToggle={(type) => toggleReaction(post.id, type)}
                onCommentAdded={() => reloadComments(post.id)}
                onDelete={() => loadProfile()} />
              
                  </motion.div>
            )
            }
            </div>
          </div>
        }

        {activeTab === "about" && (
          <div className="mx-auto max-w-2xl space-y-2 sm:space-y-5">
            {personalDetails}
            {!hasDetails && !isOwnProfile && (
              <section className="feed-section bento-card p-4 text-[15px] text-muted-foreground sm:p-5">
                {(profile.full_name || "They").split(" ")[0]} hasn't added any details yet.
              </section>
            )}
          </div>
        )}
        {activeTab === "videos" && (
        videoPosts.length === 0 ?
        <EmptyState className="bento-card" emoji="camera" title="No videos yet" text="Videos from posts will show up here." /> :
        // Portrait tiles, three across, like Facebook's Videos tab.
        <div className="grid grid-cols-3 gap-0.5 sm:gap-1 sm:rounded-xl overflow-hidden">
              {videoPosts.map((p) =>
          <button
            key={p.id}
            onClick={() => navigate(`/post/${p.id}`)}
            aria-label="Open video post"
            className="relative aspect-[9/16] overflow-hidden bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <video src={`${p.video_url}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" />
                  <Play className="absolute bottom-2 left-2 h-5 w-5 fill-white text-white drop-shadow" aria-hidden="true" />
                </button>
          )}
            </div>)
        }

        {activeTab === "reels" && (
          reels.length === 0 ?
          <EmptyState className="bento-card" emoji="video" title="No reels yet" text={isOwnProfile ? "Reels you post will show up here." : undefined} action={isOwnProfile ? <Button variant="secondary" className="rounded-full px-5" onClick={() => navigate("/reels?create=1")}>Make a reel</Button> : undefined} /> :
          <ProfileReels reels={reels} isOwn={isOwnProfile} onDelete={deleteReel} />)
        }

        {activeTab === "photos" &&
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring}>
          
            {photoPosts.length === 0 ?
          <EmptyState className="bento-card" emoji="camera" title="No photos yet" text="Photos from posts will show up here."
            action={isOwnProfile ? <Button variant="secondary" className="rounded-full" onClick={() => setActiveTab("albums")}>Make an album</Button> : undefined} /> :

          // Instagram-style grid: square tiles edge to edge; a stack icon marks posts with several photos.
          <div className="grid grid-cols-3 gap-0.5 sm:gap-1 sm:rounded-xl overflow-hidden">
                {photoPosts.map((p) => {
              const count = postImages(p).length;
              return (
                <button
                  key={p.id}
                  onClick={() => navigate(`/post/${p.id}`)}
                  aria-label={count > 1 ? `Open post with ${count} photos` : "Open photo post"}
                  className="group relative aspect-square overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <img src={postImages(p)[0]} alt="" loading="lazy" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    {count > 1 && <Images className="absolute top-1.5 right-1.5 h-5 w-5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" aria-hidden="true" />}
                  </button>);
            })}
              </div>
          }
          </motion.div>
        }

        {activeTab === "albums" &&
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={spring}>
          
            {/* Album detail view */}
            {selectedAlbum ?
          <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <Button variant="ghost" size="sm" onClick={() => setSelectedAlbum(null)} className="rounded-xl">
                      ← Back
                    </Button>
                    <div>
                      <h2 className="font-display font-medium text-xl">{selectedAlbum.name}</h2>
                      {selectedAlbum.description &&
                  <p className="text-sm text-muted-foreground">{selectedAlbum.description}</p>
                  }
                    </div>
                  </div>
                  {isOwnProfile &&
              <div className="flex gap-2">
                      <input
                  type="file"
                  aria-label="Add photo to album"
                  ref={photoInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadPhotoToAlbum(selectedAlbum.id, file);
                    e.target.value = "";
                  }} />
                
                      <Button
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={isUploadingPhoto}>
                  
                        {isUploadingPhoto ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
                        Add Photo
                      </Button>
                      <Button
                  size="sm"
                  variant="destructive"
                  className="rounded-xl"
                  onClick={() => setConfirm({ kind: "album", id: selectedAlbum.id })}
                  aria-label="Delete album">
                  
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
              }
                </div>

                {/* Find album photos from current state */}
                {(() => {
              const album = albums.find((a) => a.id === selectedAlbum.id);
              const photos = album?.photos || [];
              return photos.length === 0 ?
              <EmptyState className="bento-card" emoji="camera" title="No photos yet" text="Add photos to this album to get started." /> :

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {photos.map((photo, i) =>
                <motion.div
                  key={photo.id}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ ...spring, delay: Math.min(i * 0.04, 0.3) }}
                  className="aspect-square rounded-2xl overflow-hidden bento-card relative group">
                  
                          <button className="w-full h-full" onClick={() => setViewPhotos({ images: photos.map((x) => x.image_url), index: i })} aria-label="View photo">
                            <img src={photo.image_url} alt={photo.caption || ""} loading="lazy" className="w-full h-full object-cover" />
                          </button>
                          {isOwnProfile &&
                  <button
                    onClick={() => setConfirm({ kind: "photo", id: photo.id })}
                    aria-label="Remove photo"
                    // Always visible on touch screens; on hover elsewhere.
                    className="absolute top-2 right-2 bg-destructive text-destructive-foreground rounded-full p-1.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
                    
                              <X className="h-3 w-3" />
                            </button>
                  }
                        </motion.div>
                )}
                    </div>;

            })()}
              </div> : (

          /* Albums grid */
          <div>
                {isOwnProfile &&
            <div className="flex justify-end mb-4">
                    <Dialog open={createAlbumOpen} onOpenChange={setCreateAlbumOpen}>
                      <DialogTrigger asChild>
                        <Button size="sm" className="rounded-xl">
                          <Plus className="h-4 w-4 mr-2" /> New Album
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="glass border-border/50">
                        <DialogHeader>
                          <DialogTitle className="font-display">Create Album</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-3 pt-2">
                          <Input
                      placeholder="Album name"
                      value={newAlbumName}
                      onChange={(e) => setNewAlbumName(e.target.value)}
                      className="rounded-xl" />
                    
                          <Input
                      placeholder="Description (optional)"
                      value={newAlbumDesc}
                      onChange={(e) => setNewAlbumDesc(e.target.value)}
                      className="rounded-xl" />
                    
                          <Button
                      onClick={createAlbum}
                      disabled={!newAlbumName.trim() || isCreatingAlbum}
                      className="w-full rounded-xl">
                      
                            {isCreatingAlbum ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                            Create
                          </Button>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>
            }

                {albums.length === 0 ?
            <div className="bento-card p-12 text-center">
                    <div className="w-16 h-16 rounded-2xl gradient-brand-soft flex items-center justify-center mx-auto mb-4">
                      <FolderOpen className="h-7 w-7 text-primary" />
                    </div>
                    <p className="font-display font-medium text-lg mb-1">No albums</p>
                    <p className="text-sm text-muted-foreground">
                      {isOwnProfile ? "Create your first photo album!" : "This user hasn't created any albums yet."}
                    </p>
                  </div> :

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    {albums.map((album, i) => {
                const coverPhoto = album.photos[0]?.image_url;
                return (
                  <motion.div
                    key={album.id}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ ...spring, delay: Math.min(i * 0.06, 0.3) }}
                    whileHover={{ scale: 1.02, y: -3 }}
                    onClick={() => setSelectedAlbum(album)}
                    className="bento-card overflow-hidden cursor-pointer group">
                    
                          <div className="aspect-[4/3] overflow-hidden relative">
                            {coverPhoto ?
                      <img loading="lazy" decoding="async" src={coverPhoto} alt={album.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" /> :

                      <div className="w-full h-full gradient-brand-soft flex items-center justify-center">
                                <FolderOpen className="h-12 w-12 text-primary/40" />
                              </div>
                      }
                            <div className="absolute inset-0 bg-gradient-to-t from-background/80 to-transparent" />
                            <div className="absolute bottom-0 left-0 right-0 p-4">
                              <h3 className="font-display font-medium text-foreground">{album.name}</h3>
                              <p className="text-xs text-muted-foreground">{album.photos.length} photo{album.photos.length !== 1 ? "s" : ""}</p>
                            </div>
                          </div>
                        </motion.div>);

              })}
                  </div>
            }
              </div>)
          }
          </motion.div>
        }
      {activeTab === "qa" && (
        <div className="max-w-2xl mx-auto space-y-6">
          {currentUserId && userId && (
            <CreatorSubscriptions
              creatorId={userId}
              currentUserId={currentUserId}
              isOwnProfile={isOwnProfile}
            />
          )}
          <AnonymousQA
            profileId={userId || ""}
            isOwnProfile={isOwnProfile}
            currentUserId={currentUserId}
          />
        </div>
      )}
      </div>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.kind === "album" ? "Delete this album?" : "Remove this photo?"}
        description={confirm?.kind === "album" ? "The album and all its photos will be removed." : "It will be removed from the album."}
        onConfirm={() => {
          if (confirm?.kind === "album") deleteAlbum(confirm.id);
          else if (confirm?.kind === "photo") deletePhoto(confirm.id);
          setConfirm(null);
        }}
      />

      <PhotoViewer
        images={viewPhotos?.images ?? []}
        index={viewPhotos?.index ?? null}
        onIndexChange={(i) => setViewPhotos((v) => (v && i !== null ? { ...v, index: i } : null))}
      />

      {!isOwnProfile && currentUserId &&
      <>
          <ReportDialog reportedType="profile" reportedId={profile.id} currentUserId={currentUserId} open={reportOpen} onOpenChange={setReportOpen} />
          {features.blocking && <BlockDialog open={blockOpen} onOpenChange={setBlockOpen} userId={profile.id} name={profile.full_name} onBlocked={() => loadProfile()} />}
        </>
      }

      {profile &&
      <EditProfileModal
        profile={profile}
        isOpen={isEditingProfile}
        onClose={() => setIsEditingProfile(false)}
        onUpdate={loadProfile} />

      }
    </div>);

};

export default Profile;