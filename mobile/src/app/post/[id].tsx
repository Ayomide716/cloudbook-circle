import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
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
  const { id } = useLocalSearchParams<{ id: string }>();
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
      <CommentsSheet post={comments} userId={userId} onClose={() => setComments(null)} />
    </Screen>
  );
}
