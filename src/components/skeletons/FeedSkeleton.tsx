import { Skeleton } from "@/components/ui/skeleton";

/** One post: name and time, two lines of text, a full-width photo, the heart / comment / share row. */
export const PostSkeleton = ({ photo = true }: { photo?: boolean }) => (
  <div className="feed-section overflow-hidden rounded-2xl border border-border bg-card">
    <div className="flex items-center gap-3 px-4 pb-3 pt-3.5 sm:px-5 sm:pt-4">
      <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3.5 w-32 rounded-full" />
        <Skeleton className="h-3 w-14 rounded-full" />
      </div>
    </div>
    <div className="space-y-2.5 px-4 pb-3 sm:px-5">
      <Skeleton className="h-4 w-11/12 rounded-full" />
      <Skeleton className="h-4 w-3/5 rounded-full" />
    </div>
    {photo && <Skeleton className="mx-3 aspect-[4/3] rounded-[14px] sm:mx-2.5" />}
    <div className="flex items-center gap-6 px-4 py-3.5 sm:px-5">
      <Skeleton className="h-[22px] w-[22px] rounded-full" />
      <Skeleton className="h-[22px] w-[22px] rounded-full" />
      <Skeleton className="h-[22px] w-[22px] rounded-full" />
      <Skeleton className="ml-auto h-[22px] w-[22px] rounded-full" />
    </div>
    <div className="flex items-center gap-2.5 px-4 pb-4 sm:px-5">
      <Skeleton className="h-6 w-6 rounded-full" />
      <Skeleton className="h-3 w-28 rounded-full" />
    </div>
  </div>
);

/**
 * Same layout as Home (under the app's header): the stories row, the "What's on your mind?"
 * row, then posts, so nothing jumps when the feed arrives.
 */
const FeedSkeleton = () => (
  <div className="max-w-[1400px] mx-auto px-0 sm:px-4 lg:px-6 pt-0 pb-4 sm:py-6" aria-busy="true" aria-label="Loading feed">
    <div className="feed-flush w-full max-w-[680px] mx-auto space-y-5 max-sm:space-y-2">
      <div className="flex gap-3.5 overflow-hidden px-3 py-2 sm:px-1" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex w-[66px] shrink-0 flex-col items-center gap-1.5">
            <Skeleton className="h-[62px] w-[62px] rounded-full" />
            <Skeleton className="h-2.5 w-11 rounded-full" />
          </div>
        ))}
      </div>
      <div className="feed-section flex items-center gap-3 rounded-2xl border border-border bg-card p-3 px-4 sm:p-4">
        <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
        <span className="flex h-10 min-w-0 flex-1 items-center truncate rounded-full bg-secondary px-4 text-[15px] text-muted-foreground" aria-hidden="true">What's on your mind?</span>
        {/* Photo and video, as on the real row. */}
        <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
        <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
      </div>
      <PostSkeleton photo={false} />
      <PostSkeleton />
    </div>
  </div>
);

export default FeedSkeleton;
