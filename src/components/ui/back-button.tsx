import { ChevronLeft } from "@/components/icons";
import { cn } from "@/lib/utils";

interface BackButtonProps {
  onClick: () => void;
  label?: string;
  /** "glass" over photos and video (profile cover, reels); "plain" on the page. */
  tone?: "plain" | "glass";
  className?: string;
}

/**
 * The one back button: a small circle with a hairline outline and a chevron, the same on every
 * screen, so "go back" always looks and sits the same way.
 */
const BackButton = ({ onClick, label = "Back", tone = "plain", className }: BackButtonProps) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    className={cn(
      "press flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors duration-150",
      tone === "glass"
        ? "border-white/25 bg-black/30 text-white backdrop-blur-md hover:bg-black/40"
        : "border-border bg-card/80 text-foreground hover:bg-secondary",
      className
    )}
  >
    <ChevronLeft className="h-[19px] w-[19px] -translate-x-px" strokeWidth={2.2} />
  </button>
);

export default BackButton;
