import { ReactNode } from 'react';
import { usePullToRefresh } from '@/hooks/use-pull-to-refresh';
import { cn } from '@/lib/utils';
import { playSound } from '@/lib/sounds';
import { haptic } from '@/lib/haptics';

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  children: ReactNode;
  className?: string;
}


/**
 * Pull down at the top to refresh. The Clay dot from the "ember." wordmark follows your finger and
 * grows as you pull; once a ring appears, letting go refreshes and the dot breathes until the new
 * posts are in. The page eases back up afterwards.
 */
const PullToRefresh = ({ onRefresh, children, className }: PullToRefreshProps) => {
  const { containerRef, pullDistance, isRefreshing, pullProgress, dragging } = usePullToRefresh({
    // A small tick once the feed has refreshed, as on Facebook.
    onRefresh: async () => { haptic(); await onRefresh(); playSound("refresh"); },
  });
  const ease = dragging ? "none" : "transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease-out";
  const ready = pullProgress >= 1;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div
        className="pointer-events-none absolute inset-x-0 z-10 flex justify-center"
        style={{ top: -44, transform: `translateY(${pullDistance}px)`, opacity: Math.min(1, pullProgress * 1.4), transition: ease }}
        aria-hidden={!isRefreshing}
        role={isRefreshing ? "status" : undefined}
        aria-label={isRefreshing ? "Refreshing" : undefined}
      >
        {/* The dot from "ember." grows as you pull, gets a ring when letting go will refresh,
            and breathes while the new posts load. */}
        <span className="relative flex h-9 w-9 items-center justify-center">
          <span
            className={cn("absolute inset-0 rounded-full border-2 border-primary/35 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]", ready || isRefreshing ? "scale-100 opacity-100" : "scale-50 opacity-0", isRefreshing && "animate-ping-calm")}
          />
          <span
            className={cn("block rounded-full bg-primary", isRefreshing && "animate-breathe")}
            style={{
              width: 14, height: 14,
              transform: isRefreshing ? undefined : `scale(${0.3 + 0.7 * Math.min(1, pullProgress)})`,
              transition: dragging ? "none" : "transform 380ms cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
          />
          {ready && !isRefreshing && <span className="sr-only">Release to refresh</span>}
        </span>
      </div>

      <div style={{ transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : undefined, transition: ease }}>
        {children}
      </div>
    </div>
  );
};

export default PullToRefresh;
