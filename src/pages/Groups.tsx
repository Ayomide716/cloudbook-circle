import EmptyState from "@/components/EmptyState";
import LoadErrorCard from "@/components/LoadErrorCard";
import PullToRefresh from "@/components/PullToRefresh";
import { uploadMedia } from "@/lib/media-upload";
import { cn, friendlyError } from "@/lib/utils";
import { IMAGE_SIZES, shrinkImage } from "@/lib/image-compress";
import { useEffect, useState, useMemo, useRef } from "react";
import { useSingleFlight } from "@/hooks/use-single-flight";
import { groupInitials } from "@/lib/group-tile";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSEO } from "@/hooks/useSEO";
import { useToast } from "@/hooks/use-toast";
import Navigation from "@/components/Navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, Plus, Globe, ImagePlus, Check, Lock, Clock } from "@/components/icons";
import { PageHeader, HeaderAction, PageSearch } from "@/components/layout/PageHeader";
import { m as motion } from "framer-motion";
import GroupsSkeleton from "@/components/skeletons/GroupsSkeleton";
import { useEffectEvent } from "@/hooks/use-effect-event";
import { useGroupChats } from "@/lib/group-chats";
import { GroupInviteCards } from "@/components/groups/GroupListItems";
import GroupsHub from "@/components/groups/GroupsHub";
import { features } from "@/lib/features";
import { GROUP_CATEGORIES, categoryLabel, type GroupCategory } from "@/lib/group-categories";
import GroupSettingsFields from "@/components/groups/GroupSettingsFields";

interface Group {
  id: string;
  name: string;
  description: string | null;
  image_url: string | null;
  created_by: string;
  category?: string | null;
  is_private?: boolean;
  member_count?: number;
  is_member?: boolean;
}

const Groups = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  useSEO({ title: "Groups", description: "Discover and join groups on Ember." });
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  // Invites to community groups (group chat invites are answered in Messages).
  const { invites, reload: reloadInvites } = useGroupChats(currentUserId);
  const communityInvites = invites.filter((i) => i.group.is_chat !== true);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  // Start a group: 1 name and photo, 2 who can join (3 is inviting friends, on the group's page).
  const [step, setStep] = useState<1 | 2>(1);
  const startCreate = () => { setStep(1); setIsCreating(true); };
  // Pulling down to refresh also reloads the feed of posts from your groups.
  const [hubKey, setHubKey] = useState(0);
  const [category, setCategory] = useState<GroupCategory | "all">("all");
  // Private groups you've asked to join.
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [groupImage, setGroupImage] = useState<File | null>(null);
  const [groupImagePreview, setGroupImagePreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState<{ name: string; description: string; category: GroupCategory | ""; isPrivate: boolean }>({
    name: "",
    description: "",
    category: "",
    isPrivate: false,
  });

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

  const loadGroups = useEffectEvent(async () => {
    if (!currentUserId) return;
    setIsLoading(true);

    const { data: groupsData, error } = await supabase
      .from("groups")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      setLoadFailed(true);
      setIsLoading(false);
      return;
    }
    setLoadFailed(false);

    // Group chats (made in Messages) are groups too: they show under Your groups. They're
    // private, so only their members ever see them, and they're never in Discover.
    const list = groupsData || [];
    const ids = list.map((g) => g.id);
    // Two queries for the whole list instead of two per group. Only members can
    // see a group's member rows, so counts come from a server function when it's installed.
    const [countsResult, mineResult, requestsResult] = await Promise.all([
      ids.length ? supabase.rpc("group_member_counts", { _group_ids: ids }) : Promise.resolve({ data: [], error: null }),
      supabase.from("group_members").select("group_id").eq("user_id", currentUserId),
      features.groupsV2
        ? supabase.from("group_join_requests").select("group_id").eq("user_id", currentUserId)
        : Promise.resolve({ data: [] as { group_id: string }[] }),
    ]);
    setRequested(new Set((requestsResult.data || []).map((r) => r.group_id)));
    const myGroups = new Set((mineResult.data || []).map((m) => m.group_id));
    const counts = new Map<string, number>();
    if (!countsResult.error) {
      for (const row of countsResult.data || []) counts.set(row.group_id, Number(row.member_count));
    }

    const groupsWithCounts = list.map((group) => ({
      ...group,
      member_count: countsResult.error ? undefined : counts.get(group.id) ?? 0,
      is_member: myGroups.has(group.id),
    }));

    setGroups(groupsWithCounts);
    setIsLoading(false);
  });

  useEffect(() => {
    if (currentUserId) {
      loadGroups();
    }
  }, [currentUserId, loadGroups]);

  // Filter groups based on search query
  // Searching looks through every group; otherwise the list follows the chip you're on.
  const filteredGroups = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      return groups.filter((group) => group.name.toLowerCase().includes(query) || group.description?.toLowerCase().includes(query));
    }
    return [];
  }, [groups, searchQuery]);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && !file.type.startsWith("image/")) {
      toast({ title: "Please choose an image", variant: "destructive" });
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      toast({ title: "Image too large", description: "Logos can be up to 5 MB.", variant: "destructive" });
      return;
    }
    if (file) {
      setGroupImage(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setGroupImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const uploadGroupImage = async (groupId: string): Promise<string | null> => {
    if (!groupImage) return null;

    const small = await shrinkImage(groupImage, IMAGE_SIZES.avatar);
    const fileExt = small.name.split(".").pop();
    const fileName = `${groupId}-${Date.now()}.${fileExt}`;
    const filePath = `group-logos/${fileName}`;

    try {
      return await uploadMedia("avatars", filePath, small);
    } catch (uploadError) {
      console.error("Upload error:", uploadError);
      toast({
        title: "Image upload failed",
        description: friendlyError(uploadError),
        variant: "destructive",
      });
      return null;
    }
  };

  // Extra taps while this is saving do nothing (no double posts on a slow network).
  const onceHandleCreateGroup = useSingleFlight();
  const handleCreateGroup = onceHandleCreateGroup(async (e: React.FormEvent) => {
    e.preventDefault();

    if (!currentUserId) return;
    const name = formData.name.trim();
    if (!name) {
      toast({ title: "Give your group a name", variant: "destructive" });
      return;
    }
    setIsUploading(true);

    const { data, error } = await supabase
      .from("groups")
      .insert({
        name,
        description: formData.description.trim() || null,
        created_by: currentUserId,
        ...(features.groupsV2 ? { category: formData.category || null, is_private: formData.isPrivate } : {}),
      })
      .select()
      .single();

    if (error) {
      toast({
        title: "Error creating group",
        description: friendlyError(error),
        variant: "destructive",
      });
      setIsUploading(false);
      return;
    }

    const groupId = data.id;

    // Upload image if selected
    if (groupImage) {
      const imageUrl = await uploadGroupImage(groupId);
      if (imageUrl) {
        await supabase
          .from("groups")
          .update({ image_url: imageUrl })
          .eq("id", groupId);
      }
    }

    // Add creator as admin member
    const { error: memberError } = await supabase
      .from("group_members")
      .insert({
        group_id: groupId,
        user_id: currentUserId,
        role: "admin",
      });

    if (memberError) {
      toast({
        title: "Group created, but you couldn't be added to it",
        description: friendlyError(memberError),
        variant: "destructive",
      });
    }
    setIsCreating(false);
    setFormData({ name: "", description: "", category: "", isPrivate: false });
    setGroupImage(null);
    setGroupImagePreview(null);
    setIsUploading(false);
    setStep(1);
    // Step 3: the group's page opens with the invite list.
    navigate(`/groups/${groupId}?invite=1`);
  });

  const handleJoinGroup = async (e: React.MouseEvent, groupId: string) => {
    e.stopPropagation();

    if (!currentUserId || joiningId) return;
    setJoiningId(groupId);

    // A private group: ask, and an admin lets you in.
    if (groups.find((g) => g.id === groupId)?.is_private) {
      const { error } = await supabase.from("group_join_requests").insert({ group_id: groupId, user_id: currentUserId });
      setJoiningId(null);
      if (error && error.code !== "23505") {
        toast({ title: "Couldn't send your request", description: friendlyError(error), variant: "destructive" });
        return;
      }
      setRequested((s) => new Set(s).add(groupId));
      toast({ title: "Request sent", description: "You'll be told when an admin lets you in." });
      return;
    }

    const { error } = await supabase
      .from("group_members")
      .insert({
        group_id: groupId,
        user_id: currentUserId,
        role: "member",
      });

    setJoiningId(null);
    if (error) {
      toast({
        title: "Error joining group",
        description: friendlyError(error),
        variant: "destructive",
      });
      return;
    }

    navigate(`/groups/${groupId}`);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Navigation currentUserId={currentUserId || undefined} />
        <GroupsSkeleton />
      </div>
    );
  }

  // One row per group (search results): photo, name and members, then Join.
  const groupRow = (group: Group) => (
    <div
      key={group.id}
      role="link"
      tabIndex={0}
      aria-label={group.name}
      className="group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => navigate(`/groups/${group.id}`)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          navigate(`/groups/${group.id}`);
        }
      }}
    >
      <div className="flex h-[52px] w-[52px] flex-shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-secondary">
        {group.image_url ? (
          <img src={group.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <span className="font-display text-lg font-medium text-foreground" aria-hidden="true">{groupInitials(group.name)}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-semibold">{group.name}</h3>
        <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          {group.is_private ? <Lock className="h-3 w-3 shrink-0" /> : <Globe className="h-3 w-3 shrink-0" />}
          <span>{group.is_private ? "Private" : "Public"}</span>
          {group.member_count !== undefined && (
            <><span>·</span><span className="shrink-0">{group.member_count.toLocaleString()} {group.member_count === 1 ? "member" : "members"}</span></>
          )}
        </div>
      </div>
      {joinControl(group)}
    </div>
  );

  // Join / Ask / Requested / Joined, the same everywhere on this page.
  const joinControl = (group: Group, wide = false) =>
    group.is_member ? (
      <span className={cn("flex shrink-0 items-center justify-center gap-1 text-xs font-medium text-muted-foreground", wide && "h-8")}><Check className="h-3.5 w-3.5" aria-hidden="true" />Joined</span>
    ) : requested.has(group.id) ? (
      <span className={cn("flex shrink-0 items-center justify-center gap-1 text-xs font-medium text-muted-foreground", wide && "h-8")}><Clock className="h-3.5 w-3.5" aria-hidden="true" />Requested</span>
    ) : (
      <Button
        size="sm"
        variant="secondary"
        className={cn("h-8 shrink-0 rounded-full px-4 font-semibold", wide && "w-full")}
        onClick={(e) => handleJoinGroup(e, group.id)}
        onKeyDown={(e) => e.stopPropagation()}
        disabled={joiningId === group.id}
        aria-label={group.is_private ? `Ask to join ${group.name}` : `Join ${group.name}`}
      >
        {joiningId === group.id && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
        {group.is_private ? "Ask to join" : "Join"}
      </Button>
    );

  const discoverList = groups.filter((g) => !g.is_member && (g as { is_chat?: boolean }).is_chat !== true && (category === "all" || g.category === category));

  // Groups you're not in, by what they're about, as a row of tiles under your own groups.
  const discover = (
    <section aria-label="Discover groups" className="feed-section feed-row">
      <div className="feed-row-head pb-2">
        <h2 className="feed-row-title">Discover</h2>
        <button type="button" onClick={startCreate} className="feed-row-link">Start a group</button>
      </div>
      {features.groupsV2 && (
        <div className="mb-3 flex gap-2 overflow-x-auto px-4 scrollbar-hide" role="group" aria-label="Category">
          {[{ value: "all" as const, label: "All" }, ...GROUP_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))].map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={category === o.value}
              onClick={() => setCategory(o.value)}
              className={cn(
                "press h-8 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
                category === o.value ? "bg-foreground text-background" : "bg-secondary text-foreground hover:bg-secondary/80"
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {discoverList.length === 0 ? (
        <p className="px-4 pb-1 text-[15px] text-muted-foreground">
          {category === "all" ? "You're in every group so far." : `No ${categoryLabel(category)?.toLowerCase()} groups yet.`}{" "}
          <button type="button" onClick={startCreate} className="font-medium text-foreground underline underline-offset-2">Start one</button>
        </p>
      ) : (
        <div className="feed-row-track scrollbar-hide">
          {discoverList.slice(0, 12).map((g) => (
            <div key={g.id} className="feed-tile w-[160px] flex-shrink-0 snap-start">
              <button type="button" onClick={() => navigate(`/groups/${g.id}`)} className="block w-full" aria-label={g.name}>
                {g.image_url ? (
                  <img src={g.image_url} alt="" loading="lazy" className="h-[92px] w-full object-cover" />
                ) : (
                  <div className="flex h-[92px] items-center justify-center bg-secondary font-display text-2xl font-medium">{groupInitials(g.name)}</div>
                )}
              </button>
              <div className="p-2.5">
                <button type="button" onClick={() => navigate(`/groups/${g.id}`)} className="line-clamp-2 min-h-[2.5em] text-left text-[14px] font-semibold leading-tight hover:underline">{g.name}</button>
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                  {g.is_private ? <Lock className="h-3 w-3 shrink-0" /> : <Globe className="h-3 w-3 shrink-0" />}
                  {g.member_count !== undefined ? `${g.member_count.toLocaleString()} ${g.member_count === 1 ? "member" : "members"}` : g.is_private ? "Private" : "Public"}
                </p>
                <div className="mt-2">{joinControl(g, true)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const canNext = step === 1 ? !!formData.name.trim() : true;

  return (
    <div className="content-fade min-h-screen bg-background">
      <Navigation currentUserId={currentUserId || undefined} />

      <PullToRefresh onRefresh={async () => { await loadGroups(); setHubKey((k) => k + 1); }}>
      <div className="page-flush mx-auto max-w-2xl space-y-2 px-0 pb-6 sm:space-y-3 sm:px-4 sm:py-6">
        <PageHeader
          back
          title="Groups"
          actions={<HeaderAction icon={Plus} label="Start a group" primary onClick={startCreate} />}
        >
          <PageSearch value={searchQuery} onChange={setSearchQuery} placeholder="Search groups" />
        </PageHeader>

        {communityInvites.length > 0 && (
          <GroupInviteCards
            invites={communityInvites}
            onAnswered={(groupId, accepted) => { void reloadInvites(); if (accepted) navigate(`/groups/${groupId}`); }}
          />
        )}

        {loadFailed && groups.length === 0 ? (
          <LoadErrorCard what="groups" onRetry={() => loadGroups()} />
        ) : searchQuery.trim() ? (
          <section className="feed-section feed-row py-2" aria-label="Search results">
            <p className="px-4 pb-1 pt-1 text-[13px] text-muted-foreground">
              {filteredGroups.length} {filteredGroups.length === 1 ? "group" : "groups"} for "{searchQuery.trim()}"
            </p>
            {filteredGroups.length === 0 ? (
              <EmptyState
                emoji="search"
                title="No groups found"
                text="Try another word, or start the group yourself."
                action={<Button onClick={startCreate} className="rounded-full px-5"><Plus className="mr-2 h-4 w-4" />Start a group</Button>}
              />
            ) : (
              filteredGroups.map(groupRow)
            )}
          </section>
        ) : currentUserId ? (
          <GroupsHub key={hubKey} groups={groups.filter((g) => g.is_member)} userId={currentUserId} onCreate={startCreate} discover={discover} />
        ) : null}
      </div>
      </PullToRefresh>

      {/* Start a group in three short steps: name and photo, who can join, then invite friends
          (on the new group's page, where the invite list opens by itself). */}
      <Dialog open={isCreating} onOpenChange={(open) => {
        setIsCreating(open);
        if (!open) {
          setGroupImage(null);
          setGroupImagePreview(null);
          setStep(1);
        }
      }}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
          <div className="flex items-center gap-2 px-5 pt-5">
            {[1, 2, 3].map((n) => (
              <span key={n} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", n <= step ? "bg-foreground" : "bg-secondary")} />
            ))}
          </div>
          <DialogHeader className="px-5 pb-1 pt-4 text-left">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Step {step} of 3</p>
            <DialogTitle className="font-display text-[24px] font-medium leading-tight">
              {step === 1 ? "Name your group" : "Who can join?"}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={(e) => { if (step === 1) { e.preventDefault(); if (canNext) setStep(2); return; } handleCreateGroup(e); }}>
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4 px-5 py-4"
            >
              {step === 1 ? (
                <>
                  <div className="flex items-center gap-4">
                    <input type="file" ref={fileInputRef} accept="image/*" onChange={handleImageSelect} className="hidden" aria-hidden="true" tabIndex={-1} />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label={groupImagePreview ? "Change group photo" : "Add group photo"}
                      className="press relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[22px] border border-dashed border-muted-foreground/40 bg-secondary/60 transition-colors hover:border-foreground/50"
                    >
                      {groupImagePreview ? (
                        <img src={groupImagePreview} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <ImagePlus className="h-7 w-7 text-muted-foreground" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <Label htmlFor="name">Group name</Label>
                      <Input
                        id="name"
                        autoFocus
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        placeholder="Lagos Runners"
                        maxLength={100}
                        className="h-11 rounded-xl text-[15px]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="description">What's it for? <span className="font-normal text-muted-foreground">(optional)</span></Label>
                    <Textarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder="Weekend long runs around the island."
                      className="min-h-[84px] rounded-xl text-[15px]"
                    />
                  </div>
                </>
              ) : features.groupsV2 ? (
                <GroupSettingsFields
                  category={formData.category}
                  isPrivate={formData.isPrivate}
                  onChange={(next) => setFormData({ ...formData, ...next })}
                />
              ) : (
                <p className="text-[15px] text-muted-foreground">Anyone on Ember can find and join it. You can invite friends next.</p>
              )}
            </motion.div>

            <div className="flex items-center justify-between gap-2 border-t border-border/70 px-5 py-3.5">
              <Button
                type="button"
                variant="ghost"
                className="rounded-full px-4"
                onClick={() => (step === 1 ? setIsCreating(false) : setStep(1))}
                disabled={isUploading}
              >
                {step === 1 ? "Cancel" : "Back"}
              </Button>
              <Button type="submit" className="rounded-full px-5" disabled={isUploading || !canNext}>
                {isUploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {step === 1 ? "Next" : "Create and invite friends"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Groups;
