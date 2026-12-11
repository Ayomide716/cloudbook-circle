import { forwardRef, useEffect, useImperativeHandle, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface CallButtonProps {
  label: string;
  onClick: () => void;
  children: ReactNode;
  /** "off" shows a muted/disabled state, "on" a highlighted one. */
  tone?: "default" | "off" | "on" | "end";
  size?: "sm" | "md" | "lg";
  className?: string;
  /** A word under the button (Mute, Speaker…), for the full-screen call. */
  caption?: string;
}

const SIZES = { sm: "h-9 w-9 [&_svg]:h-4 [&_svg]:w-4", md: "h-[54px] w-[54px] [&_svg]:h-[22px] [&_svg]:w-[22px]", lg: "h-[64px] w-[64px] [&_svg]:h-7 [&_svg]:w-7" };
// Frosted glass by default; a paper-white button when something is off (as on iOS), clay when on.
const TONES = {
  default: "bg-white/[0.13] text-white ring-1 ring-inset ring-white/10 backdrop-blur-xl hover:bg-white/20",
  off: "bg-[#F6F1E8] text-[#1F1B16] hover:bg-white",
  on: "bg-primary text-primary-foreground hover:opacity-90",
  end: "bg-[#D9483B] text-white shadow-[0_10px_30px_-8px_rgb(217_72_59/0.7)] hover:bg-[#C73F33]",
};

/** Round call control with a label for screen readers and a tooltip for mouse users. */
export const CallButton = ({ label, onClick, children, tone = "default", size = "md", className, caption }: CallButtonProps) => {
  const button = (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={cn(
          "shrink-0 rounded-full flex items-center justify-center transition-[background-color,transform,color] duration-200 active:scale-[0.92] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
          SIZES[size],
          TONES[tone],
          className
        )}
      >
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
  );
  if (!caption) return button;
  return (
    <span className="flex w-[68px] flex-col items-center gap-1.5">
      {button}
      <span className="text-[12px] font-medium text-white/75" aria-hidden="true">{caption}</span>
    </span>
  );
};

interface StreamVideoProps {
  stream: MediaStream | null;
  mirror?: boolean;
  className?: string;
  "data-remote"?: boolean;
}

/** A <video> showing a MediaStream. Always muted: sound plays through StreamAudio. */
export const StreamVideo = forwardRef<HTMLVideoElement, StreamVideoProps>(({ stream, mirror, className, ...rest }, ref) => {
  const el = useRef<HTMLVideoElement>(null);
  useImperativeHandle(ref, () => el.current as HTMLVideoElement);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (stream) v.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={el}
      autoPlay
      playsInline
      muted
      className={cn(mirror && "-scale-x-100", className)}
      {...rest}
    />
  );
});
StreamVideo.displayName = "StreamVideo";

/** Plays a MediaStream's sound. Kept mounted for the whole call so audio never cuts out. */
export const StreamAudio = ({ stream, muted }: { stream: MediaStream | null; muted?: boolean }) => {
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    if (a.srcObject !== stream) a.srcObject = stream;
    if (stream) a.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    if (el.current) el.current.muted = !!muted;
  }, [muted]);
  return <audio ref={el} autoPlay className="hidden" />;
};
