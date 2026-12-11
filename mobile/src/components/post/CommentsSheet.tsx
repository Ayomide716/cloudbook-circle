import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { shortTime } from "@shared/time";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { useUpdatePost, type Post } from "@/lib/feed";
import { useMyProfile } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";
import { Avatar } from "../Avatar";
import { EmptyState } from "../EmptyState";
import { PressableScale } from "../PressableScale";
import { Sheet } from "../Sheet";
import { Skeleton } from "../Skeleton";
import { Text } from "../Text";
import { useToast } from "../Toast";

type Comment = {
  id: string;
  content: string;
  created_at: string | null;
  user_id: string;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
};

type Props = {
  /** A post's comments… */
  post?: Post | null;
  /** …or a reel's (reel_comments). */
  reelId?: string | null;
  userId: string;
  onClose: () => void;
  onAdded?: () => void;
};

/** A post's or a reel's comments in a sheet, with a field at the bottom to add yours. */
export function CommentsSheet({ post = null, reelId = null, userId, onClose, onAdded }: Props) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const update = useUpdatePost();
  const me = useMyProfile().data;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const targetId = reelId ?? post?.id ?? null;
  const key = [reelId ? "reel-comments" : "comments", targetId];
  const { data, isLoading } = useQuery({
    queryKey: key,
    enabled: !!targetId,
    queryFn: async () => {
      const select = "id, content, created_at, user_id, profiles:user_id (full_name, avatar_url)";
      const q = reelId
        ? supabase.from("reel_comments").select(select).eq("reel_id", reelId)
        : supabase.from("comments").select(select).eq("post_id", post!.id);
      const { data, error } = await q.order("created_at", { ascending: true });
      if (error) throw error;
      return data as unknown as Comment[];
    },
  });

  const send = async () => {
    const body = text.trim();
    if (!body || !targetId || sending) return;
    setSending(true);
    haptic.light();
    const temp: Comment = {
      id: `temp-${Date.now()}`,
      content: body,
      created_at: new Date().toISOString(),
      user_id: userId,
      profiles: { full_name: me?.full_name ?? "You", avatar_url: me?.avatar_url ?? null },
    };
    qc.setQueryData<Comment[]>(key, (c) => [...(c ?? []), temp]);
    setText("");
    const { error } = reelId
      ? await supabase.from("reel_comments").insert({ reel_id: reelId, user_id: userId, content: body })
      : await supabase.from("comments").insert({ post_id: post!.id, user_id: userId, content: body });
    setSending(false);
    if (error) {
      qc.setQueryData<Comment[]>(key, (c) => (c ?? []).filter((x) => x.id !== temp.id));
      setText(body);
      return toast.show(friendlyError(error), "error");
    }
    playSound("send");
    if (post) update(post.id, (p) => ({ ...p, comments: p.comments + 1 }));
    onAdded?.();
    qc.invalidateQueries({ queryKey: key });
  };

  return (
    <Sheet open={!!targetId} onClose={onClose} height={0.78}>
      <View style={[styles.title, { borderColor: colors.border }]}>
        <Text variant="sectionTitle">Comments</Text>
      </View>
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
        ) : (data ?? []).length === 0 ? (
          <EmptyState icon="MessageCircle" title="No comments yet" body="Start the conversation." />
        ) : (
          <FlashList
            data={data}
            keyExtractor={(c) => c.id}
            contentContainerStyle={{ paddingVertical: 8 }}
            renderItem={({ item, index }) => (
              <Animated.View entering={FadeInDown.delay(stagger(index)).duration(320).easing(ease.out)} style={styles.row}>
                <Avatar uri={item.profiles?.avatar_url} name={item.profiles?.full_name} size={34} />
                <View style={{ flex: 1 }}>
                  <View style={[styles.bubble, { backgroundColor: colors.secondary }]}>
                    <Text variant="name" style={{ fontSize: 14 }}>
                      {item.profiles?.full_name ?? "Someone"}
                    </Text>
                    <Text variant="body">{item.content}</Text>
                  </View>
                  <Text variant="second" tone="muted" style={{ marginLeft: 12, marginTop: 3, fontSize: 12 }}>
                    {item.id.startsWith("temp-") ? "Sending…" : shortTime(item.created_at)}
                  </Text>
                </View>
              </Animated.View>
            )}
          />
        )}
      </View>
      <View style={[styles.composer, { borderColor: colors.border }]}>
        <Avatar uri={me?.avatar_url} name={me?.full_name} size={32} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Write a comment"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          multiline
          style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
        />
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!text.trim()}
          onPress={send}
          scaleTo={0.88}
          style={[styles.send, { backgroundColor: text.trim() ? colors.foreground : colors.secondary }]}
        >
          <Icon name="Send" size={18} color={text.trim() ? colors.background : colors.mutedForeground} />
        </PressableScale>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { alignItems: "center", paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: "row", gap: 10, paddingHorizontal: space.page, paddingVertical: 6 },
  bubble: { borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, alignSelf: "flex-start", maxWidth: "100%" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: space.page,
    paddingTop: 8,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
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
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
