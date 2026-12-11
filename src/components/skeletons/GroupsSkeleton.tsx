import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { StaticAction, StaticSearch } from "./parts";

/** Same layout as the Groups page: title with +, search, your groups as rows, then Discover tiles. */
const GroupsSkeleton = () => (
  <div className="page-flush mx-auto max-w-2xl space-y-2 px-0 pb-6 sm:space-y-3 sm:px-4 sm:py-6" aria-busy="true" aria-label="Loading groups">
    <PageHeader title="Groups" actions={<StaticAction />}>
      <StaticSearch placeholder="Search groups" />
    </PageHeader>
    <div className="feed-section feed-row pb-2">
      <Skeleton className="mx-4 mb-3 h-5 w-28" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-2">
          <Skeleton className="h-[52px] w-[52px] rounded-[14px]" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
    <div className="feed-section feed-row">
      <Skeleton className="mx-4 mb-3 h-5 w-24" />
      <div className="flex gap-2.5 overflow-hidden px-4">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[190px] w-[160px] shrink-0 rounded-[14px]" />)}
      </div>
    </div>
  </div>
);

export default GroupsSkeleton;
