import { useEffect, useMemo, useState } from "react";
import { plainMentions } from "@/lib/mentions";
import { stickerId, stickerName, stickerUrl } from "@/lib/stickers";
import MentionText from "@/components/MentionText";
import { Link } from "react-router-dom";
import { formatDistanceToNowStrict } from "date-fns";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn, toDate } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { cancelDelete, deleteLater } from "@/lib/pending-deletes";
import { ChevronDown, Heart, ThumbsUp } from "@/components/icons";
import type { CommentLikes } from "@/lib/comment-likes";

export interface ThreadComment {
  id: string;
  content: string;
  created_at: string | null;
  parent_id?: string | null;
  user_id?: string;
  profiles: { id?: string; full_name: string | null; avatar_url: string | null };
}

interface CommentThreadProps<T extends ThreadComment> {
  comments: T[];
  currentUserId?: string | null;
  /** Reply to a comment: `parent` is the top-level comment, `mention` who is being answered. */
  /** `mentionId`: who `mention` is, so the reply can mention them properly. */
  onReply: (parent: T, mention: string | null, mentionId?: string) => void;
  onDelete?: (id: string) => void;
  onEdit?: (id: string, content: string) => Promise<void> | void;
  /** How many top-level comments to show before "View more comments". */
  initialCount?: number;
  /** A thread to open (e.g. the one you just replied in). */
  openThreadId?: string | null;
  /**
   * Show the newest comments (just above the comment box), with "View previous comments" on top,
   * as under a post in Facebook's feed. Otherwise the oldest show first.
   */
  latest?: boolean;
  /** Post comments: "Like" under each comment with its count (lib/comment-likes). */
  likes?: CommentLikes | null;
  /** A "Top comments / Newest" switch above the list (post comments, as on Facebook). */
  sortable?: boolean;
  className?: string;
}

const REPLY_PAGE = 5;

const ago = (iso: string | null) => {
  const s = formatDistanceToNowStrict(toDate(iso));
  // "5 minutes" → "5m", "2 hours" → "2h", as on Instagram and Facebook.
  const [n, unit] = s.split(" ");
  if (unit?.startsWith("second")) return "now";
  return `${n}${unit?.[0] === "m" && unit.startsWith("mo") ? "mo" : unit?.[0] ?? ""}`;
};

const authorId = (c: ThreadComment) => c.profiles.id ?? c.user_id ?? "";

/**
 * Comments with their replies folded away, as on Instagram and TikTok: each comment shows
 * "View 12 replies", which opens 5 at a time, so a comment with 300 replies doesn't become one
 * endless column. Replies to replies stay in the same thread, starting with "@Name".
 */
export function CommentThread<T extends ThreadComment>({
  comments,
  currentUserId,
  onReply,
  onDelete,
  onEdit,
  initialCount = 3,
  openThreadId,
  latest = false,
  likes,
  sortable = false,
  className,
}: CommentThreadProps<T>) {
  // Top: most liked and replied-to first. Newest: the latest first.
  const [sortMode, setSortMode] = useState<"top" | "newest">("top");
  // Deleting a comment hides it at once with "Comment deleted · Undo" (and its replies with it);
  // it's really deleted 5 seconds later, or as the app closes.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const deleteWithUndo = onDelete && ((id: string) => {
    setHidden((prev) => new Set(prev).add(id));
    deleteLater(`comment:${id}`, 5000, { run: () => onDelete(id) });
    toast({
      title: "Comment deleted",
      duration: 5000,
      action: (
        <ToastAction
          altText="Undo delete"
          onClick={() => {
            cancelDelete(`comment:${id}`);
            setHidden((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }}
        >
          Undo
        </ToastAction>
      ),
    });
  });
  const visible = useMemo(
    () => (hidden.size ? comments.filter((c) => !hidden.has(c.id) && !(c.parent_id && hidden.has(c.parent_id))) : comments),
    [comments, hidden],
  );

  const { topLevel, repliesOf } = useMemo(() => {
    const ids = new Set(visible.map((c) => c.id));
    const top: T[] = [];
    const replies = new Map<string, T[]>();
    for (const c of visible) {
      // A reply whose parent is gone (deleted) shows as a normal comment.
      if (c.parent_id && ids.has(c.parent_id)) {
        const list = replies.get(c.parent_id) ?? [];
        list.push(c);
        replies.set(c.parent_id, list);
      } else {
        top.push(c);
      }
    }
    if (sortable) {
      const time = (c: T) => (c.created_at ? Date.parse(c.created_at) : 0);
      const score = (c: T) => (likes?.count(c.id) ?? 0) + (replies.get(c.id)?.length ?? 0);
      // Array.sort is stable, so ties keep their order (oldest first for Top).
      top.sort(sortMode === "newest" ? (a, b) => time(b) - time(a) : (a, b) => score(b) - score(a));
    }
    return { topLevel: top, repliesOf: replies };
  }, [visible, sortable, sortMode, likes]);
  // Sorted lists read from the top; otherwise the latest stay at the bottom, as in a chat.
  const fromEnd = latest && !sortable;

  const [shownTop, setShownTop] = useState(initialCount);
  // How many replies are showing for each thread (missing = folded).
  const [shownReplies, setShownReplies] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    if (!openThreadId) return;
    setShownReplies((s) => ({ ...s, [openThreadId]: Math.max(s[openThreadId] ?? 0, (repliesOf.get(openThreadId)?.length ?? 0)) }));
  }, [openThreadId, repliesOf]);

  const shownCount = Math.max(shownTop, 0);
  const visibleTop = fromEnd ? topLevel.slice(Math.max(topLevel.length - shownCount, 0)) : topLevel.slice(0, shownCount);
  const hiddenTop = topLevel.length - visibleTop.length;
  const moreButton = hiddenTop > 0 && (
    <button
      type="button"
      className="text-sm font-semibold text-muted-foreground hover:text-foreground"
      onClick={() => setShownTop((n) => n + 10)}
    >
      {fromEnd
        ? "View previous comments"
        : `View ${Math.min(hiddenTop, 10) === hiddenTop ? hiddenTop : 10} more ${hiddenTop === 1 ? "comment" : "comments"}`}
    </button>
  );

  const renderComment = (c: T, parent: T, isReply: boolean) => {
    const mine = !!currentUserId && authorId(c) === currentUserId;
    const name = c.profiles.full_name || "Anonymous";
    const profileLink = authorId(c) ? `/profile/${authorId(c)}` : undefined;
    const isEditing = editing?.id === c.id;
    // Your comment shows straight away, faded, until it's saved.
    const sending = c.id.startsWith("temp-");
    return (
      <div key={c.id} className={cn("flex gap-2", sending && "opacity-60 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1")}>
        {profileLink ? (
          <Link to={profileLink} className="flex-shrink-0">
            <Avatar className={isReply ? "h-7 w-7" : "h-8 w-8"}>
              <AvatarImage src={c.profiles.avatar_url || undefined} />
              <AvatarFallback className="bg-secondary text-[10px]">{name[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
          </Link>
        ) : (
          <Avatar className={cn("flex-shrink-0", isReply ? "h-7 w-7" : "h-8 w-8")}>
            <AvatarImage src={c.profiles.avatar_url || undefined} />
            <AvatarFallback className="bg-secondary text-[10px]">{name[0]?.toUpperCase()}</AvatarFallback>
          </Avatar>
        )}
        <div className="min-w-0 flex-1">
          <div className="inline-block max-w-full rounded-2xl bg-secondary px-3 py-2">
            {profileLink ? (
              <Link to={profileLink} className="block text-[13px] font-semibold hover:underline">{name}</Link>
            ) : (
              <p className="text-[13px] font-semibold">{name}</p>
            )}
            {isEditing ? (
              <div className="mt-1 min-w-[200px]">
                <Textarea
                  value={editing.text}
                  onChange={(e) => setEditing({ id: c.id, text: e.target.value })}
                  className="min-h-[36px] resize-none py-1 text-sm"
                  autoFocus
                />
                <div className="mt-1 flex gap-1">
                  <Button
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={!editing.text.trim()}
                    onClick={async () => { await onEdit?.(c.id, editing.text.trim()); setEditing(null); }}
                  >
                    Save
                  </Button>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setEditing(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              stickerId(c.content) ? (
                // A sticker sent from the app's comment box.
                <img src={stickerUrl(stickerId(c.content)!)} alt={stickerName(stickerId(c.content)!)} className="mt-1 h-24 w-24 object-contain" loading="lazy" />
              ) : (
                <p className="whitespace-pre-wrap break-words text-sm"><MentionText text={c.content} /></p>
              )
            )}
          </div>
          {sending ? (
            <p className="ml-3 mt-0.5 text-xs text-muted-foreground">{c.id.startsWith("temp-offline-") ? "Waiting for connection…" : "Sending…"}</p>
          ) : (
          <div className="ml-3 mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
            <span>{ago(c.created_at)}</span>
            {likes && currentUserId && (
              <button
                type="button"
                className={cn("font-semibold hover:text-foreground", likes.liked(c.id) && "text-primary hover:text-primary")}
                onClick={() => likes.toggle(c.id)}
                aria-pressed={likes.liked(c.id)}
              >
                Like
              </button>
            )}
            <button type="button" className="font-semibold hover:text-foreground" onClick={() => onReply(parent, isReply ? name : null, isReply ? authorId(c) || undefined : undefined)}>
              Reply
            </button>
            {mine && onEdit && !isReply && !isEditing && (
              <button type="button" className="font-semibold hover:text-foreground" onClick={() => setEditing({ id: c.id, text: plainMentions(c.content) })}>
                Edit
              </button>
            )}
            {mine && deleteWithUndo && (
              <button type="button" className="font-semibold hover:text-destructive" onClick={() => deleteWithUndo(c.id)}>
                Delete
              </button>
            )}
            {likes && (likes.count(c.id) > 0 || likes.byAuthor(c.id)) && (
              <span className="ml-auto flex items-center gap-1">
                {likes.byAuthor(c.id) && <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" aria-label="Liked by the author" />}
                {likes.count(c.id) > 0 && (
                  <span className="flex items-center gap-0.5 rounded-full bg-card px-1.5 py-0.5 shadow-sm ring-1 ring-border" aria-label={`${likes.count(c.id)} likes`}>
                    <ThumbsUp className="h-3 w-3 fill-primary text-primary" />
                    {likes.count(c.id)}
                  </span>
                )}
              </span>
            )}
          </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={cn("space-y-3", className)}>
      {sortable && topLevel.length > 1 && (
        <button
          type="button"
          onClick={() => setSortMode((m) => (m === "top" ? "newest" : "top"))}
          aria-label={sortMode === "top" ? "Sorted by top comments. Show newest first" : "Sorted by newest. Show top comments"}
          className="flex h-8 items-center gap-1 text-[13px] font-bold"
        >
          {sortMode === "top" ? "Top comments" : "Newest"}
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {fromEnd && moreButton}
      {visibleTop.map((c) => {
        const replies = repliesOf.get(c.id) ?? [];
        const shown = shownReplies[c.id] ?? 0;
        const remaining = replies.length - shown;
        return (
          <div key={c.id}>
            {renderComment(c, c, false)}
            {replies.length > 0 && (
              <div className="ml-10 mt-1.5 space-y-2">
                {replies.slice(0, shown).map((r) => renderComment(r, c, true))}
                <div className="flex items-center gap-3">
                  {remaining > 0 && (
                    <button
                      type="button"
                      className="flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground"
                      onClick={() => setShownReplies((s) => ({ ...s, [c.id]: shown + REPLY_PAGE }))}
                    >
                      <span className="h-px w-6 bg-muted-foreground/50" aria-hidden="true" />
                      {shown === 0
                        ? `View ${remaining} ${remaining === 1 ? "reply" : "replies"}`
                        : `View ${remaining} more ${remaining === 1 ? "reply" : "replies"}`}
                    </button>
                  )}
                  {shown > 0 && (
                    <button
                      type="button"
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground"
                      onClick={() => setShownReplies((s) => ({ ...s, [c.id]: 0 }))}
                    >
                      Hide replies
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!fromEnd && moreButton}
    </div>
  );
}
