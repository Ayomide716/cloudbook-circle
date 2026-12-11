import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNowStrict } from "date-fns";
import { m as motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import GroupInitials from "@/components/groups/GroupInitials";
import GroupPostCard, { type GroupPostView } from "@/components/groups/GroupPostCard";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { RowSkeleton } from "@/components/skeletons/parts";
import { groupVisits } from "@/lib/recent-groups";
import { useToast } from "@/hooks/use-toast";
import { features } from "@/lib/features";
import { friendlyError } from "@/lib/utils";
import { ChevronRight, Lock } from "@/components/icons";

interface HubGroup { id: string; name: string; image_url: string | null; member_count?: number; is_private?: boolean }

/** How many of your groups show before "See all". */
const FIRST = 5;

/**
 * The Groups page in one scroll: your groups first (a clay dot and "3 new posts" on the ones
 * with news, those first), then whatever `discover` holds, then the latest posts from all of
 * your groups.
 */
const GroupsHub = ({ groups, userId, onCreate, discover }: { groups: HubGroup[]; userId: string; onCreate: () => void; discover?: ReactNode }) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [posts, setPosts] = useState<GroupPostView[] | null>(null);
  // New posts per group from the server (groups, part 3); otherwise counted from this device's visits.
  const [serverNew, setServerNew] = useState<Map<string, number> | null>(null);
  const [showAll, setShowAll] = useState(false);
  const ids = groups.map((g) => g.id).join(",");

  useEffect(() => {
    if (!ids) { setPosts([]); return; }
    let cancelled = false;
    (async () => {
      const [{ data }, fresh] = await Promise.all([
        supabase
          .from("group_posts")
          .select("*")
          .in("group_id", ids.split(","))
          .order("created_at", { ascending: false })
          .limit(30),
        features.groupsV3 ? supabase.rpc("my_group_new_posts") : Promise.resolve({ data: null, error: null }),
      ]);
      const list = data ?? [];
      const authors = [...new Set(list.map((p) => p.user_id))];
      const { data: profs } = authors.length ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", authors) : { data: [] };
      if (cancelled) return;
      if (fresh.data && !fresh.error) setServerNew(new Map(fresh.data.map((r) => [r.group_id, Number(r.new_posts)])));
      const people = new Map((profs ?? []).map((p) => [p.id, p]));
      const byId = new Map(groups.map((g) => [g.id, g]));
      setPosts(list.map((p) => ({
        ...p,
        author: people.get(p.user_id) ?? { full_name: null, avatar_url: null },
        group: byId.has(p.group_id) ? { id: p.group_id, name: byId.get(p.group_id)!.name } : undefined,
      })));
    })();
    return () => { cancelled = true; };
    // groups only matters through ids (names are read when the posts arrive).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const deletePost = async (post: GroupPostView) => {
    const { error } = await supabase.from("group_posts").delete().eq("id", post.id);
    if (error) { toast({ title: "Couldn't delete post", description: friendlyError(error), variant: "destructive" }); return; }
    setPosts((list) => list?.filter((p) => p.id !== post.id) ?? null);
  };

  const visits = groupVisits();
  const newCount = (g: HubGroup) =>
    serverNew ? serverNew.get(g.id) ?? 0
      : (posts ?? []).filter((p) => p.group_id === g.id && p.user_id !== userId && Date.parse(p.created_at) > (visits[g.id] ?? 0)).length;
  const lastPost = (g: HubGroup) => (posts ?? []).find((p) => p.group_id === g.id)?.created_at;
  const ordered = [...groups].sort((a, b) => newCount(b) - newCount(a) || (visits[b.id] ?? 0) - (visits[a.id] ?? 0));
  const shown = showAll ? ordered : ordered.slice(0, FIRST);
  const withNews = ordered.filter((g) => newCount(g) > 0).length;

  return (
    <div className="space-y-2 sm:space-y-3">
      <section aria-label="Your groups" className="feed-section feed-row pb-1.5">
        <div className="feed-row-head pb-1.5">
          <h2 className="feed-row-title">Your groups</h2>
          {groups.length > 0 && (
            <span className="text-[13px] text-muted-foreground">
              {withNews > 0 ? `${withNews} with new posts` : `${groups.length} ${groups.length === 1 ? "group" : "groups"}`}
            </span>
          )}
        </div>
        {groups.length === 0 ? (
          <div className="px-4 pb-3 pt-1">
            <p className="text-[15px] text-muted-foreground">You're not in any groups yet. Join one below, or start your own for your church, estate or old school.</p>
            <Button size="sm" variant="secondary" className="mt-3 rounded-full px-4" onClick={onCreate}>Start a group</Button>
          </div>
        ) : (
          <>
            <ul className="list-rise">
              {shown.map((g, i) => {
                const n = newCount(g);
                const last = lastPost(g);
                return (
                  <motion.li
                    key={g.id}
                    initial={i < 8 ? { opacity: 0, y: 6 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: i * 0.035, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/groups/${g.id}`)}
                      className="press flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-secondary/50"
                    >
                      {g.image_url ? (
                        <img src={g.image_url} alt="" loading="lazy" className="h-[52px] w-[52px] shrink-0 rounded-[14px] object-cover" />
                      ) : (
                        <GroupInitials id={g.id} name={g.name} className="h-[52px] w-[52px] shrink-0 rounded-[14px] text-base" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className={`flex items-center gap-1 text-[15px] ${n > 0 ? "font-semibold" : "font-medium"}`}>
                          <span className="truncate">{g.name}</span>
                          {g.is_private && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Private" />}
                        </span>
                        <span className="block truncate text-[13px]">
                          {n > 0 ? (
                            <span className="font-medium text-primary">{n > 9 ? "9+" : n} new {n === 1 ? "post" : "posts"}</span>
                          ) : last ? (
                            <span className="text-muted-foreground">Last post {formatDistanceToNowStrict(new Date(last), { addSuffix: true })}</span>
                          ) : (
                            <span className="text-muted-foreground">{g.member_count !== undefined ? `${g.member_count.toLocaleString()} ${g.member_count === 1 ? "member" : "members"}` : "No posts yet"}</span>
                          )}
                        </span>
                      </span>
                      {n > 0 ? (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-label={`${n} new posts`} />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                      )}
                    </button>
                  </motion.li>
                );
              })}
            </ul>
            {ordered.length > FIRST && (
              <button type="button" onClick={() => setShowAll((s) => !s)} className="mx-4 mb-1.5 mt-1 text-[14px] font-medium text-muted-foreground hover:text-foreground">
                {showAll ? "Show fewer" : `See all ${ordered.length}`}
              </button>
            )}
          </>
        )}
      </section>

      {discover}

      {groups.length > 0 && (
        <>
          <h2 className="feed-row-title px-4 pb-1 pt-3 sm:px-1">From your groups</h2>
          {posts === null ? (
            <div className="feed-section bg-card sm:rounded-2xl">{[0, 1, 2].map((r) => <RowSkeleton key={r} />)}</div>
          ) : posts.length === 0 ? (
            <section className="feed-section feed-row">
              <EmptyState emoji="chat" title="It's quiet in your groups" text="Be the first to post: open a group and share something." />
            </section>
          ) : (
            posts.map((p) => <GroupPostCard key={p.id} post={p} currentUserId={userId} onDelete={deletePost} />)
          )}
        </>
      )}
    </div>
  );
};

export default GroupsHub;
