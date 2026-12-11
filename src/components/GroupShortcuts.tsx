import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import GroupInitials from "@/components/groups/GroupInitials";
import { groupVisits } from "@/lib/recent-groups";

interface ShortcutGroup { id: string; name: string; image_url: string | null }

/** "Your shortcuts": the groups you're in, the ones you open most first, as in Facebook's menu. */
const GroupShortcuts = ({ userId, compact = false }: { userId: string; compact?: boolean }) => {
  const navigate = useNavigate();
  const [groups, setGroups] = useState<ShortcutGroup[]>([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("group_members")
      .select("groups (id, name, image_url)")
      .eq("user_id", userId)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const visits = groupVisits();
        const list = (data as unknown as { groups: ShortcutGroup | null }[])
          .map((r) => r.groups)
          .filter((g): g is ShortcutGroup => !!g)
          .sort((a, b) => (visits[b.id] ?? 0) - (visits[a.id] ?? 0) || a.name.localeCompare(b.name));
        setGroups(list.slice(0, 8));
      });
    return () => { cancelled = true; };
  }, [userId]);

  if (groups.length === 0) return null;
  // The Menu's version: smaller rounded thumbnails and a quieter title, on the Menu's own card.
  const thumb = compact ? "h-12 w-12 rounded-xl" : "h-16 w-16 rounded-2xl";
  return (
    <section aria-label="Your shortcuts" className={compact ? "rounded-2xl bg-card py-2.5 dark:border dark:border-border" : "feed-section rounded-2xl border border-border bg-card py-3"}>
      <h2 className={compact ? "px-3.5 font-sans text-[13px] font-medium text-muted-foreground" : "px-4 text-[15px] font-semibold"}>{compact ? "Your groups" : "Your shortcuts"}</h2>
      <div className={compact ? "mt-2 flex gap-2.5 overflow-x-auto px-3.5 pb-0.5 scrollbar-hide" : "mt-2 flex gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide"}>
        {groups.map((g) => (
          <button key={g.id} type="button" onClick={() => navigate(`/groups/${g.id}`)} className={compact ? "flex w-14 shrink-0 flex-col items-center gap-1 text-center active:opacity-60" : "flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center"}>
            {g.image_url ? (
              <img src={g.image_url} alt="" className={`${thumb} object-cover`} loading="lazy" />
            ) : (
              <GroupInitials id={g.id} name={g.name} className={`${thumb} ${compact ? "text-sm" : "text-lg"}`} />
            )}
            <span className={compact ? "line-clamp-1 w-full text-[11px] font-medium leading-tight" : "line-clamp-2 text-[12px] font-medium leading-tight"}>{g.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

export default GroupShortcuts;
