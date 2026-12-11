import { useNavigate } from "react-router-dom";
import { BellOff, Image as ImageIcon, ImagePlus, Lock, LockOpen, Phone, Search, Settings, Star, User, Video } from "@/components/icons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import OnlineStatusIndicator from "@/components/OnlineStatusIndicator";
import { InfoActions, InfoHero, InfoRow, InfoSection, InfoShell, MediaStrip } from "./InfoParts";

interface ContactInfoPanelProps {
  person: { id: string; full_name: string | null; avatar_url: string | null };
  currentUserId: string;
  isSelfChat?: boolean;
  onClose: () => void;
  onCall: (voiceOnly: boolean) => void;
  onSearch: () => void;
  onOpenGallery: (tab: "media" | "starred") => void;
  onWallpaper: () => void;
  onSettings: () => void;
  muted: boolean;
  onToggleMute: () => void;
  locked?: boolean;
  onToggleLock?: () => void;
}

/** A person's page inside a chat, as on WhatsApp: big photo, quick actions, shared media, settings. */
const ContactInfoPanel = ({
  person, currentUserId, isSelfChat, onClose, onCall, onSearch, onOpenGallery, onWallpaper, onSettings, muted, onToggleMute, locked, onToggleLock,
}: ContactInfoPanelProps) => {
  const navigate = useNavigate();
  const name = person.full_name || "Anonymous";
  const first = name.split(" ")[0];

  return (
    <InfoShell title={name} onClose={onClose} label={`${name}, contact info`}>
      <InfoHero
        photo={
          <Avatar className="h-28 w-28">
            <AvatarImage src={person.avatar_url || undefined} className="object-cover" />
            <AvatarFallback className="text-4xl">{name[0]?.toUpperCase()}</AvatarFallback>
          </Avatar>
        }
        title={<h2 className="min-w-0 break-words font-display text-[26px] font-medium leading-tight">{isSelfChat ? `${name} (you)` : name}</h2>}
        subtitle={isSelfChat ? "Message yourself" : <OnlineStatusIndicator userId={person.id} showText currentUserId={currentUserId} />}
      />

      <InfoActions
        items={[
          ...(!isSelfChat ? [
            { icon: Phone, label: "Voice", onClick: () => onCall(true) },
            { icon: Video, label: "Video", onClick: () => onCall(false) },
          ] : []),
          { icon: Search, label: "Search", onClick: onSearch },
          { icon: User, label: "Profile", onClick: () => navigate(`/profile/${person.id}`) },
        ]}
      />

      <InfoSection title="Shared in this chat">
        <InfoRow icon={ImageIcon} label="Media, links and voice" onClick={() => onOpenGallery("media")} />
        <MediaStrip scope={{ kind: "dm", me: currentUserId, other: person.id }} onOpen={() => onOpenGallery("media")} />
        <InfoRow icon={Star} label="Starred messages" onClick={() => onOpenGallery("starred")} />
      </InfoSection>

      <InfoSection title="This chat" delay={0.05}>
        {!isSelfChat && (
          <InfoRow
            as="label"
            icon={BellOff}
            label="Mute notifications"
            hint={muted ? `You won't hear new messages from ${first}` : undefined}
            right={<Switch checked={muted} onCheckedChange={() => onToggleMute()} aria-label="Mute notifications" />}
          />
        )}
        <InfoRow icon={ImagePlus} label="Wallpaper" onClick={onWallpaper} />
        <InfoRow icon={Settings} label="Chat settings" hint="Theme and disappearing messages" onClick={onSettings} />
        {onToggleLock && (
          <InfoRow icon={locked ? LockOpen : Lock} label={locked ? "Unlock chat" : "Lock chat"} hint={locked ? undefined : "Hide it behind a password"} onClick={onToggleLock} />
        )}
      </InfoSection>
    </InfoShell>
  );
};

export default ContactInfoPanel;
