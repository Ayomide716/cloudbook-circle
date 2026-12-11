import { useMemo, useState } from "react";
import GroupInitials from "@/components/groups/GroupInitials";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { BellOff, ExternalLink, Image as ImageIcon, ImagePlus, LogOut, Pencil, Star, MoreVertical, Phone, Search, ShieldCheck, ShieldOff, UserMinus, UserPlus, Video } from "@/components/icons";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActionMenu, ActionMenuContent, ActionMenuItem, ActionMenuTrigger } from "@/components/ui/action-menu";
import ConfirmDialog from "@/components/ConfirmDialog";
import AddGroupMembersDialog from "@/components/AddGroupMembersDialog";
import EditGroupModal from "@/components/EditGroupModal";
import { Switch } from "@/components/ui/switch";
import type { GroupInfo } from "@/lib/group-chats";
import { cn, friendlyError } from "@/lib/utils";
import { AnimatePresence, m as motion } from "framer-motion";
import { InfoActions, InfoHero, InfoRow, InfoSection, InfoShell, MediaStrip } from "@/components/chat/InfoParts";
import { cancelDelete, deleteLater } from "@/lib/pending-deletes";
import { ToastAction } from "@/components/ui/toast";

export interface GroupMember {
  id: string;
  role: string;
  full_name: string | null;
  avatar_url: string | null;
}

interface GroupInfoPanelProps {
  group: GroupInfo;
  members: GroupMember[];
  currentUserId: string;
  onClose: () => void;
  onChanged: () => void;
  onCall: (voiceOnly: boolean) => void;
  onLeft: () => void;
  muted?: boolean;
  onToggleMute?: () => void;
  onGroupUpdated?: () => void;
  /** Opens the group's media, links and voice notes, or its starred messages. */
  onOpenGallery?: (tab: "media" | "starred") => void;
  /** Your own photo behind this chat. */
  onWallpaper?: () => void;
}

const managementError = (error: { message: string }) =>
  /Could not find the function|function .*group_/i.test(error.message) ? "This needs the latest database update." : error.message;

/** The group's info, as on WhatsApp: picture, name, members (admins marked) and the actions. */
const GroupInfoPanel = ({ group, members, currentUserId, onClose, onChanged, onCall, onLeft, muted = false, onToggleMute, onGroupUpdated, onOpenGallery, onWallpaper }: GroupInfoPanelProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "remove"; member: GroupMember } | { kind: "leave" } | null>(null);

  const me = members.find((m) => m.id === currentUserId);
  const isAdmin = me?.role === "admin";
  const isCreator = group.created_by === currentUserId;
  const creator = members.find((m) => m.id === group.created_by);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members.filter((m) => !q || (m.full_name ?? "").toLowerCase().includes(q));
  }, [members, query]);

  const removeMember = async (member: GroupMember) => {
    const { error } = await supabase.rpc("remove_group_member", { _group: group.id, _user: member.id });
    if (error) return toast({ title: "Couldn't remove them", description: managementError(error), variant: "destructive" });
    toast({ title: `${member.full_name || "They"} removed` });
    onChanged();
  };

  const changeRole = async (member: GroupMember, role: "admin" | "member") => {
    const { error } = await supabase.rpc("set_group_member_role", { _group: group.id, _user: member.id, _role: role });
    if (error) return toast({ title: "Couldn't change their role", description: managementError(error), variant: "destructive" });
    onChanged();
  };

  // Undo for 5 seconds: you only really leave after that (or at once if the app is closed).
  const leave = async () => {
    const key = `leave-group:${group.id}`;
    deleteLater(key, 5000, {
      run: async () => {
        const { error } = await supabase.from("group_members").delete().eq("group_id", group.id).eq("user_id", currentUserId);
        if (error) toast({ title: "Couldn't leave the group", description: friendlyError(error), variant: "destructive" });
      },
    });
    toast({
      title: `You left ${group.name}`,
      duration: 5000,
      action: (
        <ToastAction altText="Undo leave group" onClick={() => { cancelDelete(key); navigate(`/messages?group=${group.id}`); }}>
          Undo
        </ToastAction>
      ),
    });
    onLeft();
  };

  const memberLabel = `${members.length} ${members.length === 1 ? "member" : "members"}`;
  return (
    <InfoShell
      title={group.name}
      onClose={onClose}
      label={`${group.name}, group info`}
      headerRight={
        // Every group has a page too (posts, members, events), group chats included.
        <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full [&_svg]:size-5" aria-label="Open the group's page" title="Open the group's page" onClick={() => navigate(`/groups/${group.id}`)}>
          <ExternalLink />
        </Button>
      }
    >
      <InfoHero
        photo={
          <Avatar className="h-28 w-28">
            <AvatarImage src={group.image_url || undefined} className="object-cover" />
            <AvatarFallback><GroupInitials id={group.id} name={group.name} className="text-4xl" /></AvatarFallback>
          </Avatar>
        }
        title={
          <>
            <h2 className="min-w-0 break-words font-display text-[26px] font-medium leading-tight">{group.name}</h2>
            {(isAdmin || isCreator) && (
              <Button variant="ghost" size="icon" className="h-9 w-9 flex-shrink-0 rounded-full text-muted-foreground" aria-label="Edit group name, description and picture" title="Edit group" onClick={() => setShowEdit(true)}>
                <Pencil className="h-4 w-4" />
              </Button>
            )}
          </>
        }
        subtitle={`Group · ${memberLabel}`}
      />

      <InfoActions
        items={[
          { icon: Phone, label: "Voice", onClick: () => onCall(true) },
          { icon: Video, label: "Video", onClick: () => onCall(false) },
          { icon: UserPlus, label: "Add", onClick: () => setShowAdd(true) },
          { icon: Search, label: "Search", onClick: () => setSearching(true) },
        ]}
      />

      {(group.description || creator) && (
        <InfoSection>
          <div className="px-4 py-3.5">
            {group.description && <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{group.description}</p>}
            <p className={cn("text-[13px] text-muted-foreground", group.description && "mt-2")}>
              Created by {creator?.id === currentUserId ? "you" : creator?.full_name || "someone"}, {format(new Date(group.created_at), "d MMM yyyy")}
            </p>
          </div>
        </InfoSection>
      )}

      {onOpenGallery && (
        <InfoSection title="Shared in this group" delay={0.03}>
          <InfoRow icon={ImageIcon} label="Media, links and voice" onClick={() => onOpenGallery("media")} />
          <MediaStrip scope={{ kind: "group", groupId: group.id }} onOpen={() => onOpenGallery("media")} />
          <InfoRow icon={Star} label="Starred messages" onClick={() => onOpenGallery("starred")} />
        </InfoSection>
      )}

      {(onToggleMute || onWallpaper) && (
        <InfoSection title="This chat" delay={0.06}>
          {onToggleMute && (
            <InfoRow
              as="label"
              icon={BellOff}
              label="Mute notifications"
              hint="No sound for new messages in this group"
              right={<Switch checked={muted} onCheckedChange={() => onToggleMute()} aria-label="Mute notifications" />}
            />
          )}
          {onWallpaper && <InfoRow icon={ImagePlus} label="Wallpaper" onClick={onWallpaper} />}
        </InfoSection>
      )}

      {/* Members */}
      <InfoSection
        delay={0.09}
        title={
          <span className="flex items-center justify-between">
            {memberLabel}
            <button type="button" className="press -my-1 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary" aria-label="Search members" onClick={() => setSearching((v) => !v)}>
              <Search className="h-[18px] w-[18px]" />
            </button>
          </span>
        }
      >
        <AnimatePresence initial={false}>
          {searching && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
              <div className="p-2.5">
                <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search members" aria-label="Search members" className="h-10 rounded-full bg-secondary border-0" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <button type="button" onClick={() => setShowAdd(true)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-secondary/60">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground"><UserPlus className="h-5 w-5" /></span>
          <span className="text-[15px] font-medium">Add people</span>
        </button>
        {shown.map((m) => {
          const you = m.id === currentUserId;
          const canManage = isAdmin && !you && m.id !== group.created_by && (m.role !== "admin" || isCreator);
          return (
            <div key={m.id} className="flex items-center gap-3 px-3.5 py-2">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => navigate(`/profile/${m.id}`)}>
                <Avatar className="h-10 w-10">
                  <AvatarImage src={m.avatar_url || undefined} />
                  <AvatarFallback>{m.full_name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 truncate text-[15px] font-medium">{you ? "You" : m.full_name || "Anonymous"}</span>
              </button>
              {m.role === "admin" && (
                <span className="flex-shrink-0 rounded-full bg-primary/12 px-2.5 py-0.5 text-xs font-semibold text-primary">{m.id === group.created_by ? "Creator" : "Admin"}</span>
              )}
              {m.role === "moderator" && (
                <span className="flex-shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Moderator</span>
              )}
              {canManage && (
                <ActionMenu>
                  <ActionMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-9 w-9 flex-shrink-0 rounded-full" aria-label={`Manage ${m.full_name || "member"}`}>
                      <MoreVertical className="h-5 w-5" />
                    </Button>
                  </ActionMenuTrigger>
                  <ActionMenuContent align="end" title={m.full_name || "Member"}>
                    {m.role === "admin" ? (
                      <ActionMenuItem onSelect={() => changeRole(m, "member")}><ShieldOff className="h-4 w-4 mr-2" /> Dismiss as admin</ActionMenuItem>
                    ) : (
                      <ActionMenuItem onSelect={() => changeRole(m, "admin")}><ShieldCheck className="h-4 w-4 mr-2" /> Make group admin</ActionMenuItem>
                    )}
                    <ActionMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirm({ kind: "remove", member: m })}>
                      <UserMinus className="h-4 w-4 mr-2" /> Remove {m.full_name?.split(" ")[0] || "them"}
                    </ActionMenuItem>
                  </ActionMenuContent>
                </ActionMenu>
              )}
            </div>
          );
        })}
      </InfoSection>

      <InfoSection delay={0.12}>
        <InfoRow icon={LogOut} label="Exit group" danger onClick={() => setConfirm({ kind: "leave" })} />
      </InfoSection>

      <AddGroupMembersDialog
        open={showAdd}
        onOpenChange={setShowAdd}
        groupId={group.id}
        groupName={group.name}
        currentUserId={currentUserId}
        memberIds={members.map((m) => m.id)}
        onAdded={onChanged}
      />
      {showEdit && (
        <EditGroupModal
          group={group}
          open={showEdit}
          onOpenChange={setShowEdit}
          onGroupUpdated={() => onGroupUpdated?.()}
        />
      )}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.kind === "remove" ? `Remove ${confirm.member.full_name || "this person"}?` : `Exit ${group.name}?`}
        description={confirm?.kind === "remove" ? "They'll lose access to the chat, posts and voice rooms." : "You'll stop getting this group's messages. You can join again later."}
        confirmLabel={confirm?.kind === "remove" ? "Remove" : "Exit"}
        onConfirm={() => {
          if (confirm?.kind === "remove") void removeMember(confirm.member);
          else void leave();
          setConfirm(null);
        }}
      />
    </InfoShell>
  );
};

export default GroupInfoPanel;
