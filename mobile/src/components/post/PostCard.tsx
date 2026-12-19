import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { ProBadge } from "@/components/ProBadge";
import { Image } from "expo-image";
import { memo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { compactCount, shortTime } from "@shared/time";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { unhidePost, useHiddenPosts } from "@/lib/hidden";
import { saveReaction, setSaved, toggleReaction, useUpdatePost, type Post } from "@/lib/feed";
import { playSound } from "@/lib/sounds";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space, spring } from "@/theme/tokens";
import { openProfile, prefetchProfile } from "@/lib/nav";
import { Avatar } from "../Avatar";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";
import { useToast } from "../Toast";
import { HeartBurst } from "./HeartBurst";
import { PostOptions } from "./PostOptions";
import { PhotoGrid } from "./PhotoGrid";
import { MediaViewer, type Viewing } from "../chat/MediaViewer";
import { EmberShareSheet } from "../reshare/EmberShareSheet";
import { PollView } from "./PollView";
import { PostText } from "./PostText";
import { GestureDetector, ReactionRow, useReactionPicker } from "./ReactionBar";
import { FeedVideo } from "./FeedVideo";
import { reactionImage, reactionLabel } from "./reactions";
import { likedByText, ReactionsSheet } from "./ReactionsSheet";

type Props = {
  post: Post;
  userId: string;
  onComments: (post: Post) => void;
  /** The post's own page: its video plays at once. */ videoAlwaysActive?: boolean;
};

/**
 * A post: name, place and time; the words (a larger serif when they stand alone, a quote card
 * on a colour); photos; a poll. Under it the reaction and comment counts, then Like, Comment,
 * Share and Save. Like is a tap with a heart pop; hold it for the reaction faces.
 */
export const PostCard = memo(function PostCard({ post, userId, onComments, videoAlwaysActive = false }: Props) {
  const { colors } = useTheme();
  const toast = useToast();
  const update = useUpdatePost();
  const qc = useQueryClient();
  const [burst, setBurst] = useState(0);
  const [options, setOptions] = useState(false);
  // A tap on a photo: full screen, swiping through all of the post's photos.
  const [viewing, setViewing] = useState<Viewing>(null);
  const [sharing, setSharing] = useState(false);
  const hiddenPosts = useHiddenPosts();
  const pop = useSharedValue(1);

  const photos = post.image_urls;
  const standalone = !post.video_url && photos.length === 0 && !post.poll;
  const [reactorsOpen, setReactorsOpen] = useState(false);
  const total = Object.values(post.reactions).reduce((a, b) => a + b, 0);
  const faces = Object.entries(post.reactions)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([t]) => t);

  // The newest post, so quick taps in a row each see the last one's result.
  const latest = useRef(post);
  latest.current = post;
  // Every tap shows at once; the database follows one write at a time to whatever the last tap
  // chose, so quick taps are never dropped and the heart always matches what's saved.
  const saved = useRef<string | null | undefined>(undefined);
  const syncing = useRef(false);
  const sync = async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      while (saved.current !== latest.current.myReaction) {
        const from = saved.current ?? null;
        const to = latest.current.myReaction;
        try {
          await saveReaction(post.id, userId, from, to ?? from ?? "like");
          saved.current = to;
        } catch (e) {
          // Put the post back as the database has it.
          const back = from;
          const restore = (p: Post) => (p.myReaction === back ? p : toggleReaction(p, back ?? p.myReaction ?? "like"));
          update(post.id, restore);
          latest.current = restore(latest.current);
          saved.current = back;
          toast.show(friendlyError(e), "error");
          break;
        }
      }
    } finally {
      syncing.current = false;
    }
  };

  const react = (type: string) => {
    if (saved.current === undefined) saved.current = latest.current.myReaction;
    const adding = latest.current.myReaction !== type;
    update(post.id, (p) => toggleReaction(p, type));
    latest.current = toggleReaction(latest.current, type);
    if (adding) {
      pop.value = withSequence(withTiming(0.7, { duration: 70 }), withSpring(1, spring.snappy));
      haptic.like();
      playSound("like");
    }
    sync();
  };
  const picker = useReactionPicker(react, () => react(latest.current.myReaction ?? "like"));

  const likeWithHeart = () => {
    setBurst((b) => b + 1);
    if (!latest.current.myReaction) react("like");
    else haptic.like();
  };

  const saving = useRef(false);
  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    const next = !latest.current.saved;
    update(post.id, (p) => ({ ...p, saved: next }));
    try {
      await setSaved(post.id, userId, next);
      toast.show(next ? "Saved" : "Removed from saved", next ? "success" : "default");
      qc.invalidateQueries({ queryKey: ["post-list", "saved"] });
    } catch (e) {
      update(post.id, (p) => ({ ...p, saved: !next }));
      toast.show(friendlyError(e), "error");
    } finally {
      saving.current = false;
    }
  };

  const heart = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const liked = !!post.myReaction;

  if (hiddenPosts.has(post.id)) {
    return (
      <View style={[styles.hidden, { borderColor: colors.border, backgroundColor: colors.secondary }]}>
        <Icon name="EyeOff" size={18} color={colors.mutedForeground} />
        <Text variant="second" tone="muted" style={{ flex: 1 }}>
          Post hidden. You'll see fewer like it.
        </Text>
        <PressableScale accessibilityRole="button" hitSlop={8} onPress={() => unhidePost(post.id)}>
          <Text variant="chip" tone="primary">
            Undo
          </Text>
        </PressableScale>
      </View>
    );
  }

  return (
    <View style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <PressableScale
          scaleTo={0.96}
          accessibilityLabel={`${post.author.name}'s profile`}
          onPressIn={() => prefetchProfile(post.user_id)}
          onPress={() => openProfile(post.user_id)}
        >
          <Avatar uri={post.author.avatar} name={post.author.name} size={40} />
        </PressableScale>
        <View style={styles.who}>
          <View style={styles.nameRow}>
            <Text variant="name" numberOfLines={1} style={{ flexShrink: 1 }} onPress={() => openProfile(post.user_id)}>
              {post.author.name}
            </Text>
            {post.author.verified && <Icon name="BadgeCheck" size={15} color={colors.primary} solid />}
            <ProBadge id={post.user_id} size={14} />
          </View>
          {!!post.tags?.length && (
            <Text variant="second" tone="muted" numberOfLines={1}>
              with{" "}
              {post.tags.slice(0, 2).map((t, i) => (
                <Text key={t.id} variant="second" onPress={() => router.push({ pathname: "/profile/[id]", params: { id: t.id } })}>
                  {i ? " and " : ""}
                  {t.name}
                </Text>
              ))}
              {post.tags.length > 2 ? ` and ${post.tags.length - 2} more` : ""}
            </Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text variant="second" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {shortTime(post.created_at)}
              {post.edited ? " · Edited" : ""}
              {post.location ? ` · ${post.location}` : ""}
              {" ·"}
            </Text>
            <Icon name={post.audience === "friends" ? "Users" : "Globe"} size={13} color={colors.mutedForeground} />
          </View>
        </View>
        <PressableScale
          hitSlop={10}
          scaleTo={0.9}
          accessibilityLabel="More"
          onPress={() => {
            setOptions(true);
          }}
        >
          <Icon name="MoreHorizontal" size={22} color={colors.mutedForeground} />
        </PressableScale>
      </View>

      <PostText content={post.content} standalone={standalone} background={post.background} />

      {photos.length > 0 && !post.video_url && (
        <View>
          <PhotoGrid
            urls={photos}
            previews={post.image_previews}
            onDoubleTap={likeWithHeart}
            onOpen={(i) => setViewing({ uri: photos[i], video: false, gallery: photos, index: i })}
          />
          {burst > 0 && <HeartBurst key={burst} />}
        </View>
      )}
      {post.video_url && (
        <View>
          <FeedVideo postId={post.id} uri={post.video_url} alwaysActive={videoAlwaysActive} onDoubleTap={likeWithHeart} />
          {burst > 0 && <HeartBurst key={burst} />}
        </View>
      )}
      {post.poll && <PollView poll={post.poll} userId={userId} />}

      {(total > 0 || post.comments > 0 || (post.shares ?? 0) > 0) && (
        <View style={styles.counts}>
          {total > 0 ? (
            <PressableScale
              scaleTo={0.97}
              style={styles.faces}
              onPress={() => setReactorsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`${likedByText(post)} reacted. See who`}
            >
              {faces.map((t, i) =>
                // A like is a heart, as on the Like button; the other faces are their pictures.
                t === "like" ? (
                  <View
                    key={t}
                    style={[
                      styles.face,
                      styles.likeFace,
                      { marginLeft: i ? -5 : 0, borderColor: colors.background, backgroundColor: colors.primary },
                    ]}
                  >
                    <Icon name="Heart" size={11} color="#fff" solid />
                  </View>
                ) : (
                  <Image
                    key={t}
                    source={reactionImage(t)}
                    style={[styles.face, { marginLeft: i ? -5 : 0, borderColor: colors.background }]}
                  />
                )
              )}
              {!!post.friendLikers?.length && (
                <View style={styles.friendFaces}>
                  {post.friendLikers.slice(0, 3).map((f, i) => (
                    <View key={f.id} style={[styles.friendFace, { marginLeft: i ? -6 : 0, borderColor: colors.background }]}>
                      <Avatar uri={f.avatar} name={f.name} size={18} />
                    </View>
                  ))}
                </View>
              )}
              <Text variant="second" tone="muted" numberOfLines={1} style={{ marginLeft: 6, flexShrink: 1 }}>
                {likedByText(post)}
              </Text>
            </PressableScale>
          ) : (
            <View />
          )}
          {(post.comments > 0 || (post.shares ?? 0) > 0) && (
            <Text variant="second" tone="muted">
              {post.comments > 0 && (
                <Text variant="second" tone="muted" onPress={() => onComments(post)}>
                  {compactCount(post.comments)} {post.comments === 1 ? "comment" : "comments"}
                </Text>
              )}
              {post.comments > 0 && (post.shares ?? 0) > 0 ? " · " : ""}
              {(post.shares ?? 0) > 0 && (
                <Text variant="second" tone="muted" onPress={() => setSharing(true)}>
                  {compactCount(post.shares!)} {post.shares === 1 ? "share" : "shares"}
                </Text>
              )}
            </Text>
          )}
        </View>
      )}

      <View style={[styles.actions, { borderColor: colors.border }]}>
        {picker.open && <ReactionRow over={picker.over} onPick={react} onClose={picker.close} onBounds={picker.onBounds} />}
        <GestureDetector gesture={picker.gesture}>
          <View style={styles.action}>
            <Animated.View
              accessible
              accessibilityRole="button"
              accessibilityLabel={liked ? "Remove your reaction" : "Like"}
              accessibilityHint="Hold for more reactions"
              onAccessibilityTap={() => react(latest.current.myReaction ?? "like")}
              style={[styles.actionInner, picker.pressStyle]}
            >
              <Animated.View style={heart}>
                {post.myReaction && post.myReaction !== "like" ? (
                  <Image source={reactionImage(post.myReaction)} style={{ width: 22, height: 22 }} />
                ) : (
                  <Icon name="Heart" size={22} color={liked ? colors.primary : colors.foreground} solid={liked} />
                )}
              </Animated.View>
              <Text variant="chip" color={liked ? colors.primary : colors.foreground}>
                {post.myReaction && post.myReaction !== "like" ? reactionLabel(post.myReaction) : "Like"}
              </Text>
            </Animated.View>
          </View>
        </GestureDetector>
        <Action icon="MessageCircle" label="Comment" onPress={() => onComments(post)} />
        <Action icon="Share" label="Share" onPress={() => setSharing(true)} />
        <Action icon="Bookmark" label={post.saved ? "Saved" : "Save"} solid={post.saved} onPress={save} />
      </View>
      <MediaViewer
        item={
          viewing && {
            ...viewing,
            post: {
              name: post.author.name,
              caption: (post.content ?? "").replace(/@\[([^\]]+)\]\([^)]+\)/g, "@$1").trim(),
              likes: total,
              comments: post.comments,
              liked,
              onLike: () => react(latest.current.myReaction ?? "like"),
              onComments: () => onComments(post),
              onShare: () => setSharing(true),
            },
          }
        }
        onClose={() => setViewing(null)}
      />
      <EmberShareSheet
        item={{
          kind: "post",
          id: post.id,
          ownerId: post.user_id,
          author: post.author.name,
          content: post.content,
          photo: photos[0] ?? null,
          video: post.video_url ?? null,
          audience: post.audience ?? "public",
        }}
        me={userId}
        open={sharing}
        onClose={() => setSharing(false)}
      />
      <ReactionsSheet postId={reactorsOpen ? post.id : null} me={userId} onClose={() => setReactorsOpen(false)} />
      <PostOptions
        open={options}
        post={post}
        userId={userId}
        onClose={() => setOptions(false)}
        onSave={save}
        onEdited={(content) => update(post.id, (p) => ({ ...p, content }))}
      />
    </View>
  );
});

function Action({
  icon,
  label,
  onPress,
  solid,
}: {
  icon: "MessageCircle" | "Share" | "Bookmark";
  label: string;
  onPress: () => void;
  solid?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      scaleTo={0.9}
      style={[styles.action, styles.actionInner]}
      onPress={() => {
        onPress();
      }}
    >
      <Icon name={icon} size={22} color={colors.foreground} solid={solid} />
      <Text variant="chip">{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  hidden: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: space.page,
    marginVertical: 8,
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  card: { paddingHorizontal: space.page, paddingTop: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  who: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  counts: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12 },
  faces: { flexDirection: "row", alignItems: "center", flexShrink: 1, marginRight: 12 },
  friendFaces: { flexDirection: "row", alignItems: "center", marginLeft: 6 },
  friendFace: { borderWidth: 1.5, borderRadius: 11 },
  face: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5 },
  likeFace: { alignItems: "center", justifyContent: "center" },
  actions: { flexDirection: "row", marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: -6 },
  action: { flex: 1 },
  actionInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: 46 },
});
