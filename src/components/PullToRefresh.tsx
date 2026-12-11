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

const RING = 2 * Math.PI * 9; // the indicator's circle (r = 9)

/**
 * Pull down at the top to refresh. A small paper disc follows your finger and its clay ring
 * draws itself in as you pull; once it's full, letting go refreshes and the ring turns slowly
 * until the new posts are in. The page eases back up afterwards.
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
        <span
          className="glass-dock flex h-9 w-9 items-center justify-center rounded-full"
          style={{ transform: `scale(${0.7 + 0.3 * pullProgress})`, transition: dragging ? "none" : "transform 300ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        >
          <svg viewBox="0 0 24 24" className={cn("h-[22px] w-[22px]", isRefreshing && "animate-spin-calm")}>
            <circle cx="12" cy="12" r="9" fill="none" stroke="hsl(var(--border))" strokeWidth="2.2" />
            <circle
              cx="12" cy="12" r="9" fill="none"
              stroke="hsl(var(--primary))" strokeWidth="2.2" strokeLinecap="round"
              strokeDasharray={RING}
              // While refreshing, a quarter arc turns; while pulling, the ring fills with the pull.
              strokeDashoffset={isRefreshing ? RING * 0.72 : RING * (1 - pullProgress)}
              transform="rotate(-90 12 12)"
              style={{ transition: "stroke-dashoffset 160ms linear" }}
            />
          </svg>
          {/* A tiny tap when the ring closes, so you know letting go will refresh. */}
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
