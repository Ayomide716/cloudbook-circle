import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { Screen } from "@/components/Screen";
import { PostSkeleton } from "@/components/Skeleton";
import { fetchSavedPosts, type Post } from "@/lib/feed";
import { useUserId } from "@/lib/session";

/** The posts you saved, newest save first. Unsave from the post's own Save button. */
export default function Saved() {
  const me = useUserId()!;
  const [comments, setComments] = useState<Post | null>(null);
  const q = useQuery({ queryKey: ["post-list", "saved", me], queryFn: () => fetchSavedPosts(me) });
  const posts = (q.data ?? []).filter((p) => p.saved);
  return (
    <Screen title="Saved" back>
      {q.isLoading ? (
        <PostSkeleton />
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : posts.length === 0 ? (
        <EmptyState icon="Bookmark" title="Nothing saved yet" body="Tap Save on a post to keep it here for later." />
      ) : (
        posts.map((p) => <PostCard key={p.id} post={p} userId={me} onComments={setComments} />)
      )}
      <CommentsSheet post={comments} userId={me} onClose={() => setComments(null)} />
    </Screen>
  );
}
