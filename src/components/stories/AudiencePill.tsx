import { cn } from "@/lib/utils";
import type { StoryAudience } from "@/lib/story-audience";

interface AudiencePillProps {
  audience: StoryAudience;
  onChange: (next: StoryAudience) => void;
  /** "sheet" on the cream create sheet, "glass" over a coloured text story or photo. */
  tone?: "sheet" | "glass";
  className?: string;
}

/**
 * One small pill that says who sees the story. Tap it to switch between Friends and Close friends.
 * The same pill (and the same remembered choice) is used everywhere a story is made.
 */
const AudiencePill = ({ audience, onChange, tone = "sheet", className }: AudiencePillProps) => {
  const close = audience === "close_friends";
  return (
    <button
      type="button"
      onClick={() => onChange(close ? "everyone" : "close_friends")}
      aria-label={`Who can see it: ${close ? "Close friends" : "Friends"}. Tap to change`}
      className={cn(
        "press inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors",
        tone === "glass" ? "bg-black/25 text-white backdrop-blur-md" : "bg-secondary text-foreground",
        className
      )}
    >
      <span
        className={cn("h-2 w-2 rounded-full transition-colors", close ? "bg-green-500" : tone === "glass" ? "bg-white/70" : "bg-foreground/40")}
        aria-hidden="true"
      />
      {close ? "Close friends" : "Friends"}
    </button>
  );
};

export default AudiencePill;
