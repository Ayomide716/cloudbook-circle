import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useClosesMini } from "@/lib/mini-player";
import { router, useLocalSearchParams } from "expo-router";
import { useVideoPlayer } from "@/lib/video-player";
import { EmberPlayer } from "@/components/video/EmberPlayer";
import { resumeAt, saveProgress } from "@/lib/watch-progress";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { compactCount, shortTime } from "@shared/time";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { TaggedText } from "@/components/TaggedText";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useSaveOffline } from "@/components/useSaveOffline";
import { VideoCover } from "@/components/video/VideoCover";
import { friendlyError } from "@/lib/errors";
import { playable } from "@/lib/offline";
import { useFriendActions, useRelation } from "@/lib/people";
import { countViews, minutes, useUpNext, useWatch, useWatchVideo } from "@/lib/places";
import { notInterested, useWatchLog } from "@/lib/views";
import { useEvent } from "expo";
import { useUserId } from "@/lib/session";
import { EmberShareSheet } from "@/components/reshare/EmberShareSheet";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space } from "@/theme/tokens";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type WatchComment = {
  id: string;
  content: string;
  created_at: string;
  user_id: string;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
};

/**
 * One video, laid out like YouTube's watch page in Ember's own look: the player, the title and
 * views, the person who posted it with Add friend, a row of actions (like, share, save for
 * offline), the comments, then more videos to watch next.
 */
export default function WatchVideo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId()!;
  const [sharing, setSharing] = useState(false);
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  useSystemBars({ icons: "light" });
  const all = useWatch().data ?? [];
  const listed = all.find((x) => x.id === id);
  const single = useWatchVideo(id, !!listed);
  const v = listed ?? single.data ?? undefined;
  const upNext = useUpNext(id);
  const player = useVideoPlayer(playable(v?.video_url) ?? null, (p) => {
    p.timeUpdateEventInterval = 1;
    p.play();
  });
  useClosesMini(player);
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  // For You: how much of this video you watched, saved when you leave it.
  useWatchLog("watch", v?.id, true, currentTime, player.duration || 0);
  const [nope, setNope] = useState(false);
  const dismiss = async (creator: boolean) => {
    setNope(false);
    if (!v) return;
    try {
      await notInterested("watch", v.id, creator ? { creator: v.user_id } : undefined);
      qc.invalidateQueries({ queryKey: ["watch"] });
      toast.show(creator ? `You'll see fewer videos from ${v.profiles?.full_name ?? "them"}` : "Got it. You'll see fewer like this.");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };
  const offline = useSaveOffline(v ? { url: v.video_url, title: v.title, thumb: v.thumbnail_url, kind: "watch", id: v.id } : null);
  const relation = useRelation(me, v?.user_id);
  const friend = useFriendActions(me);
  const [more, setMore] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  useEffect(() => {
    if (v && me) countViews(me, v.id);
  }, [v, me]);

  const likes = useQuery({
    queryKey: ["watch-likes", id, me],
    queryFn: async () => {
      const [{ count }, { data: mine }] = await Promise.all([
        supabase.from("watch_likes").select("id", { count: "exact", head: true }).eq("video_id", id),
        supabase.from("watch_likes").select("id").eq("video_id", id).eq("user_id", me).maybeSingle(),
      ]);
      return { count: count ?? 0, mine: !!mine };
    },
  });
  const toggleLike = async () => {
    const was = likes.data ?? { count: 0, mine: false };
    qc.setQueryData(["watch-likes", id, me], { count: Math.max(0, was.count + (was.mine ? -1 : 1)), mine: !was.mine });
    const { error } = was.mine
      ? await supabase.from("watch_likes").delete().eq("video_id", id).eq("user_id", me)
      : await supabase.from("watch_likes").insert({ video_id: id, user_id: me });
    if (error) {
      qc.setQueryData(["watch-likes", id, me], was);
      toast.show(friendlyError(error), "error");
    }
  };

  const comments = useQuery({
    queryKey: ["watch-comments", id],
    queryFn: async (): Promise<WatchComment[]> => {
      const { data, error } = await supabase
        .from("watch_comments")
        .select("id, content, created_at, user_id, profiles:user_id (full_name, avatar_url)")
        .eq("video_id", id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as WatchComment[];
    },
  });

  const rel = relation.data?.relation;
  const next = upNext.data?.length ? upNext.data : all.filter((x) => x.id !== id).slice(0, 12);
  const first = comments.data?.[0];

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <View style={{ backgroundColor: "#000", paddingTop: insets.top }}>
        <EmberPlayer
          key={v?.id ?? "loading"}
          player={player}
          title={v?.title}
          width={width}
          height={(width * 9) / 16}
          startAt={resumeAt(v?.id)}
          onProgress={(at, d) => saveProgress(v?.id, at, d)}
          corner={<BackButton glass />}
          upNext={
            next[0]
              ? {
                  title: next[0].title,
                  thumb: next[0].thumbnail_url,
                  onPlay: () => router.replace({ pathname: "/watch/[id]", params: { id: next[0].id } }),
                }
              : null
          }
        />
      </View>
      {v && (
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}>
          <Pressable onPress={() => setMore((m) => !m)} style={{ paddingHorizontal: space.page, paddingTop: 12, gap: 4 }}>
            <TaggedText variant="name" style={{ fontSize: 18, lineHeight: 24 }} numberOfLines={more ? undefined : 2}>
              {v.title}
            </TaggedText>
            <Text variant="second" tone="muted">
              {`${compactCount(v.views_count ?? 0)} views · ${shortTime(v.created_at)}`}
              {v.description ? (more ? "  less" : "  ...more") : ""}
            </Text>
            {more && !!v.description && (
              <View style={[styles.description, { backgroundColor: colors.secondary }]}>
                <TaggedText variant="body">{v.description}</TaggedText>
              </View>
            )}
          </Pressable>

          <View style={styles.channel}>
            <Pressable
              style={styles.channelWho}
              onPress={() => router.push({ pathname: "/profile/[id]", params: { id: v.user_id } })}
              accessibilityRole="button"
            >
              <Avatar uri={v.profiles?.avatar_url} name={v.profiles?.full_name ?? "Someone"} size={38} />
              <Text variant="name" numberOfLines={1} style={{ flexShrink: 1 }}>
                {v.profiles?.full_name ?? "Someone"}
              </Text>
            </Pressable>
            {rel === "none" ? (
              <Button
                label="Add friend"
                size="md"
                variant="ink"
                onPress={() =>
                  friend
                    .request(v.user_id)
                    .then(() => toast.show("Friend request sent"))
                    .catch((e) => toast.show(friendlyError(e), "error"))
                }
              />
            ) : rel === "friends" ? (
              <Button label="Message" variant="soft" onPress={() => router.push({ pathname: "/chat/[id]", params: { id: v.user_id } })} />
            ) : rel === "sent" ? (
              <Button label="Requested" variant="soft" disabled />
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
            <Action
              icon="ThumbsUp"
              solid={!!likes.data?.mine}
              label={likes.data?.count ? compactCount(likes.data.count) : "Like"}
              onPress={toggleLike}
            />
            <Action icon="Share" label="Share" onPress={() => setSharing(true)} />
            <Action
              icon={offline.saved ? "CheckCircle" : "Download"}
              label={offline.pct !== null ? `${Math.round(offline.pct * 100)}%` : offline.saved ? "Saved" : "Save offline"}
              onPress={offline.toggle}
            />
            <Action icon="MessageCircle" label="Comment" onPress={() => setCommentsOpen(true)} />
            {v.user_id !== me && <Action icon="EyeOff" label="Not interested" onPress={() => setNope(true)} />}
          </ScrollView>

          <Pressable
            onPress={() => setCommentsOpen(true)}
            style={[styles.commentsCard, { backgroundColor: colors.secondary }]}
            accessibilityRole="button"
          >
            <Text variant="name">
              Comments <Text tone="muted">{comments.data?.length ? compactCount(comments.data.length) : ""}</Text>
            </Text>
            {first ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Avatar uri={first.profiles?.avatar_url} name={first.profiles?.full_name ?? "Someone"} size={24} />
                <Text variant="second" numberOfLines={2} style={{ flex: 1 }}>
                  {first.content}
                </Text>
              </View>
            ) : (
              <Text variant="second" tone="muted">
                Be the first to comment
              </Text>
            )}
          </Pressable>

          {next.length > 0 && (
            <View style={{ gap: 18, marginTop: 18 }}>
              {next.map((n) => (
                <Pressable
                  key={n.id}
                  onPress={() => router.replace({ pathname: "/watch/[id]", params: { id: n.id } })}
                  accessibilityRole="button"
                >
                  <View style={{ width, height: (width * 9) / 16, backgroundColor: "#111" }}>
                    <VideoCover id={n.id} url={n.video_url} thumb={n.thumbnail_url} title={n.title} />
                    {!!n.duration && (
                      <View style={styles.duration}>
                        <Text style={styles.durationText} color="#fff">
                          {minutes(n.duration)}
                        </Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.nextMeta}>
                    <Avatar uri={n.profiles?.avatar_url} name={n.profiles?.full_name ?? "Someone"} size={34} />
                    <View style={{ flex: 1 }}>
                      <Text variant="name" numberOfLines={2}>
                        {n.title}
                      </Text>
                      <Text variant="second" tone="muted" numberOfLines={1}>
                        {[n.profiles?.full_name, `${compactCount(n.views_count ?? 0)} views`, shortTime(n.created_at)]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      )}
      <WatchComments id={id} me={me} open={commentsOpen} onClose={() => setCommentsOpen(false)} list={comments.data ?? []} />
      <Sheet open={nope} onClose={() => setNope(false)} height="fit">
        <View style={{ paddingHorizontal: space.page, gap: 4, paddingBottom: 8 }}>
          <Pressable onPress={() => dismiss(false)} style={{ paddingVertical: 14 }} accessibilityRole="button">
            <Text variant="body">Not interested in this video</Text>
            <Text variant="second" tone="muted">
              You'll see fewer videos like it
            </Text>
          </Pressable>
          <Pressable onPress={() => dismiss(true)} style={{ paddingVertical: 14 }} accessibilityRole="button">
            <Text variant="body">Don't recommend {v?.profiles?.full_name?.split(" ")[0] ?? "this creator"}</Text>
            <Text variant="second" tone="muted">
              Their videos won't be suggested to you
            </Text>
          </Pressable>
        </View>
      </Sheet>
      {!!v && (
        <EmberShareSheet
          item={{ kind: "watch", id: v.id, ownerId: v.user_id, title: v.title }}
          me={me}
          open={sharing}
          onClose={() => setSharing(false)}
        />
      )}
    </View>
  );
}

function Action({ icon, label, onPress, solid }: { icon: IconName; label: string; onPress: () => void; solid?: boolean }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      scaleTo={0.94}
      onPress={onPress}
      style={[styles.action, { backgroundColor: colors.secondary }]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={18} color={colors.foreground} solid={solid} />
      <Text variant="chip">{label}</Text>
    </PressableScale>
  );
}

function WatchComments({
  id,
  me,
  open,
  onClose,
  list,
}: {
  id: string;
  me: string;
  open: boolean;
  onClose: () => void;
  list: WatchComment[];
}) {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    const { error } = await supabase.from("watch_comments").insert({ video_id: id, user_id: me, content: body });
    if (error) {
      setText(body);
      return toast.show(friendlyError(error), "error");
    }
    qc.invalidateQueries({ queryKey: ["watch-comments", id] });
  };
  return (
    <Sheet open={open} onClose={onClose} height={0.6} expandTo={0.92} keyboard="inset">
      <View style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.page, gap: 16, paddingBottom: 12 }}>
          {list.length === 0 && (
            <Text variant="second" tone="muted" style={{ textAlign: "center", marginTop: 20 }}>
              No comments yet. Start the conversation.
            </Text>
          )}
          {list.map((c) => (
            <View key={c.id} style={{ flexDirection: "row", gap: 10 }}>
              <Avatar uri={c.profiles?.avatar_url} name={c.profiles?.full_name ?? "Someone"} size={32} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="second" tone="muted">
                  {`${c.profiles?.full_name ?? "Someone"} · ${shortTime(c.created_at)}`}
                </Text>
                <TaggedText
                  variant="body"
                  onTag={(tag) => {
                    onClose();
                    setTimeout(() => router.push({ pathname: "/hashtag/[tag]", params: { tag: tag.toLowerCase() } }), 260);
                  }}
                >
                  {c.content}
                </TaggedText>
              </View>
            </View>
          ))}
        </ScrollView>
        <View style={[styles.composer, { borderColor: colors.border }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Add a comment"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
            multiline
          />
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Send comment"
            scaleTo={0.9}
            onPress={send}
            style={[styles.send, { backgroundColor: text.trim() ? colors.foreground : colors.secondary }]}
          >
            <Icon name="Send" size={18} color={text.trim() ? colors.background : colors.mutedForeground} />
          </PressableScale>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  back: { position: "absolute", left: 12 },
  description: { borderRadius: radius.card, padding: 12, marginTop: 8 },
  channel: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingTop: 14 },
  channelWho: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  actions: { gap: 8, paddingHorizontal: space.page, paddingVertical: 14 },
  action: { flexDirection: "row", alignItems: "center", gap: 7, height: 36, paddingHorizontal: 14, borderRadius: 18 },
  commentsCard: { marginHorizontal: space.page, borderRadius: radius.card, padding: 12, gap: 8 },
  duration: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  durationText: { fontSize: 12, fontFamily: "Figtree-SemiBold" },
  nextMeta: { flexDirection: "row", gap: 10, paddingHorizontal: space.page, paddingTop: 10 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, minHeight: 40, maxHeight: 110, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 15 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
