/**
 * Memories: your own posts from this day in earlier years. Share one again (to your feed, a
 * story or a chat), or hide it so it never comes back. Morning reminders can be turned off here.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import Animated, { FadeInDown, FadeOut, LinearTransition } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { EmberShareSheet } from "@/components/reshare/EmberShareSheet";
import { Screen } from "@/components/Screen";
import { PostSkeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import type { Post } from "@/lib/feed";
import { useMemories, yearsAgo } from "@/lib/memories";
import { getPrefs, setPref, usePrefs } from "@/lib/prefs";
import { scheduleReminders } from "@/lib/reminders";
import { useUserId } from "@/lib/session";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

export default function Memories() {
  const me = useUserId()!;
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const prefs = usePrefs();
  const q = useMemories(me);
  const [comments, setComments] = useState<Post | null>(null);
  const [sharing, setSharing] = useState<Post | null>(null);
  const hidden = new Set(prefs.hiddenMemories);
  const list = (q.data ?? []).filter((m) => !hidden.has(m.post.id));
  const today = new Date().toLocaleDateString(undefined, { day: "numeric", month: "long" });

  const hide = (id: string) => {
    setPref("hiddenMemories", [...getPrefs().hiddenMemories, id].slice(-500));
    toast.show("You won't see this memory again");
    qc.invalidateQueries({ queryKey: ["memories", me] });
  };

  return (
    <Screen title="Memories" back>
      <View style={{ paddingHorizontal: space.page, paddingTop: 8, paddingBottom: 4 }}>
        <Text style={styles.kicker} color={colors.primary}>
          On this day · {today}
        </Text>
      </View>
      {q.isLoading ? (
        <PostSkeleton />
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="History"
          title="No memories today"
          body="When you've posted on this date in an earlier year, it shows up here."
        />
      ) : (
        list.map((m, i) => (
          <Animated.View
            key={m.post.id}
            entering={FadeInDown.delay(i * 60).duration(320)}
            exiting={FadeOut.duration(200)}
            layout={LinearTransition}
            style={{ marginBottom: 12 }}
          >
            <Text style={styles.years} numberOfLines={1}>
              {yearsAgo(m.years)}
            </Text>
            <PostCard post={m.post} userId={me} onComments={setComments} />
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Button label="Share again" icon="Share2" variant="soft" full onPress={() => setSharing(m.post)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Hide this" icon="EyeOff" variant="outline" full onPress={() => hide(m.post.id)} />
              </View>
            </View>
          </Animated.View>
        ))
      )}
      <View style={[styles.setting, { borderColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }}>Morning reminder</Text>
          <Text variant="second" tone="muted">
            A note at 9:30 AM on days you have memories.
          </Text>
        </View>
        <Switch
          value={prefs.memoryReminders}
          onValueChange={(v) => {
            setPref("memoryReminders", v);
            scheduleReminders(me, true).catch(() => {});
          }}
          trackColor={{ true: colors.primary }}
        />
      </View>
      <CommentsSheet post={comments} userId={me} onClose={() => setComments(null)} />
      {sharing && (
        <EmberShareSheet
          item={{
            kind: "post",
            id: sharing.id,
            ownerId: sharing.user_id,
            author: sharing.author.name,
            content: sharing.content,
            photo: sharing.image_urls[0] ?? null,
            audience: sharing.audience ?? "public",
          }}
          me={me}
          open
          onClose={() => setSharing(null)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  kicker: { fontFamily: fonts.sansSemiBold, fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase" },
  years: { fontFamily: fonts.serif, fontSize: 22, paddingHorizontal: space.page, paddingTop: 12, paddingBottom: 6 },
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: space.page, paddingTop: 4 },
  setting: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: space.page,
    marginTop: 12,
    marginBottom: 24,
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
