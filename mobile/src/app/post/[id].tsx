import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { Screen } from "@/components/Screen";
import { PostSkeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/EmptyState";
import { cachedPost, fetchPost, type Post } from "@/lib/feed";
import { useUserId } from "@/lib/session";

/** One post on its own page. */
export default function PostPage() {
  // `comments`: opened from an alert about a comment, so the comments open at that person's comment.
  const { id, comments: at } = useLocalSearchParams<{ id: string; comments?: string }>();
  const userId = useUserId()!;
  const [comments, setComments] = useState<Post | null>(null);
  const qc = useQueryClient();
  // Opens at once with the copy the feed already has, then checks the server for the latest.
  const q = useQuery({
    queryKey: ["post", id],
    queryFn: () => fetchPost(id, userId),
    initialData: () => cachedPost(qc, id),
    initialDataUpdatedAt: 0,
  });
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!at || !q.data || opened.current === `${id}:${at}`) return;
    opened.current = `${id}:${at}`;
    setComments(q.data);
  }, [at, q.data, id]);
  return (
    <Screen title="Post" back>
      {q.isLoading ? (
        <PostSkeleton />
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <EmptyState
          icon="FileQuestion"
          title="This post is gone"
          body="It may have been deleted, or it disappeared after its time was up."
        />
      ) : (
        <View>
          <PostCard post={q.data} userId={userId} onComments={setComments} videoAlwaysActive />
        </View>
      )}
      <CommentsSheet
        post={comments}
        userId={userId}
        focus={at && at !== "1" ? at : null}
        onClose={() => setComments(null)}
      />
    </Screen>
  );
}
