import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { BlurView } from "expo-blur";
import { router, useLocalSearchParams, usePathname } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, useWindowDimensions, View, type ListViewToken } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PressableScale } from "@/components/PressableScale";
import { ReelItem } from "@/components/reels/ReelItem";
import { ReelAd } from "@/components/ads/AdCard";
import { useAdsForMe, type ShownAd } from "@/lib/ads";
import { ReelMenu } from "@/components/reels/ReelMenu";
import { adminRemove } from "@/lib/admin";
import { hidePost, useHiddenPosts } from "@/lib/hidden";
import { notInterested as markNotInterested } from "@/lib/views";
import { setPref, usePrefs } from "@/lib/prefs";
import { useBottomSpace } from "@/components/TabBarContext";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { useConfirm } from "@/components/Confirm";
import { deleteReel, fetchReel, onReelPosted, setReelLike, takeJustPosted, useReels, useRemoveReel, useUpdateReel, type Reel } from "@/lib/reels";
import { useUserId } from "@/lib/session";
import { Text } from "@/components/Text";
import { useScreenActive } from "@/lib/screen-active";
import { VideoView } from "expo-video";
import { pipShape, usePipMode, usePlayingReel } from "@/lib/pip";
import { nativeCalls } from "../../../modules/ember-calls";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

type Feed = "foryou" | "friends";
type ReelOrAd = Reel | (ShownAd & { __ad: string });
const isAd = (i: ReelOrAd): i is ShownAd & { __ad: string } => "__ad" in i;

/**
 * Reels: full-screen videos you swipe through one at a time, drawn under the hidden status bar
 * on black. Only the reel on screen plays; the ones either side load so the next starts at once.
 */
export default function Reels() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const bottom = useBottomSpace();
  const me = useUserId();
  const toast = useToast();
  const update = useUpdateReel();
  const removeReel = useRemoveReel();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const list = useRef<FlatList<ReelOrAd>>(null);
  const { reel: reelParam, comments: commentsParam } = useLocalSearchParams<{ reel?: string; comments?: string }>();
  const [feed, setFeed] = useState<Feed>("foryou");
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [commentsFor, setCommentsFor] = useState<Reel | null>(null);
  const [menuFor, setMenuFor] = useState<Reel | null>(null);
  // Speed and clear display last while you're on Reels; auto scroll is remembered.
  const [speed, setSpeed] = useState(1);
  const [clear, setClear] = useState(false);
  const autoScroll = usePrefs().reelsAutoScroll;
  const hidden = useHiddenPosts();
  useSystemBars({ icons: "light", hideStatusBar: true });
  // Plays only while Reels is the screen you're on: another tab, a screen on top or Ember in
  // the background pauses it. (It keeps playing under the comments, as the big apps do.)
  const onScreen = useScreenActive("/reels");
  // Leaving Ember while a reel plays shrinks it into a small floating window, which keeps playing.
  const pip = usePipMode();
  const onReels = usePathname() === "/reels";
  const focused = onScreen || (pip && onReels);
  const q = useReels(me, feed);
  // "Not interested" hides a reel on this phone, as Hide post does for posts.
  const reels = useMemo(() => (q.data?.pages.flat() ?? []).filter((r) => !hidden.has(r.id)), [q.data, hidden]);
  // An ad after every fifth reel (never the first thing you see).
  const ads = useAdsForMe(me, "reels").data;
  const items = useMemo<ReelOrAd[]>(() => {
    if (!ads?.length || reels.length < 5) return reels;
    const out: ReelOrAd[] = [];
    let n = 0;
    reels.forEach((r, i) => {
      out.push(r);
      if ((i + 1) % 5 === 0) {
        const ad = ads[n % ads.length];
        out.push({ ...ad, __ad: `ad-${ad.id}-${n}` });
        n++;
      }
    });
    return out;
  }, [reels, ads]);
  // The reel to go to: one named in the address, or the one you just posted once it's up.
  const [openReel, setOpenReel] = useState<string | undefined>(reelParam);
  // Opened from an alert about a comment: the reel's comments open too, at that person's comment.
  const [openComments, setOpenComments] = useState<string | undefined>(commentsParam);
  const [commentsFocus, setCommentsFocus] = useState<string | null>(null);
  useEffect(() => {
    if (reelParam) setOpenReel(reelParam);
    setOpenComments(reelParam ? commentsParam : undefined);
  }, [reelParam, commentsParam]);
  useEffect(() => {
    const check = () => {
      if (!focused) return;
      const id = takeJustPosted();
      if (id) setOpenReel(id);
    };
    check();
    return onReelPosted(check);
  }, [focused]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(feed === "foryou" ? 0 : 84, spring.snappy) }] }), [feed]);

  // While the window changes size (into or out of the floating window) the list is put back on
  // the same reel, and the reel it briefly passes over doesn't count as scrolled to.
  const resizing = useRef(false);
  const onViewable = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    if (resizing.current) return;
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index != null) setIndex(first.index);
  }).current;

  // One save at a time per reel, so quick taps can't send a like and an unlike out of order.
  const saving = useRef(new Set<string>());
  const like = useCallback(
    (reel: Reel, on: boolean) => {
      if (!me || saving.current.has(reel.id) || reel.liked === on) return;
      saving.current.add(reel.id);
      update(reel.id, (r) => ({ ...r, liked: on, likes: Math.max(0, r.likes + (on ? 1 : -1)) }));
      setReelLike(me, reel.id, on)
        .catch((e) => {
          update(reel.id, (r) => ({ ...r, liked: !on, likes: Math.max(0, r.likes + (on ? -1 : 1)) }));
          toast.show(friendlyError(e), "error");
        })
        .finally(() => saving.current.delete(reel.id));
    },
    [me, update, toast]
  );
  // Opened for one reel (the one you just posted): show For you and go straight to it.
  useEffect(() => {
    if (!openReel) return;
    if (feed !== "foryou") return setFeed("foryou");
    const i = items.findIndex((r) => !isAd(r) && r.id === openReel);
    if (i < 0) {
      // A ranked feed may not hold it (your own reel, or one from a link): put it first.
      if (!q.data || q.isFetching) return;
      const want = openReel;
      fetchReel(me, want).then((r) => {
        if (!r) return setOpenReel(undefined);
        qc.setQueryData<InfiniteData<Reel[]>>(["reels", "foryou", me], (d) =>
          d && d.pages.length ? { ...d, pages: [[r, ...d.pages[0].filter((x) => x.id !== r.id)], ...d.pages.slice(1)] } : d
        );
      });
      return;
    }
    setIndex(i);
    requestAnimationFrame(() => list.current?.scrollToIndex({ index: i, animated: false }));
    setOpenReel(undefined);
    if (openComments) {
      const target = items[i];
      if (!isAd(target)) {
        setCommentsFocus(openComments === "1" ? null : openComments);
        setTimeout(() => setCommentsFor(target), 300);
      }
      setOpenComments(undefined);
    }
    if (reelParam) router.setParams({ reel: undefined, comments: undefined });
  }, [openReel, items, feed, reelParam, q.data, q.isFetching, me, qc, openComments]);

  const remove = useCallback(
    async (reel: Reel) => {
      const asAdmin = reel.author.id !== me;
      const yes = await confirm({
        title: asAdmin ? "Remove this reel?" : "Delete this reel?",
        body: asAdmin
          ? `It's removed for everyone, ${reel.author.name ?? "its owner"} included. You'll have a few seconds to undo it.`
          : "It's removed for everyone, with its likes and comments.",
        confirm: asAdmin ? "Remove" : "Delete",
        danger: true,
      });
      if (!yes || !me) return;
      // It hides at once with Undo for five seconds, and is only removed for good after that.
      const saved = qc.getQueriesData({ queryKey: ["reels"] });
      removeReel(reel.id);
      let undone = false;
      const timer = setTimeout(() => {
        if (undone) return;
        (asAdmin ? adminRemove("reels", reel.id) : deleteReel(me, reel.id)).catch((e) => {
          toast.show(friendlyError(e), "error");
          q.refetch();
        });
      }, 5200);
      toast.show(asAdmin ? "Reel removed" : "Reel deleted", "default", {
        ms: 5000,
        action: {
          label: "Undo",
          onPress: () => {
            undone = true;
            clearTimeout(timer);
            saved.forEach(([key, data]) => qc.setQueryData(key, data));
          },
        },
      });
    },
    [confirm, me, removeReel, toast, q, qc]
  );

  const lastHeight = useRef(height);
  useEffect(() => {
    if (lastHeight.current === height) return;
    lastHeight.current = height;
    resizing.current = true;
    const i = at.current.index;
    requestAnimationFrame(() => list.current?.scrollToOffset({ offset: i * height, animated: false }));
    const t = setTimeout(() => (resizing.current = false), 450);
    return () => clearTimeout(t);
  }, [height]);
  // The floating window is offered only while a reel is up and nothing is open over it.
  const canPip = onReels && reels.length > 0 && !commentsFor && !menuFor;
  // The window takes the playing reel's own shape (upright, square or wide).
  const playingReel = usePlayingReel();
  const [pw, ph] = pipShape(playingReel?.ratio);
  useEffect(() => {
    if (!canPip) return;
    nativeCalls.autoPip(true, pw, ph);
    return () => nativeCalls.autoPip(false);
  }, [canPip, pw, ph]);

  const toggleMute = useCallback(() => {
    setMuted((m) => !m);
  }, []);
  // Stable, so scrolling to a new reel doesn't redraw every other reel.
  const at = useRef({ index, count: items.length });
  at.current = { index, count: items.length };
  const next = useCallback(() => {
    const i = at.current.index + 1;
    if (i < at.current.count) list.current?.scrollToIndex({ index: i, animated: true });
  }, []);
  const exitClear = useCallback(() => setClear(false), []);
  const notInterested = useCallback(
    (reel: Reel) => {
      hidePost(reel.id);
      // For You learns from it: fewer reels with its hashtags and from its creator.
      markNotInterested("reel", reel.id).catch(() => {});
      toast.show("Got it. You'll see fewer like this.");
    },
    [toast]
  );
  const notCreator = useCallback(
    (reel: Reel) => {
      hidePost(reel.id);
      markNotInterested("reel", reel.id, { creator: reel.author.id })
        .then(() => toast.show(`You won't be shown reels from ${reel.author.name}`))
        .catch((e) => toast.show(friendlyError(e), "error"));
    },
    [toast]
  );

  return (
    <View style={styles.root}>
      {q.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color="rgba(255,255,255,0.7)" />
        </View>
      ) : reels.length === 0 ? (
        <View style={styles.center}>
          <Icon name="Film" size={30} color="rgba(255,255,255,0.55)" />
          <Text variant="second" color="rgba(255,255,255,0.7)" style={{ marginTop: 10, textAlign: "center", paddingHorizontal: 40 }}>
            {q.isError
              ? "Couldn't load reels. Check your connection."
              : feed === "friends"
                ? "Your friends haven't posted reels yet."
                : "No reels yet."}
          </Text>
        </View>
      ) : (
        <FlatList
          ref={list}
          key={feed}
          data={items}
          keyExtractor={(r) => (isAd(r) ? r.__ad : r.id)}
          pagingEnabled
          snapToInterval={height}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
          windowSize={5}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 90 }}
          onMomentumScrollEnd={(e) => {
            // The reel it settled on, exactly: a fast fling can skip the viewability report.
            if (resizing.current) return;
            const i = Math.round(e.nativeEvent.contentOffset.y / height);
            if (i >= 0 && i < items.length) setIndex(i);
          }}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
          onEndReachedThreshold={2}
          renderItem={({ item, index: i }) =>
            isAd(item) ? (
              <ReelAd ad={item} height={height} active={focused && i === index} bottom={bottom} muted={muted} />
            ) : (
            <ReelItem
              reel={item}
              height={height}
              active={focused && i === index}
              current={i === index}
              near={i - index >= -1 && i - index <= 2}
              muted={muted}
              bottom={bottom}
              onLike={like}
              onComments={setCommentsFor}
              onMore={setMenuFor}
              speed={speed}
              autoScroll={autoScroll}
              onEnded={next}
              clear={clear || pip}
              pip={pip}
              onExitClear={exitClear}
            />
            )
          }
        />
      )}
      {!clear && !pip && (
        <View style={[styles.switchWrap, { top: insets.top + 10 }]} pointerEvents="box-none">
          <View style={styles.switch}>
            <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(20,18,15,0.35)" }]} />
            <Animated.View style={[styles.pill, pill]} />
            {(["foryou", "friends"] as Feed[]).map((f) => (
              <PressableScale
                key={f}
                accessibilityRole="tab"
                accessibilityState={{ selected: feed === f }}
                scaleTo={0.95}
                style={styles.seg}
                onPress={() => {
                  if (feed === f) return;
                  setIndex(0);
                  setFeed(f);
                }}
              >
                <Text
                  style={{ fontFamily: feed === f ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 14 }}
                  color={feed === f ? "#fff" : "rgba(255,255,255,0.7)"}
                >
                  {f === "foryou" ? "For you" : "Friends"}
                </Text>
              </PressableScale>
            ))}
          </View>
        </View>
      )}
      <ReelMenu
        reel={menuFor}
        userId={me}
        speed={speed}
        autoScroll={autoScroll}
        muted={muted}
        onClose={() => setMenuFor(null)}
        onSpeed={setSpeed}
        onAutoScroll={(on) => {
          setPref("reelsAutoScroll", on);
          toast.show(on ? "Auto scroll on: the next reel comes up when one ends." : "Auto scroll off: reels play again when they end.");
        }}
        onClear={() => setClear(true)}
        onToggleMute={toggleMute}
        onNotInterested={notInterested}
        onNotCreator={notCreator}
        onDelete={remove}
      />
      {me && (
        <CommentsSheet
          reelId={commentsFor?.id ?? null}
          focus={commentsFocus}
          userId={me}
          onClose={() => {
            setCommentsFor(null);
            setCommentsFocus(null);
          }}
          onCount={(d) => commentsFor && update(commentsFor.id, (r) => ({ ...r, comments: Math.max(0, r.comments + d) }))}
        />
      )}
      {/* In the floating window: only the video, edge to edge, like YouTube and TikTok. */}
      {pip && playingReel && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "#000", zIndex: 100 }]} pointerEvents="none">
          <VideoView player={playingReel.player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  switchWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  switch: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 999,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  pill: { position: "absolute", top: 4, left: 4, width: 84, bottom: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)" },
  seg: { width: 84, height: 32, alignItems: "center", justifyContent: "center" },
});
