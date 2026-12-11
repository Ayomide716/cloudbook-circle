import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** The name in the display font, lowercase, with a clay full stop: "ember." */
const Wordmark = ({ className }: { className?: string }) => (
  <span className={cn("font-display font-medium leading-none tracking-[-0.02em] text-foreground", className)}>
    {APP_NAME.toLowerCase()}
    <span className="text-brand">.</span>
  </span>
);

export default Wordmark;
