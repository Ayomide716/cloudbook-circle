import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { fetchPostsMatching } from "./feed";
import { supabase } from "./supabase";

/** What the search box holds, cleaned for a LIKE pattern. Two letters before anything is searched. */
export const cleanTerm = (term: string) => term.trim().replace(/[%_\\,()]/g, "");
export const searchable = (term: string) => cleanTerm(term).replace(/^#/, "").length >= 2;

export type FoundPerson = { id: string; full_name: string | null; avatar_url: string | null; is_verified: boolean | null };
export type FoundReel = { id: string; caption: string | null; thumbnail_url: string | null; user_id: string };
export type FoundGroup = { id: string; name: string; image_url: string | null; is_private: boolean | null; members: number };
export type FoundPage = { id: string; name: string; avatar_url: string | null; category: string | null; followers_count: number | null };
export type FoundTag = { tag: string; uses: number };

/**
 * Everyone on the other side of a block, either way, so Search leaves them out.
 * Falls back to the people you blocked if the server doesn't have the list yet.
 */
export function useBlockList(me: string | null) {
  return useQuery({
    queryKey: ["block-list", me],
    enabled: !!me,
    staleTime: 60_000,
    queryFn: async (): Promise<Set<string>> => {
      const both = await supabase.rpc("my_block_list");
      if (!both.error) return new Set(((both.data ?? []) as unknown as string[]).map(String));
      const mine = await supabase.from("blocks").select("blocked_id").eq("blocker_id", me!);
      if (mine.error) throw mine.error;
      return new Set((mine.data ?? []).map((b) => b.blocked_id));
    },
  });
}

const hashtagsIn = (text: string) => [...text.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());

/** Each kind of result loads on its own, so one slow kind doesn't hold up the rest. */
export function useSearch(term: string, me: string | null) {
  const q = cleanTerm(term);
  const word = q.replace(/^#/, "");
  const on = !!me && word.length >= 2;
  const people = useQuery({
    queryKey: ["search", "people", word],
    enabled: on,
    queryFn: async (): Promise<FoundPerson[]> => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, is_verified")
        .is("banned_at", null)
        .ilike("full_name", `%${word}%`)
        .limit(25);
      if (error) throw error;
      return data ?? [];
    },
  });
  const posts = useQuery({
    queryKey: ["search", "posts", word],
    enabled: on,
    queryFn: () => fetchPostsMatching(word, me!),
  });
  const reels = useQuery({
    queryKey: ["search", "reels", word],
    enabled: on,
    queryFn: async (): Promise<FoundReel[]> => {
      const { data, error } = await supabase
        .from("reels")
        .select("id, caption, thumbnail_url, user_id")
        .ilike("caption", `%${word}%`)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });
  const groups = useQuery({
    queryKey: ["search", "groups", word],
    enabled: on,
    queryFn: async (): Promise<FoundGroup[]> => {
      const { data, error } = await supabase.from("groups").select("id, name, image_url, is_private").ilike("name", `%${word}%`).limit(20);
      if (error) throw error;
      const rows = data ?? [];
      const counts = new Map<string, number>();
      if (rows.length) {
        const { data: c } = await supabase.rpc("group_member_counts", { _group_ids: rows.map((g) => g.id) });
        for (const r of (c ?? []) as { group_id: string; member_count: number }[]) counts.set(r.group_id, Number(r.member_count));
      }
      return rows.map((g) => ({ ...g, members: counts.get(g.id) ?? 0 }));
    },
  });
  const pages = useQuery({
    queryKey: ["search", "pages", word],
    enabled: on,
    queryFn: async (): Promise<FoundPage[]> => {
      const { data, error } = await supabase
        .from("pages")
        .select("id, name, avatar_url, category, followers_count")
        .ilike("name", `%${word}%`)
        .order("followers_count", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
  });
  const tags = useQuery({
    queryKey: ["search", "tags", word],
    enabled: on && /^[\p{L}\p{N}_]+$/u.test(word),
    queryFn: async (): Promise<FoundTag[]> => {
      const [p, r] = await Promise.all([
        supabase.from("posts").select("content").ilike("content", `%#${word}%`).order("created_at", { ascending: false }).limit(200),
        supabase.from("reels").select("caption").ilike("caption", `%#${word}%`).order("created_at", { ascending: false }).limit(200),
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      const uses = new Map<string, number>();
      const start = word.toLowerCase();
      for (const text of [...(p.data ?? []).map((x) => x.content ?? ""), ...(r.data ?? []).map((x) => x.caption ?? "")]) {
        for (const t of new Set(hashtagsIn(text))) if (t.startsWith(start)) uses.set(t, (uses.get(t) ?? 0) + 1);
      }
      return [...uses]
        .map(([tag, n]) => ({ tag, uses: n }))
        .sort((a, b) => b.uses - a.uses || a.tag.length - b.tag.length)
        .slice(0, 15);
    },
  });
  return { people, posts, reels, groups, pages, tags, on };
}

// ── Recent searches, kept on this phone for each account ──────────────────────────────────

export type Recent =
  | { kind: "term"; q: string }
  | { kind: "person"; id: string; name: string; avatar: string | null; verified: boolean }
  | { kind: "group"; id: string; name: string; image: string | null }
  | { kind: "page"; id: string; name: string; image: string | null }
  | { kind: "tag"; tag: string };

const KEEP = 12;
const recentKey = (me: string) => `ember-recent-searches:${me}`;
const idOf = (r: Recent) => (r.kind === "term" ? `term:${r.q.toLowerCase()}` : r.kind === "tag" ? `tag:${r.tag}` : `${r.kind}:${r.id}`);

export function useRecentSearches(me: string | null) {
  const [list, setList] = useState<Recent[]>([]);
  useEffect(() => {
    if (!me) return;
    AsyncStorage.getItem(recentKey(me))
      .then((raw) => setList(raw ? (JSON.parse(raw) as Recent[]) : []))
      .catch(() => setList([]));
  }, [me]);
  const save = useCallback(
    (next: Recent[]) => {
      setList(next);
      if (me) AsyncStorage.setItem(recentKey(me), JSON.stringify(next)).catch(() => {});
    },
    [me]
  );
  const add = useCallback(
    (r: Recent) =>
      setList((prev) => {
        const next = [r, ...prev.filter((x) => idOf(x) !== idOf(r))].slice(0, KEEP);
        if (me) AsyncStorage.setItem(recentKey(me), JSON.stringify(next)).catch(() => {});
        return next;
      }),
    [me]
  );
  const remove = useCallback((r: Recent) => save(list.filter((x) => idOf(x) !== idOf(r))), [list, save]);
  const clear = useCallback(() => save([]), [save]);
  return { list, add, remove, clear, idOf };
}
