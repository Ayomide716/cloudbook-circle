import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { RowSkeleton, StaticChips, StaticSearch } from "./parts";

/** Same layout as the Friends page: title, search, the tab row, then people. */
const FriendsSkeleton = () => (
  <div className="page-flush max-w-[1000px] mx-auto px-0 sm:px-4 pb-6 sm:py-6" aria-busy="true" aria-label="Loading friends">
    <PageHeader title="Friends" className="sm:mb-4">
      <StaticSearch placeholder="Search people" />
    </PageHeader>
    {/* The real chips, so nothing changes when the page arrives. */}
    <div className="mb-2 px-4 sm:mb-4 sm:px-0"><StaticChips labels={["Requests", "Suggestions", "All friends", "Their posts"]} /></div>
    <div className="feed-section bg-card divide-y divide-border sm:rounded-xl sm:border">
      {[[45, 30], [38, 25], [52, 28], [40, 32], [48, 26], [36, 30]].map((lines, i) => (
        <RowSkeleton key={i} lines={lines} avatar="h-14 w-14" right={<Skeleton className="h-9 w-20 rounded-lg" />} />
      ))}
    </div>
  </div>
);

export default FriendsSkeleton;
