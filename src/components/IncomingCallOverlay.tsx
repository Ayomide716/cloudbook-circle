import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Phone, PhoneOff, Video } from "@/components/icons";
import DarkStatusBar from "@/components/DarkStatusBar";

interface IncomingCallOverlayProps {
  callerName: string;
  callerAvatar?: string | null;
  isVoiceOnly?: boolean;
  onAccept: () => void;
  onReject: () => void;
}

const IncomingCallOverlay = ({
  callerName,
  callerAvatar,
  isVoiceOnly = false,
  onAccept,
  onReject,
}: IncomingCallOverlayProps) => {
  return (
    <div role="alertdialog" aria-label={`Incoming ${isVoiceOnly ? "voice" : "video"} call from ${callerName}`} className="fixed inset-0 z-[60] flex flex-col items-center overflow-hidden bg-[#17130F] px-6 text-white animate-in fade-in-0 duration-300">
      <DarkStatusBar />
      {/* Their photo, blown up and blurred behind everything. */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {callerAvatar && <img src={callerAvatar} alt="" className="call-backdrop absolute inset-0 h-full w-full scale-125 object-cover opacity-55 blur-3xl saturate-[1.2]" />}
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_30%,rgb(201_100_66/0.25),transparent_60%),linear-gradient(to_bottom,rgb(23_19_15/0.3),rgb(23_19_15/0.92))]" />
      </div>

      <div className="relative flex flex-1 flex-col items-center pt-[calc(env(safe-area-inset-top)+16vh)] text-center">
        <p className="call-avatar-in flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-[0.14em] text-white/60">
          {isVoiceOnly ? <Phone className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
          Ember {isVoiceOnly ? "voice" : "video"} call
        </p>
        <div className="call-avatar-in relative mt-8">
          {[0, 1, 2].map((i) => (
            <span key={i} aria-hidden="true" className="call-ring absolute inset-0 rounded-full border border-white/30" style={{ animationDelay: `${i * 800}ms` }} />
          ))}
          <Avatar className="relative h-36 w-36 ring-1 ring-white/20 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.7)]">
            <AvatarImage src={callerAvatar || undefined} className="object-cover" />
            <AvatarFallback className="text-4xl bg-primary/30 text-white">
              {callerName?.[0]?.toUpperCase() || "U"}
            </AvatarFallback>
          </Avatar>
        </div>
        <p className="call-avatar-in mt-7 max-w-full break-words font-display text-[34px] font-medium leading-tight">{callerName}</p>
        <p className="call-avatar-in mt-1.5 text-[15px] text-white/65">is calling you…</p>
      </div>

      {/* Decline and accept, with the accept button gently bobbing to draw the eye. */}
      <div className="call-controls-in relative flex w-full max-w-xs items-start justify-between pb-[calc(env(safe-area-inset-bottom)+3rem)]">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-[#D9483B] shadow-[0_12px_32px_-8px_rgb(217_72_59/0.7)] transition-transform active:scale-90"
            onClick={onReject}
            aria-label="Decline call"
          >
            <PhoneOff className="h-7 w-7 text-white" />
          </button>
          <span className="text-[13px] font-medium text-white/75">Decline</span>
        </div>
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            className="call-accept flex h-[70px] w-[70px] items-center justify-center rounded-full bg-[#3E9B5A] shadow-[0_12px_32px_-8px_rgb(62_155_90/0.75)] transition-transform active:scale-90"
            onClick={onAccept}
            aria-label="Accept call"
          >
            {isVoiceOnly ? <Phone className="h-7 w-7 text-white" /> : <Video className="h-7 w-7 text-white" />}
          </button>
          <span className="text-[13px] font-medium text-white/75">Accept</span>
        </div>
      </div>
    </div>
  );
};

export default IncomingCallOverlay;
