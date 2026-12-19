import { smallPhoto } from "@shared/photo-sizes";
import { useQuery } from "@tanstack/react-query";
import { ProBadge } from "@/components/ProBadge";
import { Image } from "expo-image";
import { VideoFrame } from "@/components/video/VideoFrame";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { Sheet } from "@/components/Sheet";
import { PostSkeleton, Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { fetchPostsBy, type Post } from "@/lib/feed";
import { useFriendActions, useFriendStats, useMutualFriends, useProfile, useRelation } from "@/lib/people";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { IconButton } from "@/components/IconButton";
import { useConfirm } from "@/components/Confirm";
import { setBanned, setVerified, useBanned, useIsAdmin, useStaff } from "@/lib/admin";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";
import { openReel } from "@/lib/nav";

const COVER = 230;
type Tab = "posts" | "photos" | "reels";

/**
 * A profile: the cover runs under the status bar and stretches when you pull down, the photo
 * overlaps it, then name, bio and details, the main action, and Posts / Photos / Reels.
 */
export default function ProfilePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId()!;
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const toast = useToast();
  const profile = useProfile(id);
  const relation = useRelation(me, id);
  const stats = useFriendStats(id);
  const friends = { data: stats.data?.count };
  const mutual = useMutualFriends(id !== me ? id : null);
  const mutualCount = stats.data?.mutualIds.length ?? 0;
  const actions = useFriendActions(me);
  const [tab, setTab] = useState<Tab>("posts");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [adminMenu, setAdminMenu] = useState(false);
  const isAdmin = useIsAdmin();
  const isStaff = useStaff().staff;
  const banned = useBanned(id, isAdmin && id !== me);
  const confirm = useConfirm();
  const [comments, setComments] = useState<Post | null>(null);
  const posts = useQuery({ queryKey: ["post-list", "by", id], queryFn: () => fetchPostsBy(id, me) });
  const reels = useQuery({
    queryKey: ["profile-reels", id],
    enabled: tab === "reels",
    queryFn: async () => {
      const { data } = await supabase
        .from("reels")
        .select("id, thumbnail_url, video_url")
        .eq("user_id", id)
        .order("created_at", { ascending: false })
        .limit(30);
      return data ?? [];
    },
  });

  // Light icons over the cover; once the cover has scrolled away, the page's own.
  useSystemBars({ icons: "light" });
  const y = useSharedValue(0);
  const overCover = useSharedValue(1);
  const setIcons = (light: boolean) => setStatusBarStyle(light ? "light" : scheme === "dark" ? "light" : "dark", true);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
    const over = e.contentOffset.y < COVER - insets.top - 20 ? 1 : 0;
    if (over !== overCover.value) {
      overCover.value = over;
      scheduleOnRN(setIcons, over === 1);
    }
  });
  const cover = useAnimatedStyle(() => ({
    transform: [
      { translateY: y.value < 0 ? y.value : y.value * 0.4 },
      { scale: interpolate(y.value, [-200, 0], [1.8, 1], Extrapolation.CLAMP) },
    ],
  }));
  const bar = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [COVER - 120, COVER - 60], [0, 1], Extrapolation.CLAMP) }));

  const p = profile.data;
  const rel = relation.data?.relation;
  const rowId = relation.data?.rowId ?? null;

  const run = async (fn: () => Promise<void>, done?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
      if (done) toast.show(done);
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const photos = (posts.data ?? []).flatMap((x) => x.image_urls).slice(0, 60);
  const tile = (width - space.page * 2 - 6) / 3;

  if (profile.isError) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top + 60 }]}>
        <LoadError onRetry={() => profile.refetch()} />
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <Animated.View style={[styles.cover, { backgroundColor: colors.secondary }, cover]}>
          {p?.cover_url ? (
            <Image source={{ uri: p.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          ) : (
            <LinearGradient colors={["hsl(20, 40%, 62%)", "hsl(15, 52%, 43%)"]} style={StyleSheet.absoluteFill} />
          )}
          <LinearGradient colors={["rgba(0,0,0,0.38)", "transparent"]} style={{ height: insets.top + 70 }} />
        </Animated.View>

        <View style={[styles.body, { backgroundColor: colors.background }]}>
          <View style={[styles.photo, { borderColor: colors.background, backgroundColor: colors.background }]}>
            {p ? <Avatar uri={p.avatar_url} name={p.full_name} size={104} /> : <Skeleton w={104} h={104} r={52} />}
          </View>
          {p ? (
            <>
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
                  {p.full_name || "Ember user"}
                </Text>
                {p.is_verified && <Icon name="BadgeCheck" size={22} color={colors.primary} solid />}
                <ProBadge id={p.id} size={20} />
              </View>
              <View style={styles.friendsRow}>
                <PressableScale
                  hitSlop={8}
                  // Your own friends open your list; someone else's opens theirs (if their privacy
                  // setting allows it) and the friends you share.
                  disabled={!friends.data}
                  onPress={() =>
                    id === me
                      ? router.push({ pathname: "/friends", params: { tab: "friends" } })
                      : router.push({ pathname: "/friends-of/[id]", params: { id } })
                  }
                  accessibilityRole="button"
                >
                  <Text variant="second" tone="muted">
                    {friends.data != null ? (
                      <>
                        <Text variant="second" style={{ fontFamily: fonts.sansSemiBold }} color={colors.foreground}>
                          {friends.data}
                        </Text>
                        {friends.data === 1 ? " friend" : " friends"}
                      </>
                    ) : (
                      " "
                    )}
                  </Text>
                </PressableScale>
                {id !== me && mutualCount > 0 && (
                  <PressableScale
                    hitSlop={8}
                    style={styles.mutual}
                    onPress={() => router.push({ pathname: "/friends-of/[id]", params: { id, tab: "mutual" } })}
                    accessibilityRole="button"
                  >
                    <Text variant="second" tone="muted">
                      ·
                    </Text>
                    <View style={styles.faces}>
                      {(mutual.data ?? []).slice(0, 3).map((f, i) => (
                        <View
                          key={f.id}
                          style={[styles.face, { marginLeft: i ? -8 : 0, borderColor: colors.background, zIndex: 3 - i }]}
                        >
                          <Avatar uri={f.avatar_url} name={f.full_name} size={20} />
                        </View>
                      ))}
                    </View>
                    <Text variant="second" tone="muted">
                      {mutualCount} mutual {mutualCount === 1 ? "friend" : "friends"}
                    </Text>
                  </PressableScale>
                )}
              </View>
              {!!p.bio && (
                <Text variant="body" style={{ marginTop: 10 }}>
                  {p.bio}
                </Text>
              )}
              <View style={styles.details}>
                {p.work && <Detail icon="Briefcase" text={p.work} />}
                {p.education && <Detail icon="GraduationCap" text={p.education} />}
                {p.location && <Detail icon="MapPin" text={`Lives in ${p.location}`} />}
                {p.hometown && <Detail icon="Home" text={`From ${p.hometown}`} />}
              </View>

              <View style={styles.actions}>
                {rel === "self" ? (
                  <>
                    <View style={{ flex: 1 }}>
                      <Button label="Edit profile" icon="Pencil" variant="soft" full onPress={() => router.push("/settings/profile")} />
                    </View>
                    <Button label="My code" icon="QrCode" variant="soft" onPress={() => router.push("/qr")} />
                  </>
                ) : rel === "friends" ? (
                  <>
                    <Button label="Friends" icon="UserCheck" variant="soft" onPress={() => setMenu(true)} />
                    <Button
                      label="Message"
                      icon="MessageCircle"
                      variant="ink"
                      onPress={() => router.push({ pathname: "/chat/[id]", params: { id } })}
                    />
                  </>
                ) : rel === "received" ? (
                  <>
                    <Button
                      label="Confirm"
                      variant="ink"
                      loading={busy}
                      onPress={() => run(() => actions.accept(rowId!, id), "You're friends now")}
                    />
                    <Button label="Delete" variant="soft" onPress={() => run(() => actions.remove(rowId!, id))} />
                  </>
                ) : rel === "sent" ? (
                  <>
                    <Button
                      label="Cancel request"
                      icon="UserMinus"
                      variant="soft"
                      loading={busy}
                      onPress={() => run(() => actions.remove(rowId!, id))}
                    />
                    <Button
                      label="Message"
                      icon="MessageCircle"
                      variant="outline"
                      onPress={() => router.push({ pathname: "/chat/[id]", params: { id } })}
                    />
                  </>
                ) : rel === "none" ? (
                  <>
                    <Button
                      label="Add friend"
                      icon="UserPlus"
                      variant="ink"
                      loading={busy}
                      onPress={() => run(() => actions.request(id), "Friend request sent")}
                    />
                    <Button
                      label="Message"
                      icon="MessageCircle"
                      variant="outline"
                      onPress={() => router.push({ pathname: "/chat/[id]", params: { id } })}
                    />
                  </>
                ) : null}
                {isStaff && rel && rel !== "self" && (
                  <IconButton icon="Shield" label="Admin" size={44} onPress={() => setAdminMenu(true)} />
                )}
              </View>
            </>
          ) : (
            <View style={{ gap: 10, marginTop: 12 }}>
              <Skeleton w={200} h={22} />
              <Skeleton w={90} h={12} />
            </View>
          )}

          <View style={[styles.tabs, { borderColor: colors.border }]}>
            <Chips
              scroll={false}
              flush
              value={tab}
              onChange={setTab}
              options={[
                { value: "posts", label: "Posts" },
                { value: "photos", label: "Photos" },
                { value: "reels", label: "Reels" },
              ]}
            />
          </View>
        </View>

        {tab === "posts" &&
          (posts.isLoading ? (
            <PostSkeleton />
          ) : (posts.data ?? []).length === 0 ? (
            <EmptyState
              icon="FileText"
              title="No posts yet"
              body={rel === "self" ? "What you share shows up here." : "When they share something, it shows up here."}
            />
          ) : (
            posts.data!.map((post) => <PostCard key={post.id} post={post} userId={me} onComments={setComments} />)
          ))}

        {tab === "photos" &&
          (photos.length === 0 ? (
            <EmptyState icon="Images" title="No photos yet" body="Photos from posts show up here." />
          ) : (
            <View style={styles.grid}>
              {photos.map((u, i) => (
                <Image
                  key={u + i}
                  source={{ uri: smallPhoto(u) }}
                  style={{ width: tile, height: tile, borderRadius: 6, backgroundColor: colors.secondary }}
                  contentFit="cover"
                />
              ))}
            </View>
          ))}

        {tab === "reels" &&
          (reels.isLoading ? null : (reels.data ?? []).length === 0 ? (
            <EmptyState icon="Film" title="No reels yet" body="Reels they post show up here." />
          ) : (
            <View style={styles.grid}>
              {reels.data!.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => openReel(r.id)}
                  style={{ width: tile, height: tile * 1.6, borderRadius: 8, overflow: "hidden", backgroundColor: "#000" }}
                >
                  <VideoFrame url={r.video_url} thumb={r.thumbnail_url} />
                  <View style={styles.reelPlay}>
                    <Icon name="Play" size={16} color="#fff" solid />
                  </View>
                </Pressable>
              ))}
            </View>
          ))}
      </Animated.ScrollView>

      {/* A bar that fades in once the cover has gone, with the name. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.topBar,
          { paddingTop: insets.top, height: insets.top + 52, backgroundColor: colors.background, borderColor: colors.border },
          bar,
        ]}
      >
        <Text variant="name" numberOfLines={1}>
          {p?.full_name ?? ""}
        </Text>
      </Animated.View>
      <View style={[styles.back, { top: insets.top + 8 }]}>
        <BackButton glass />
      </View>

      <Sheet open={menu} onClose={() => setMenu(false)} height="fit">
        <Pressable
          style={styles.sheetRow}
          onPress={() => {
            setMenu(false);
            run(() => actions.remove(rowId!, id), "Unfriended");
          }}
        >
          <Icon name="UserMinus" size={21} color={colors.destructive} />
          <Text variant="body" color={colors.destructive}>
            Unfriend {p?.full_name?.split(" ")[0]}
          </Text>
        </Pressable>
      </Sheet>
      <Sheet open={adminMenu} onClose={() => setAdminMenu(false)} height="fit">
        <Pressable
          style={styles.sheetRow}
          onPress={() => {
            setAdminMenu(false);
            router.push({ pathname: "/admin-person/[id]", params: { id } });
          }}
        >
          <Icon name="Shield" size={21} color={colors.foreground} />
          <Text variant="body">Look up in Admin: warn, limit, suspend</Text>
        </Pressable>
        {isAdmin && (
          <>
            <Pressable
              style={styles.sheetRow}
              onPress={() => {
                setAdminMenu(false);
                const on = !p?.is_verified;
                run(
                  async () => {
                    await setVerified(id, on);
                    await profile.refetch();
                  },
                  on ? "Verified badge added" : "Verified badge removed"
                );
              }}
            >
              <Icon name="BadgeCheck" size={21} color={colors.foreground} />
              <Text variant="body">{p?.is_verified ? "Remove verified badge" : "Give verified badge"}</Text>
            </Pressable>
            <Pressable
              style={styles.sheetRow}
              onPress={async () => {
                setAdminMenu(false);
                const name = p?.full_name?.split(" ")[0] ?? "this person";
                if (banned.data) {
                  return run(async () => {
                    await setBanned(id, false);
                    await banned.refetch();
                  }, `${name} can use Ember again`);
                }
                const yes = await confirm({
                  title: `Ban ${name}?`,
                  body: "They're signed out everywhere and can't sign in or post until you unban them.",
                  confirm: "Ban",
                  danger: true,
                });
                if (yes)
                  run(async () => {
                    await setBanned(id, true);
                    await banned.refetch();
                  }, `${name} is banned`);
              }}
            >
              <Icon name="Ban" size={21} color={banned.data ? colors.foreground : colors.destructive} />
              <Text variant="body" color={banned.data ? colors.foreground : colors.destructive}>
                {banned.data ? `Unban ${p?.full_name?.split(" ")[0] ?? ""}` : `Ban ${p?.full_name?.split(" ")[0] ?? ""}`}
              </Text>
            </Pressable>
          </>
        )}
      </Sheet>
      <CommentsSheet post={comments} userId={me} onClose={() => setComments(null)} />
    </View>
  );
}

function Detail({ icon, text }: { icon: IconName; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.detail}>
      <Icon name={icon} size={17} color={colors.mutedForeground} />
      <Text variant="second" style={{ flex: 1 }} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  friendsRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  mutual: { flexDirection: "row", alignItems: "center", gap: 6 },
  faces: { flexDirection: "row" },
  face: { borderWidth: 1.5, borderRadius: 12 },
  cover: { height: COVER, overflow: "hidden" },
  body: { paddingHorizontal: space.page, marginTop: -28, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  photo: { marginTop: -56, alignSelf: "flex-start", borderWidth: 4, borderRadius: 999 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 },
  name: { fontFamily: fonts.serif, fontSize: 26, lineHeight: 32, letterSpacing: -0.3, flexShrink: 1 },
  details: { gap: 6, marginTop: 12 },
  detail: { flexDirection: "row", alignItems: "center", gap: 8 },
  actions: { flexDirection: "row", gap: 10, marginTop: 16 },
  tabs: {
    marginTop: 18,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginHorizontal: -space.page,
    paddingHorizontal: space.page,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 3, paddingHorizontal: space.page, paddingTop: 6 },
  reelPlay: { position: "absolute", left: 6, bottom: 6 },
  topBar: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  back: { position: "absolute", left: 12 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
});
