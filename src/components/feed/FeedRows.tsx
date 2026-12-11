import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { Check, History, Loader2, Play, Users } from "@/components/icons";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/utils";

/** Rows that break up the feed, as Facebook's do: Reels, groups to join, and memories. */

const RowShell = ({ title, link, linkLabel = "See all", children, label }: { title: string; link: string; linkLabel?: string; children: React.ReactNode; label: string }) => (
  <section className="feed-section feed-row" aria-label={label}>
    <div className="feed-row-head">
      <h2 className="feed-row-title">{title}</h2>
      <Link to={link} className="feed-row-link">{linkLabel}</Link>
    </div>
    <div className="feed-row-track scrollbar-hide">{children}</div>
  </section>
);

interface ReelThumb {
  id: string;
  video_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  views_count: number | null;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
}

/** "Reels": the newest reels as tall thumbnails; tapping one opens it in Reels. */
export const ReelsRow = () => {
  const navigate = useNavigate();
  const [reels, setReels] = useState<ReelThumb[]>([]);
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("reels")
      .select("id, video_url, thumbnail_url, caption, views_count, profiles (full_name, avatar_url)")
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => { if (!cancelled) setReels((data as unknown as ReelThumb[]) ?? []); });
    return () => { cancelled = true; };
  }, []);
  if (reels.length === 0) return null;
  return (
    <RowShell title="Reels" link="/reels" label="Reels">
      {reels.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => navigate(`/reels/${r.id}`)}
          className="press relative h-[200px] w-[118px] flex-shrink-0 snap-start overflow-hidden rounded-[14px] bg-black text-left"
          aria-label={`Reel by ${r.profiles?.full_name || "someone"}`}
        >
          {r.thumbnail_url ? (
            <img src={r.thumbnail_url} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            // No thumbnail saved: the video's first frame.
            <video src={`${r.video_url}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          )}
          <span className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/75" />
          <span className="glass-chip absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-white">
            <Play className="h-3.5 w-3.5 fill-white" />
          </span>
          <span className="absolute inset-x-2 bottom-2 line-clamp-2 text-xs font-semibold leading-tight text-white drop-shadow">
            {r.caption || r.profiles?.full_name || "Reel"}
          </span>
        </button>
      ))}
    </RowShell>
  );
};

interface GroupSuggestion {
  id: string;
  name: string;
  image_url: string | null;
  members: number | null;
}

/** "Groups you might like": community groups you're not in, with Join. */
/** `prefer`: group categories to show first (the welcome's interests). */
export const GroupsRow = ({ currentUserId, prefer = [] }: { currentUserId: string; prefer?: string[] }) => {
  const { toast } = useToast();
  const [groups, setGroups] = useState<GroupSuggestion[]>([]);
  const [joined, setJoined] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ data: all }, { data: mine }] = await Promise.all([
        supabase.from("groups").select("*").order("created_at", { ascending: false }).limit(40),
        supabase.from("group_members").select("group_id").eq("user_id", currentUserId),
      ]);
      const mineIds = new Set((mine ?? []).map((m) => m.group_id));
      const rank = (g: { category?: string | null }) => (g.category && prefer.includes(g.category) ? 0 : 1);
      const options = (all ?? [])
        .filter((g) => !mineIds.has(g.id) && (g as { is_chat?: boolean }).is_chat !== true)
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, 10);
      if (!options.length) { if (!cancelled) setGroups([]); return; }
      const { data: counts } = await supabase.rpc("group_member_counts", { _group_ids: options.map((g) => g.id) });
      if (cancelled) return;
      setGroups(options.map((g) => ({
        id: g.id,
        name: g.name,
        image_url: g.image_url,
        members: counts ? Number(counts.find((c) => c.group_id === g.id)?.member_count ?? 0) : null,
      })));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sort when the picks change, not on every new array
  }, [currentUserId, prefer.join(",")]);

  // Shown as joined at once; put back if it fails.
  const join = async (g: GroupSuggestion) => {
    setJoined((s) => new Set(s).add(g.id));
    const { error } = await supabase.from("group_members").insert({ group_id: g.id, user_id: currentUserId, role: "member" });
    if (error) {
      setJoined((s) => { const next = new Set(s); next.delete(g.id); return next; });
      return toast({ title: "Couldn't join", description: friendlyError(error), variant: "destructive" });
    }
  };

  if (groups.length === 0) return null;
  return (
    <RowShell title="Groups you might like" link="/groups" label="Groups you might like">
      {groups.map((g) => (
        <div key={g.id} className="feed-tile w-[150px] flex-shrink-0 snap-start">
          <Link to={`/groups/${g.id}`} className="block" aria-label={g.name}>
            {g.image_url ? (
              <img src={g.image_url} alt="" loading="lazy" className="h-[90px] w-full object-cover" />
            ) : (
              <div className="flex h-[90px] items-center justify-center bg-secondary"><Users className="h-8 w-8 text-muted-foreground" /></div>
            )}
          </Link>
          <div className="p-2.5">
            <Link to={`/groups/${g.id}`} className="line-clamp-2 min-h-[2.5em] text-[14px] font-semibold leading-tight hover:underline">{g.name}</Link>
            {g.members !== null && <p className="mt-0.5 text-xs text-muted-foreground">{g.members} {g.members === 1 ? "member" : "members"}</p>}
            {joined.has(g.id) ? (
              <Button size="sm" variant="ghost" disabled className="mt-2 h-8 w-full rounded-full"><Check className="mr-1 h-4 w-4" /> Joined</Button>
            ) : (
              <Button size="sm" variant="secondary" className="mt-2 h-8 w-full rounded-full font-semibold" onClick={() => join(g)} aria-label={`Join ${g.name}`}>
                Join group
              </Button>
            )}
          </div>
        </div>
      ))}
    </RowShell>
  );
};

interface Memory {
  id: string;
  content: string;
  image_url: string | null;
  created_at: string;
}

/** "On this day": something you posted on today's date in an earlier year. */
export const OnThisDay = ({ currentUserId, name, avatarUrl }: { currentUserId: string; name: string | null; avatarUrl: string | null }) => {
  const [memory, setMemory] = useState<Memory | null>(null);
  useEffect(() => {
    let cancelled = false;
    const dismissedKey = `cloudbook_memory_seen_${format(new Date(), "yyyy-MM-dd")}`;
    try { if (localStorage.getItem(dismissedKey)) return; } catch { /* fine */ }
    (async () => {
      // Ask only for today's date (your local day) in each of the last ten years: one small
      // request that returns at most one post, instead of downloading hundreds to search here.
      const days = Array.from({ length: 10 }, (_, i) => {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        start.setFullYear(start.getFullYear() - (i + 1));
        const end = new Date(start);
        end.setDate(end.getDate() + 1);
        return `and(created_at.gte.${start.toISOString()},created_at.lt.${end.toISOString()})`;
      });
      const { data } = await supabase
        .from("posts")
        .select("id, content, image_url, created_at")
        .eq("user_id", currentUserId)
        .or(days.join(","))
        .order("created_at", { ascending: false })
        .limit(1);
      const match = data?.[0];
      if (!cancelled) setMemory(match?.created_at ? { ...match, created_at: match.created_at } : null);
    })();
    return () => { cancelled = true; };
  }, [currentUserId]);

  if (!memory) return null;
  const years = new Date().getFullYear() - new Date(memory.created_at).getFullYear();
  const dismiss = () => {
    try { localStorage.setItem(`cloudbook_memory_seen_${format(new Date(), "yyyy-MM-dd")}`, "1"); } catch { /* fine */ }
    setMemory(null);
  };
  return (
    <section className="feed-section feed-row" aria-label="On this day">
      <div className="flex items-center gap-2 px-4">
        <History className="h-5 w-5 text-foreground" />
        <h2 className="feed-row-title flex-1">On this day</h2>
        <button type="button" onClick={dismiss} className="-my-2 -mr-2 h-10 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">Not now</button>
      </div>
      <Link to={`/post/${memory.id}`} className="block px-4 pt-2">
        <p className="text-sm text-muted-foreground">{years} {years === 1 ? "year" : "years"} ago today, you shared:</p>
        <div className="feed-tile mt-2 flex gap-3 p-3">
          <Avatar className="h-9 w-9">
            <AvatarImage src={avatarUrl || undefined} />
            <AvatarFallback>{name?.[0]?.toUpperCase() || "U"}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{format(new Date(memory.created_at), "d MMMM yyyy")}</p>
            <p className="line-clamp-3 text-[14px]">{memory.content}</p>
          </div>
          {memory.image_url && <img loading="lazy" decoding="async" src={memory.image_url} alt="" className="h-16 w-16 flex-shrink-0 rounded-lg object-cover" />}
        </div>
      </Link>
    </section>
  );
};
