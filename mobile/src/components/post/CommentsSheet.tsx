import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { FlatList, StyleSheet, TextInput, View } from "react-native";
import { useConfirm } from "@/components/Confirm";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { encodeMentions, MENTION_RE, mentionName, mentionQueryAt, plainMentions, rankPeople, type Mention } from "@shared/mentions";
import { shortTime } from "@shared/time";
import { HELD_MESSAGE, useStaff } from "@/lib/admin";
import { openTag, splitTags } from "@/lib/hashtags";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { useUpdatePost, type Post } from "@/lib/feed";
import { useFriends } from "@/lib/people";
import { useMyProfile } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { stickerMessage, stickerName, stickerOf, stickerSource } from "@/lib/stickers";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";
import { openProfile } from "@/lib/nav";
import { Avatar } from "../Avatar";
import { MediaPanel } from "../chat/MediaPanel";
import { PressableScale } from "../PressableScale";
import { Sheet } from "../Sheet";
import { Skeleton } from "../Skeleton";
import { Text } from "../Text";
import { useToast } from "../Toast";
import { GestureDetector, ReactionRow, useReactionPicker } from "./ReactionBar";
import { reactionImage, reactionLabel } from "./reactions";

type Comment = {
  id: string;
  content: string;
  created_at: string | null;
  edited_at?: string | null;
  user_id: string;
  parent_id: string | null;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
};

type LikeRow = { comment_id: string; user_id: string; reaction_type: string };
type Likes = { typed: boolean; rows: LikeRow[] };

/** What you typed in each sheet and didn't send, kept while Ember is open. */
type Draft = { text: string; mentions: Mention[] };
const drafts = new Map<string, Draft>();

type Props = {
  /** A post's comments… */
  post?: Post | null;
  /** …or a reel's (reel_comments). */
  reelId?: string | null;
  userId: string;
  onClose: () => void;
  /** The comment count changed by this much (a comment added or removed). */
  onCount?: (delta: number) => void;
  /** Opened from an alert: the person whose newest comment to show, highlighted. */
  focus?: string | null;
};

type Row =
  | { kind: "comment"; c: Comment; parent: Comment; reply: boolean }
  | { kind: "more"; parent: Comment; remaining: number; shown: number };

const REPLY_PAGE = 5;
/** TikTok's quick row above the box: one tap adds the face to your comment. */
const QUICK = ["😁", "🥰", "😂", "😳", "😏", "😅", "🥺", "🔥"];

/**
 * A post's or a reel's comments in a sheet. The list works as on the web: replies fold under
 * their comment ("View 3 replies"), Reply answers with an @mention, and your own comments can be
 * edited or deleted; post comments sort by Top or Newest and take reactions. Reels get TikTok's
 * box: a row of quick faces, stickers, @ and a send pill.
 */
export function CommentsSheet({ post = null, reelId = null, userId, onClose, onCount, focus = null }: Props) {
  const { colors } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = useStaff().staff;
  const qc = useQueryClient();
  const update = useUpdatePost();
  const me = useMyProfile().data;
  const reel = !!reelId;
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [replyTo, setReplyTo] = useState<{ parent: Comment; name: string } | null>(null);
  const [editing, setEditing] = useState<Comment | null>(null);
  const [stickers, setStickers] = useState(false);
  const [sending, setSending] = useState(false);
  const [sort, setSort] = useState<"top" | "newest">("top");
  const [shownReplies, setShownReplies] = useState<Record<string, number>>({});
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const targetId = reelId ?? post?.id ?? null;
  const key = [reelId ? "reel-comments" : "comments", targetId];
  const table = reelId ? "reel_comments" : "comments";
  const { data, isLoading } = useQuery({
    queryKey: key,
    enabled: !!targetId,
    queryFn: async () => {
      const load = (cols: string) =>
        (reelId
          ? supabase.from("reel_comments").select(cols).eq("reel_id", reelId)
          : supabase.from("comments").select(cols).eq("post_id", post!.id)
        ).order("created_at", { ascending: true });
      const base = "id, content, created_at, user_id, parent_id, profiles:user_id (full_name, avatar_url)";
      let { data, error } = await load(`${base}, edited_at`);
      // Before Update 22's SQL is run there's no edited_at yet.
      if (error?.code === "42703") ({ data, error } = await load(base));
      if (error) throw error;
      return data as unknown as Comment[];
    },
  });

  // New, changed and removed comments from other people show while the sheet is open.
  useEffect(() => {
    if (!targetId) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => qc.invalidateQueries({ queryKey: key }), 400);
    };
    const filter = `${reelId ? "reel_id" : "post_id"}=eq.${targetId}`;
    const ch = supabase
      .channel(`comments-${targetId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, (p) => {
        if ((p.new as { user_id?: string }).user_id !== userId) refresh();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table, filter }, refresh)
      .on("postgres_changes", { event: "DELETE", schema: "public", table }, (p) => {
        const gone = (p.old as { id?: string }).id;
        if (gone && qc.getQueryData<Comment[]>(key)?.some((c) => c.id === gone)) refresh();
      })
      .subscribe();
    return () => {
      if (t) clearTimeout(t);
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, reelId, userId]);

  // Reactions on comments, posts' and reels'. Until the database has comment_likes.reaction_type,
  // every reaction is a like; until it has reel_comment_likes, reel comments take none.
  const likeTable = reelId ? "reel_comment_likes" : "comment_likes";
  const ids = (data ?? []).filter((c) => !c.id.startsWith("temp-")).map((c) => c.id);
  const likesKey = [likeTable, targetId, ids.join(",")];
  const likes = useQuery({
    queryKey: likesKey,
    enabled: !!targetId && ids.length > 0,
    queryFn: async (): Promise<Likes | null> => {
      const typed = await supabase.from(likeTable as "comment_likes").select("comment_id, user_id, reaction_type").in("comment_id", ids);
      if (!typed.error) return { typed: true, rows: (typed.data ?? []) as unknown as LikeRow[] };
      if (reelId) return null;
      const { data, error } = await supabase.from("comment_likes").select("comment_id, user_id").in("comment_id", ids);
      if (error) throw error;
      return { typed: false, rows: (data ?? []).map((r) => ({ ...r, reaction_type: "like" })) };
    },
  });
  const likeBusy = useRef(new Set<string>());
  /** Picks a reaction; the same one again (or a tap on your own) takes it back. */
  const react = async (commentId: string, type: string | null) => {
    const cur = likes.data;
    if (likeBusy.current.has(commentId) || !cur) return;
    const mine = cur.rows.find((r) => r.comment_id === commentId && r.user_id === userId);
    const next = type === null || (mine && mine.reaction_type === type) ? null : cur.typed ? type : "like";
    if (mine && next === mine.reaction_type) return;
    likeBusy.current.add(commentId);
    const set = (rows: LikeRow[]) => qc.setQueryData<Likes | null>(likesKey, (d) => (d ? { ...d, rows } : d));
    const others = cur.rows.filter((r) => !(r.comment_id === commentId && r.user_id === userId));
    set(next ? [...others, { comment_id: commentId, user_id: userId, reaction_type: next }] : others);
    if (next) {
      haptic.like();
      if (!mine) playSound("like");
    }
    const table = supabase.from(likeTable as "comment_likes");
    const { error } = !next
      ? await table.delete().eq("comment_id", commentId).eq("user_id", userId)
      : mine
        ? await table
            .update({ reaction_type: next } as never)
            .eq("comment_id", commentId)
            .eq("user_id", userId)
        : await table.insert(
            (cur.typed
              ? { comment_id: commentId, user_id: userId, reaction_type: next }
              : { comment_id: commentId, user_id: userId }) as never
          );
    likeBusy.current.delete(commentId);
    if (error && !(error.code === "23505" && !mine)) {
      set(cur.rows);
      toast.show(friendlyError(error), "error");
    }
  };

  // Threads: top-level comments with their replies folded under them.
  const rows = useMemo(() => {
    const list = data ?? [];
    const ids = new Set(list.map((c) => c.id));
    const top: Comment[] = [];
    const replies = new Map<string, Comment[]>();
    for (const c of list) {
      if (c.parent_id && ids.has(c.parent_id)) replies.set(c.parent_id, [...(replies.get(c.parent_id) ?? []), c]);
      else top.push(c);
    }
    {
      const time = (c: Comment) => (c.created_at ? Date.parse(c.created_at) : 0);
      const count = (c: Comment) => (likes.data?.rows.filter((r) => r.comment_id === c.id).length ?? 0) + (replies.get(c.id)?.length ?? 0);
      top.sort(sort === "newest" ? (a, b) => time(b) - time(a) : (a, b) => count(b) - count(a) || time(a) - time(b));
    }
    const out: Row[] = [];
    for (const c of top) {
      out.push({ kind: "comment", c, parent: c, reply: false });
      const rs = replies.get(c.id) ?? [];
      // Your own new reply stays open under its comment.
      const shown = Math.max(shownReplies[c.id] ?? 0, rs.filter((r) => r.id.startsWith("temp-")).length ? rs.length : 0);
      for (const r of rs.slice(0, shown)) out.push({ kind: "comment", c: r, parent: c, reply: true });
      if (rs.length) out.push({ kind: "more", parent: c, remaining: rs.length - shown, shown });
    }
    return { out, topCount: top.length };
  }, [data, sort, likes.data, shownReplies]);

  // Opened from an alert: the person's newest comment, with its thread open, scrolled to and lit up.
  const [lit, setLit] = useState<string | null>(null);
  const list = useRef<FlatList<Row>>(null);
  const focused = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || !data?.length || focused.current === `${targetId}:${focus}`) return;
    const theirs = data.filter((c) => c.user_id === focus && !c.id.startsWith("temp-"));
    const c = theirs[theirs.length - 1];
    if (!c) return;
    focused.current = `${targetId}:${focus}`;
    if (c.parent_id) {
      const siblings = data.filter((x) => x.parent_id === c.parent_id);
      const at = siblings.findIndex((x) => x.id === c.id);
      setShownReplies((s) => ({ ...s, [c.parent_id!]: Math.max(s[c.parent_id!] ?? 0, at + 1) }));
    }
    setLit(c.id);
  }, [focus, data, targetId]);
  useEffect(() => {
    if (!lit) return;
    const i = rows.out.findIndex((r) => r.kind === "comment" && r.c.id === lit);
    if (i < 0) return;
    const go = setTimeout(() => list.current?.scrollToIndex({ index: i, animated: true, viewPosition: 0.3 }), 350);
    const off = setTimeout(() => setLit(null), 2600);
    return () => {
      clearTimeout(go);
      clearTimeout(off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lit]);

  // What you typed and didn't send comes back when you open the same comments again.
  const draftFor = useRef<string | null>(null);
  const justLoaded = useRef(false);
  useEffect(() => {
    if (draftFor.current === targetId) return;
    draftFor.current = targetId;
    justLoaded.current = true;
    const d = targetId ? drafts.get(targetId) : undefined;
    setText(d?.text ?? "");
    setCaret(d?.text.length ?? 0);
    setMentions(d?.mentions ?? []);
    setReplyTo(null);
    setEditing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);
  useEffect(() => {
    if (justLoaded.current) {
      justLoaded.current = false;
      return;
    }
    if (!targetId || editing) return;
    if (text.trim()) drafts.set(targetId, { text, mentions });
    else drafts.delete(targetId);
  }, [text, mentions, targetId, editing]);

  // Mentions: "@" plus a few letters shows your friends to pick from.
  const friends = useFriends(userId, true).data ?? [];
  const query = mentionQueryAt(text, caret);
  const suggestions = query ? rankPeople(friends, query.query, 5) : [];
  const pickMention = (p: { id: string; full_name: string | null }) => {
    if (!query) return;
    const name = mentionName(p.full_name);
    const next = text.slice(0, query.start) + "@" + name + " " + text.slice(caret);
    setText(next);
    setCaret(query.start + name.length + 2);
    setMentions((m) => [...m.filter((x) => x.id !== p.id), { id: p.id, name }]);
  };
  const insert = (piece: string) => {
    const at = Math.min(caret, text.length);
    setText(text.slice(0, at) + piece + text.slice(at));
    setCaret(at + piece.length);
    input.current?.focus();
  };

  const startReply = (c: Comment, parent: Comment) => {
    const name = mentionName(c.profiles?.full_name);
    setEditing(null);
    setReplyTo({ parent, name });
    // Answering a reply starts with their name, as on the web.
    if (c.id !== parent.id && c.user_id !== userId) {
      setText(`@${name} `);
      setCaret(name.length + 2);
      setMentions([{ id: c.user_id, name }]);
    }
    setShownReplies((s) => ({ ...s, [parent.id]: Math.max(s[parent.id] ?? 0, REPLY_PAGE) }));
    setTimeout(() => input.current?.focus(), 50);
  };

  const startEdit = (c: Comment) => {
    setReplyTo(null);
    setEditing(c);
    const plain = plainMentions(c.content);
    setText(plain);
    setCaret(plain.length);
    // Keep the people already mentioned linked.
    setMentions([...c.content.matchAll(MENTION_RE)].map((m) => ({ name: m[1], id: m[2] })));
    setTimeout(() => input.current?.focus(), 50);
  };

  const clearBox = () => {
    setText("");
    setCaret(0);
    setMentions([]);
    setReplyTo(null);
    setEditing(null);
  };

  // The sheet sits above every screen, so it closes first and the profile opens under it.
  const person = (id: string | null | undefined) => {
    if (!id) return;
    onClose();
    setTimeout(() => openProfile(id), 260);
  };

  // A hashtag in a comment: the sheet closes first and the hashtag's page opens under it.
  const tagged = (tag: string) => {
    onClose();
    setTimeout(() => openTag(tag), 260);
  };

  const remove = async (c: Comment) => {
    const yes = await confirm({ title: "Delete comment?", body: "This can't be undone.", confirm: "Delete", danger: true });
    if (!yes) return;
    const before = qc.getQueryData<Comment[]>(key);
    const gone = (before ?? []).filter((x) => x.id === c.id || x.parent_id === c.id).length || 1;
    qc.setQueryData<Comment[]>(key, (l) => (l ?? []).filter((x) => x.id !== c.id && x.parent_id !== c.id));
    const { data, error } = await supabase.from(table).delete().eq("id", c.id).select("id");
    if (error || !data?.length) {
      qc.setQueryData(key, before);
      return toast.show(error ? friendlyError(error) : "That comment couldn't be removed", "error");
    }
    if (post) update(post.id, (p) => ({ ...p, comments: Math.max(0, p.comments - gone) }));
    onCount?.(-gone);
  };

  const send = async (raw?: string) => {
    const body = (raw ?? text).trim();
    if (!body || !targetId || sending) return;
    const content = raw ? raw : encodeMentions(body, mentions);
    setSending(true);
    if (editing && !raw) {
      const was = editing;
      qc.setQueryData<Comment[]>(key, (l) =>
        (l ?? []).map((x) => (x.id === was.id ? { ...x, content, edited_at: new Date().toISOString() } : x))
      );
      input.current?.blur();
      clearBox();
      // Checked against what saved: an edit the database turns down comes back as no rows.
      const { data: saved, error } = await supabase.from(table).update({ content }).eq("id", was.id).select("id");
      setSending(false);
      if (error || !saved?.length) {
        qc.setQueryData<Comment[]>(key, (l) => (l ?? []).map((x) => (x.id === was.id ? was : x)));
        return toast.show(error ? friendlyError(error) : "That edit couldn't be saved", "error");
      }
      return toast.show("Comment edited");
    }
    const parent_id = replyTo?.parent.id ?? null;
    const temp: Comment = {
      id: `temp-${Date.now()}`,
      content,
      created_at: new Date().toISOString(),
      user_id: userId,
      parent_id,
      profiles: { full_name: me?.full_name ?? "You", avatar_url: me?.avatar_url ?? null },
    };
    qc.setQueryData<Comment[]>(key, (c) => [...(c ?? []), temp]);
    // Once a comment is sent the keyboard goes down, so you can see it land.
    input.current?.blur();
    if (!raw) clearBox();
    else setReplyTo(null);
    const { data: rows, error } = reelId
      ? await supabase.from("reel_comments").insert({ reel_id: reelId, user_id: userId, content, parent_id }).select("id")
      : await supabase.from("comments").insert({ post_id: post!.id, user_id: userId, content, parent_id }).select("id");
    setSending(false);
    if (error || !rows?.length) {
      qc.setQueryData<Comment[]>(key, (c) => (c ?? []).filter((x) => x.id !== temp.id));
      if (!raw) setText(body);
      return error ? toast.show(friendlyError(error), "error") : toast.show(HELD_MESSAGE);
    }
    playSound("send");
    if (post) update(post.id, (p) => ({ ...p, comments: p.comments + 1 }));
    onCount?.(1);
    qc.invalidateQueries({ queryKey: key });
  };

  const canSend = !!text.trim() && !sending;
  // As on Instagram and TikTok: the sheet stays at 60% of the screen, the comments scroll inside
  // it, and the box sits on top of the keyboard (the list above gets shorter while you type).
  const count = data?.length ?? 0;

  return (
    <Sheet
      open={!!targetId}
      onClose={onClose}
      height={0.6}
      keyboard="inset"
      window="app"
      header={
        <View style={[styles.title, { borderColor: colors.border }]}>
          <Text variant="sectionTitle">{count ? `${count} ${count === 1 ? "comment" : "comments"}` : "Comments"}</Text>
          {rows.topCount > 1 && (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={sort === "top" ? "Sorted by top comments. Show newest first" : "Sorted by newest. Show top comments"}
              hitSlop={8}
              onPress={() => {
                setSort((m) => (m === "top" ? "newest" : "top"));
              }}
              style={[styles.sort, { backgroundColor: colors.secondary }]}
            >
              <Text variant="chip">{sort === "top" ? "Top" : "Newest"}</Text>
              <Icon name="ChevronDown" size={14} color={colors.foreground} />
            </PressableScale>
          )}
        </View>
      }
    >
      <View style={{ flex: 1 }}>
        {isLoading ? (
          <View style={{ padding: space.page, gap: 18 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ flexDirection: "row", gap: 10 }}>
                <Skeleton w={34} h={34} r={17} />
                <View style={{ gap: 6, flex: 1 }}>
                  <Skeleton w={120} h={11} />
                  <Skeleton w="80%" h={11} />
                </View>
              </View>
            ))}
          </View>
        ) : count === 0 ? (
          <View style={styles.empty}>
            <Text variant="name">No comments yet</Text>
            <Text variant="second" tone="muted">
              {reel ? "Be the first to say something." : "Start the conversation."}
            </Text>
          </View>
        ) : (
          // A plain list: FlashList kept the old row heights when the keyboard shrank and grew the
          // sheet, which left a big empty gap between comments.
          <FlatList
            ref={list}
            data={rows.out}
            onScrollToIndexFailed={(e) => {
              list.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false });
              setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: true, viewPosition: 0.3 }), 120);
            }}
            removeClippedSubviews={false}
            keyExtractor={(r) => (r.kind === "comment" ? r.c.id : `more-${r.parent.id}`)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingVertical: 8 }}
            renderItem={({ item, index }) =>
              item.kind === "more" ? (
                <View style={styles.moreRow}>
                  {item.remaining > 0 && (
                    <PressableScale
                      accessibilityRole="button"
                      hitSlop={6}
                      onPress={() => setShownReplies((s) => ({ ...s, [item.parent.id]: item.shown + REPLY_PAGE }))}
                      style={styles.moreBtn}
                    >
                      <View style={[styles.moreLine, { backgroundColor: colors.border }]} />
                      <Text variant="chip" tone="muted">
                        {item.shown === 0
                          ? `View ${item.remaining} ${item.remaining === 1 ? "reply" : "replies"}`
                          : `View ${item.remaining} more`}
                      </Text>
                    </PressableScale>
                  )}
                  {item.shown > 0 && (
                    <PressableScale hitSlop={6} onPress={() => setShownReplies((s) => ({ ...s, [item.parent.id]: 0 }))}>
                      <Text variant="chip" tone="muted">
                        Hide
                      </Text>
                    </PressableScale>
                  )}
                </View>
              ) : (
                <Animated.View
                  entering={FadeInDown.delay(stagger(Math.min(index, 8)))
                    .duration(300)
                    .easing(ease.out)}
                  style={[
                    styles.row,
                    item.reply && styles.replyRow,
                    item.c.id.startsWith("temp-") && { opacity: 0.6 },
                    lit === item.c.id && { backgroundColor: colors.accent },
                  ]}
                >
                  <PressableScale scaleTo={0.94} onPress={() => person(item.c.user_id)}>
                    <Avatar uri={item.c.profiles?.avatar_url} name={item.c.profiles?.full_name} size={item.reply ? 26 : 34} />
                  </PressableScale>
                  <View style={{ flex: 1 }}>
                    <View style={reel ? styles.flat : [styles.bubble, { backgroundColor: colors.secondary }]}>
                      <Text
                        variant="name"
                        style={{ fontSize: reel ? 13 : 14 }}
                        tone={reel ? "muted" : "default"}
                        onPress={() => person(item.c.user_id)}
                      >
                        {item.c.profiles?.full_name ?? "Someone"}
                      </Text>
                      <CommentBody content={item.c.content} onPerson={person} onTag={tagged} />
                    </View>
                    <View style={[styles.meta, reel && { marginLeft: 0 }]}>
                      <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                        {item.c.id.startsWith("temp-") ? "Sending…" : shortTime(item.c.created_at)}
                        {item.c.edited_at ? " · Edited" : ""}
                      </Text>
                      {!item.c.id.startsWith("temp-") && (
                        <>
                          {likes.data && (
                            <CommentReact
                              rows={likes.data.rows.filter((r) => r.comment_id === item.c.id)}
                              mine={likes.data.rows.find((r) => r.comment_id === item.c.id && r.user_id === userId)?.reaction_type ?? null}
                              onReact={(t) => react(item.c.id, t)}
                            />
                          )}
                          <MetaButton label="Reply" onPress={() => startReply(item.c, item.parent)} />
                          {item.c.user_id === userId && !stickerOf(item.c.content) && (
                            <MetaButton label="Edit" onPress={() => startEdit(item.c)} />
                          )}
                          {(item.c.user_id === userId || isAdmin) && (
                            <MetaButton label={item.c.user_id === userId ? "Delete" : "Remove"} onPress={() => remove(item.c)} />
                          )}
                        </>
                      )}
                    </View>
                  </View>
                </Animated.View>
              )
            }
          />
        )}
      </View>

      {suggestions.length > 0 && (
        <Animated.View
          entering={FadeIn.duration(140)}
          style={[styles.suggest, { borderColor: colors.border, backgroundColor: colors.background }]}
        >
          {suggestions.map((p) => (
            <PressableScale key={p.id} scaleTo={0.98} onPress={() => pickMention(p)} style={styles.suggestRow}>
              <Avatar uri={p.avatar_url} name={p.full_name} size={28} />
              <Text variant="name" style={{ fontSize: 14 }}>
                {p.full_name ?? "Someone"}
              </Text>
            </PressableScale>
          ))}
        </Animated.View>
      )}

      {(replyTo || editing) && (
        <View style={[styles.banner, { backgroundColor: colors.secondary }]}>
          <Text variant="second" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
            {editing ? "Editing your comment" : `Replying to ${replyTo!.name}`}
          </Text>
          <PressableScale accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8} onPress={clearBox}>
            <Icon name="X" size={16} color={colors.mutedForeground} />
          </PressableScale>
        </View>
      )}

      <View style={[styles.composerWrap, { borderColor: colors.border }]}>
        {reel && !editing && (
          <View style={styles.quick}>
            {QUICK.map((e) => (
              <PressableScale key={e} scaleTo={0.8} hitSlop={4} onPress={() => insert(e)} accessibilityLabel={`Add ${e}`}>
                <Text style={styles.quickFace}>{e}</Text>
              </PressableScale>
            ))}
          </View>
        )}
        <View style={styles.composer}>
          {!reel && <Avatar uri={me?.avatar_url} name={me?.full_name} size={32} />}
          <TextInput
            ref={input}
            value={text}
            onChangeText={(t) => {
              setText(t);
              setCaret(t.length);
            }}
            onSelectionChange={(e) => setCaret(e.nativeEvent.selection.end)}
            onFocus={() => setStickers(false)}
            placeholder={replyTo ? `Reply to ${replyTo.name}` : reel ? "Add comment…" : "Write a comment"}
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            multiline
            style={[styles.input, reel && styles.reelInput, { backgroundColor: colors.secondary, color: colors.foreground }]}
          />
          {!reel && (
            <SendButton on={canSend} onPress={() => send()} color={colors.foreground} off={colors.secondary} icon={colors.background} />
          )}
        </View>
        <View style={styles.tools}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={stickers ? "Show keyboard" : "Stickers"}
            hitSlop={6}
            onPress={() => {
              if (stickers) {
                setStickers(false);
                input.current?.focus();
              } else {
                input.current?.blur();
                setStickers(true);
              }
            }}
            style={styles.tool}
          >
            <Icon name={stickers ? "Keyboard" : "Smile"} size={22} color={colors.foreground} />
          </PressableScale>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Mention someone"
            hitSlop={6}
            onPress={() => insert(text && !/\s$/.test(text.slice(0, caret)) ? " @" : "@")}
            style={styles.tool}
          >
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 20 }}>@</Text>
          </PressableScale>
          <View style={{ flex: 1 }} />
          {reel && (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!canSend}
              scaleTo={0.9}
              onPress={() => send()}
              style={[styles.sendPill, { backgroundColor: canSend ? colors.primary : colors.secondary }]}
            >
              <Icon name="Send" size={17} color={canSend ? "#fff" : colors.mutedForeground} />
            </PressableScale>
          )}
        </View>
      </View>
      {stickers && (
        <MediaPanel
          height={280}
          kinds={["stickers"]}
          onSticker={(id) => send(stickerMessage(id))}
          onGif={() => {}}
          onGiphySticker={() => {}}
        />
      )}
    </Sheet>
  );
}

/** A comment's words, with @mentions as tappable names; a sticker shows as the sticker. */
function CommentBody({ content, onPerson, onTag }: { content: string; onPerson: (id: string) => void; onTag: (tag: string) => void }) {
  const { colors } = useTheme();
  const sticker = stickerOf(content);
  const src = sticker ? stickerSource(sticker) : null;
  if (sticker && src)
    return (
      <Image source={src} style={{ width: 96, height: 96, marginTop: 4 }} contentFit="contain" accessibilityLabel={stickerName(sticker)} />
    );
  const parts: { text: string; id?: string }[] = [];
  let last = 0;
  for (const m of content.matchAll(MENTION_RE)) {
    if (m.index! > last) parts.push({ text: content.slice(last, m.index) });
    parts.push({ text: `@${m[1]}`, id: m[2] });
    last = m.index! + m[0].length;
  }
  if (last < content.length) parts.push({ text: content.slice(last) });
  return (
    <Text variant="body">
      {parts.map((p, i) =>
        p.id ? (
          <Text key={i} variant="body" style={{ fontFamily: fonts.sansSemiBold }} color={colors.primary} onPress={() => onPerson(p.id!)}>
            {p.text}
          </Text>
        ) : (
          splitTags(p.text).map((t, j) =>
            t.kind === "text" ? (
              t.text
            ) : (
              <Text
                key={`${i}-${j}`}
                variant="body"
                style={{ fontFamily: fonts.sansSemiBold }}
                color={colors.primary}
                onPress={() => onTag(t.tag)}
              >
                #{t.tag}
              </Text>
            )
          )
        )
      )}
    </Text>
  );
}

function MetaButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" hitSlop={8} scaleTo={0.92} onPress={onPress}>
      <Text style={{ fontSize: 12, fontFamily: fonts.sansSemiBold }} tone="muted">
        {label}
      </Text>
    </PressableScale>
  );
}

function SendButton({ on, onPress, color, off, icon }: { on: boolean; onPress: () => void; color: string; off: string; icon: string }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel="Send"
      disabled={!on}
      onPress={onPress}
      scaleTo={0.88}
      style={[styles.send, { backgroundColor: on ? color : off }]}
    >
      <Icon name="Send" size={18} color={on ? icon : colors.mutedForeground} />
    </PressableScale>
  );
}

/**
 * "Like" under a comment, as under a post: a tap likes (or takes yours back), a hold opens the
 * six faces. The faces people chose show beside the count.
 */
function CommentReact({ rows, mine, onReact }: { rows: LikeRow[]; mine: string | null; onReact: (type: string | null) => void }) {
  const { colors } = useTheme();
  const picker = useReactionPicker(onReact, () => onReact(mine ? null : "like"));
  const tint = mine ? (mine === "like" || mine === "love" ? colors.primary : "#E0A100") : colors.mutedForeground;
  const tops = Object.entries(rows.reduce<Record<string, number>>((m, r) => ((m[r.reaction_type] = (m[r.reaction_type] ?? 0) + 1), m), {}))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([t]) => t);
  return (
    <View style={styles.reactWrap}>
      {picker.open && (
        <ReactionRow over={picker.over} onPick={onReact} onClose={picker.close} onBounds={picker.onBounds} style={styles.reactRow} />
      )}
      <GestureDetector gesture={picker.gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={mine ? "Remove your reaction" : "Like comment"}
          accessibilityHint="Hold for more reactions"
          onAccessibilityTap={() => onReact(mine ? null : "like")}
          hitSlop={8}
          style={[styles.like, picker.pressStyle]}
        >
          <Text style={{ fontSize: 12, fontFamily: fonts.sansSemiBold }} color={tint}>
            {mine ? reactionLabel(mine) : "Like"}
          </Text>
        </Animated.View>
      </GestureDetector>
      {rows.length > 0 && (
        <View style={styles.like}>
          <View style={{ flexDirection: "row" }}>
            {tops.map((t, i) =>
              t === "like" ? (
                <Icon key={t} name="Heart" size={13} color={colors.primary} solid />
              ) : (
                <Image key={t} source={reactionImage(t)} style={{ width: 15, height: 15, marginLeft: i ? -3 : 0 }} />
              )
            )}
          </View>
          <Text style={{ fontSize: 12, fontFamily: fonts.sansMedium }} tone="muted">
            {rows.length}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, padding: space.page },
  meta: { flexDirection: "row", alignItems: "center", gap: 16, marginLeft: 12, marginTop: 4 },
  like: { flexDirection: "row", alignItems: "center", gap: 4 },
  reactWrap: { flexDirection: "row", alignItems: "center", gap: 14 },
  reactRow: { bottom: 26, left: -60 },
  title: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 10,
    paddingHorizontal: space.page,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sort: {
    position: "absolute",
    right: space.page,
    top: -4,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radius.round,
  },
  row: { flexDirection: "row", gap: 10, paddingHorizontal: space.page, paddingVertical: 6 },
  replyRow: { paddingLeft: space.page + 44 },
  bubble: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, alignSelf: "flex-start", maxWidth: "100%" },
  flat: { paddingTop: 1 },
  moreRow: { flexDirection: "row", alignItems: "center", gap: 16, paddingLeft: space.page + 44, paddingVertical: 4 },
  moreBtn: { flexDirection: "row", alignItems: "center", gap: 8 },
  moreLine: { width: 22, height: 1 },
  suggest: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  suggestRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.page, paddingVertical: 7 },
  banner: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.page, paddingVertical: 8 },
  composerWrap: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, paddingBottom: 6 },
  quick: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space.page + 4, paddingBottom: 8 },
  quickFace: { fontSize: 26, lineHeight: 32 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: space.page },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: radius.round,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontFamily: fonts.sans,
    fontSize: 15,
  },
  reelInput: { borderRadius: 18, minHeight: 48 },
  tools: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.page - 6, paddingTop: 6 },
  tool: { width: 40, height: 36, alignItems: "center", justifyContent: "center" },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  sendPill: { width: 58, height: 34, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
});
