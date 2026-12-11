import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { groupMeta, joinGroup, leaveGroup, useGroupPosts, useGroups } from "@/lib/places";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";

/** A group: its cover, what it's about, Join or Leave, and its posts, with a box to post in it. */
export default function GroupPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId()!;
  const profile = useMyProfile().data;
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const g = useGroups(me).data?.find((x) => x.id === id);
  const canSee = !!g && (g.member || !g.is_private);
  const posts = useGroupPosts(id, canSee);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    haptic.light();
    try {
      await fn();
      toast.show(done);
      qc.invalidateQueries({ queryKey: ["groups", me] });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const post = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    haptic.light();
    const { error } = await supabase.from("group_posts").insert({ group_id: id, user_id: me, content: body });
    if (error) {
      setText(body);
      return toast.show(friendlyError(error), "error");
    }
    playSound("posted");
    qc.invalidateQueries({ queryKey: ["group-posts", id] });
  };

  return (
    <Screen title={g?.name ?? "Group"} back>
      {!g ? (
        <View style={{ gap: 12 }}>
          <Skeleton w="100%" h={160} r={16} />
          <Skeleton w={220} h={20} />
        </View>
      ) : (
        <>
          <View style={[styles.cover, { backgroundColor: colors.secondary }]}>
            {g.image_url ? (
              <Image source={{ uri: g.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <Icon name="UsersRound" size={36} color={colors.mutedForeground} />
            )}
          </View>
          <Text variant="second" tone="muted" style={{ marginTop: 12 }}>
            {groupMeta(g)}
          </Text>
          {!!g.description && (
            <Text variant="body" style={{ marginTop: 8 }}>
              {g.description}
            </Text>
          )}
          <View style={{ marginTop: 14 }}>
            {g.member ? (
              <Button
                label="Leave group"
                icon="LogOut"
                variant="soft"
                loading={busy}
                onPress={() => act(() => leaveGroup(me, g.id), `You left ${g.name}`)}
              />
            ) : g.requested ? (
              <Text variant="second" tone="muted">
                Request sent. An admin will let you in.
              </Text>
            ) : (
              <Button
                label={g.is_private ? "Ask to join" : "Join group"}
                icon="UserPlus"
                loading={busy}
                onPress={() => act(() => joinGroup(me, g), g.is_private ? "Request sent" : `You joined ${g.name}`)}
              />
            )}
          </View>

          {g.member && (
            <View style={[styles.composer, { borderColor: colors.border }]}>
              <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={36} />
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={`Post in ${g.name}`}
                placeholderTextColor={colors.mutedForeground}
                selectionColor={colors.primary}
                multiline
                style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
              />
              {!!text.trim() && (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Post"
                  scaleTo={0.88}
                  onPress={post}
                  style={[styles.send, { backgroundColor: colors.foreground }]}
                >
                  <Icon name="Send" size={17} color={colors.background} />
                </PressableScale>
              )}
            </View>
          )}

          {!canSee ? (
            <EmptyState icon="Lock" title="This group is private" body="Join to see its posts and who's in it." />
          ) : posts.isLoading ? null : (posts.data ?? []).length === 0 ? (
            <EmptyState
              icon="FileText"
              title="No posts yet"
              body={g.member ? "Start the first conversation." : "Join to start the first conversation."}
            />
          ) : (
            posts.data!.map((p, i) => (
              <Animated.View
                key={p.id}
                entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)}
                style={[styles.post, { borderColor: colors.border }]}
              >
                <View style={styles.author}>
                  <Avatar uri={p.profiles?.avatar_url} name={p.profiles?.full_name} size={36} />
                  <View>
                    <Text variant="name">{p.profiles?.full_name ?? "Someone"}</Text>
                    <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                      {shortTime(p.created_at)}
                    </Text>
                  </View>
                </View>
                {!!p.content && <Text variant="body">{p.content}</Text>}
                {!!p.image_url && <Image source={{ uri: p.image_url }} style={styles.photo} contentFit="cover" />}
              </Animated.View>
            ))
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  cover: { height: 170, borderRadius: radius.card, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingVertical: 14,
    marginTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
  post: {
    paddingVertical: 14,
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -space.page,
    paddingHorizontal: space.page,
  },
  author: { flexDirection: "row", alignItems: "center", gap: 10 },
  photo: { height: 220, borderRadius: radius.card, marginTop: 4 },
});
