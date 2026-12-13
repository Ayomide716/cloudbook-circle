import * as Sentry from "@sentry/react-native";
import { useClosesMini } from "@/lib/mini-player";
import { LinearGradient } from "expo-linear-gradient";
import { useEvent, useEventListener } from "expo";
import { Image } from "expo-image";
import { smallPhoto } from "@shared/photo-sizes";
import { localOf } from "@/lib/media";
import { onMobileData } from "@/lib/data-saver";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  interpolate,
  SlideInLeft,
  SlideInRight,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { shortTime } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { ExpandableCaption } from "@/components/ExpandableCaption";
import { Iris, takeStoryOrigin } from "@/components/stories/Iris";
import { StoryOverlayLayer } from "@/components/stories/StoryOverlayLayer";
import { PressableScale } from "@/components/PressableScale";
import { EmberShareSheet } from "@/components/reshare/EmberShareSheet";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import {
  deleteStory,
  myStoryReaction,
  reactToStory,
  replyToStory,
  STORY_FACES,
  storiesKey,
  storyViewers,
  unreactStory,
  useMarkSeen,
  useStories,
  type Story,
} from "@/lib/stories";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

const PHOTO_MS = 5000;
/** The liked heart, Ember's clay as it shows on dark. */
const LIKED = "hsl(16, 55%, 62%)";

/**
 * A person's stories, one after another, full screen. Tap the right side for the next, the left
 * for the one before, hold to pause, swipe down to close, swipe sideways for the next or last
 * person. After the last story, the next person's begin.
 */
export default function StoryViewer() {
  const toast = useToast();
  const { userId, storyId } = useLocalSearchParams<{ userId: string; storyId?: string }>();
  const me = useUserId();
  const stories = useStories(me);
  const groups = stories.data ?? [];
  useSystemBars({ icons: "light", hideStatusBar: true });
  // Which person, and which of their stories. Fixed when the viewer opens, so the order doesn't
  // shift under you as stories are marked watched.
  const order = useRef<string[] | null>(null);
  // Muted people are skipped, unless it's their story you opened.
  if (!order.current && groups.length) order.current = groups.filter((g) => !g.muted || g.userId === userId).map((g) => g.userId);
  const [person, setPerson] = useState(userId);
  // Which way the last change of person went, so the next one slides in from that side.
  const [enter, setEnter] = useState<0 | 1 | -1>(0);
  const group = groups.find((g) => g.userId === person);
  const [index, setIndex] = useState(() => {
    const g = groups.find((x) => x.userId === userId);
    // Opened from a story reply in a chat: that story.
    const asked = storyId ? (g?.stories.findIndex((s) => s.id === storyId) ?? -1) : -1;
    if (asked >= 0) return asked;
    const firstNew = g?.stories.findIndex((s) => !s.seen) ?? -1;
    return firstNew > 0 ? firstNew : 0;
  });

  // It opens out of the avatar ring that was tapped, and closes back into it.
  const { width: screenW, height: screenH } = useWindowDimensions();
  const [from] = useState(() => takeStoryOrigin() ?? { userId, x: screenW / 2, y: screenH / 2, r: 36 });
  const iris = useSharedValue(0);
  const closing = useRef(false);
  useEffect(() => {
    iris.value = withTiming(1, { duration: 420, easing: Easing.bezier(0.22, 1, 0.36, 1) });
  }, [iris]);
  const leave = useCallback(() => (router.canGoBack() ? router.back() : router.replace("/")), []);
  const openedAt = useRef(Date.now());
  const why = useRef("closed");
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    // A story that shuts by itself within a moment of opening is a bug: send what happened.
    if (Date.now() - openedAt.current < 2500 && why.current !== "you closed it") {
      Sentry.captureMessage("Story viewer closed right after opening", {
        level: "warning",
        extra: {
          reason: why.current,
          person,
          mine: person === me,
          groups: groups.length,
          stories: groups.find((g) => g.userId === person)?.stories.length ?? 0,
        },
      });
    }
    cancelAnimation(iris);
    iris.value = withTiming(0, { duration: 300, easing: Easing.in(Easing.quad) }, (done) => {
      if (done) scheduleOnRN(leave);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iris, leave]);
  const closeBecause = (reason: string) => {
    why.current = reason;
    close();
  };

  const neighbour = (dir: 1 | -1) => {
    const ids = order.current ?? [];
    const at = ids.indexOf(person) + dir;
    return groups.find((g) => g.userId === ids[at]) ?? null;
  };
  const toPerson = (dir: 1 | -1, fromStart = false) => {
    const next = neighbour(dir);
    if (!next) return dir === 1 ? closeBecause("last story ended") : setIndex(0);
    setEnter(dir);
    setPerson(next.userId);
    setIndex(
      dir === 1 || fromStart
        ? Math.max(
            0,
            next.stories.findIndex((s) => !s.seen)
          )
        : next.stories.length - 1
    );
  };
  const step = (dir: 1 | -1) => {
    if (!group) return closeBecause("no stories for this person");
    const ni = index + dir;
    if (ni >= 0 && ni < group.stories.length) {
      setEnter(0);
      return setIndex(ni);
    }
    toPerson(dir);
  };

  // A place in the list that no longer exists (a story expired or was deleted meanwhile): the
  // last one there is shown instead of a blank screen.
  useEffect(() => {
    if (group && group.stories.length && index >= group.stories.length) setIndex(group.stories.length - 1);
  }, [group, index]);
  // Nothing to show once the stories have loaded: say so and close, and send what happened.
  const missing = !group || !group.stories.length;
  useEffect(() => {
    if (!missing || stories.isLoading) return;
    const t = setTimeout(() => {
      Sentry.captureMessage("Story viewer had nothing to show", {
        level: "warning",
        extra: { mine: person === me, groups: groups.length, fetched: stories.isFetched, error: String(stories.error ?? "") },
      });
      toast.show("This story isn't available any more");
      closeBecause("nothing to show");
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, stories.isLoading]);

  return (
    <Iris at={person === from.userId ? from : { ...from, x: screenW / 2, y: screenH / 2 }} progress={iris}>
      {!group || !group.stories[index] ? (
        <View style={styles.root} />
      ) : (
        <Animated.View
          key={group.userId}
          style={{ flex: 1 }}
          entering={enter === 1 ? SlideInRight.duration(240) : enter === -1 ? SlideInLeft.duration(240) : undefined}
        >
          <StoryPage
            key={group.stories[index].id}
            story={group.stories[index]}
            group={group}
            index={index}
            me={me!}
            onStep={step}
            onPerson={(dir) => toPerson(dir, true)}
            canNext={!!neighbour(1)}
            canPrev={!!neighbour(-1)}
            onClose={() => closeBecause("you closed it")}
          />
        </Animated.View>
      )}
    </Iris>
  );
}

function StoryPage({
  story,
  group,
  index,
  me,
  onStep,
  onPerson,
  canNext,
  canPrev,
  onClose,
}: {
  story: Story;
  group: { userId: string; name: string; avatar: string | null; stories: Story[] };
  index: number;
  me: string;
  onStep: (dir: 1 | -1) => void;
  onPerson: (dir: 1 | -1) => void;
  canNext: boolean;
  canPrev: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const toast = useToast();
  const qc = useQueryClient();
  const markSeen = useMarkSeen(me);
  const mine = story.userId === me;
  const first = group.name.split(" ")[0];
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [menu, setMenu] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewers, setViewers] = useState(false);
  const [reading, setReading] = useState(false);
  const [reply, setReply] = useState("");
  const [voting, setVoting] = useState(false);
  const [loaded, setLoaded] = useState(story.type === "image" ? false : true);
  const [bottomH, setBottomH] = useState(120);
  // A 9:16 story (what Ember makes) fills the screen, edge to edge, as on Instagram; any other
  // shape shows whole on its blurred self.
  const [fill, setFill] = useState(story.type === "image");
  // Opening a profile from here leaves the story waiting underneath until you come back.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  const paused = held || typing || menu || sharing || viewers || reading || voting || !loaded || !focused;

  // Your own just-posted story plays from your phone; others' videos are kept once watched.
  // If the copy on your phone is gone or won't play, the uploaded one is used instead.
  const [phoneCopy, setPhoneCopy] = useState(true);
  const local = phoneCopy ? localOf(story.url) : null;
  const player = useVideoPlayer(story.type === "video" ? { uri: local ?? story.url, useCaching: !local } : null, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
  });
  useClosesMini(player);
  // The next video starts loading now (muted, paused), so it's ready when you get to it.
  const nextStory = group.stories[index + 1];
  // (On mobile data it waits, so data isn't spent on a video you may skip.)
  const nextVideo = nextStory?.type === "video" && !localOf(nextStory.url) && !onMobileData() ? nextStory.url : null;
  useVideoPlayer(nextVideo ? { uri: nextVideo, useCaching: true } : null, (p) => {
    p.muted = true;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const time = useEvent(player, "timeUpdate");

  // The fill of this story's bar, 0 to 1, on the UI thread.
  const progress = useSharedValue(0);
  const ended = useRef(false);
  const shownAt = useRef(Date.now());
  const advance = useCallback(() => {
    if (ended.current) return;
    // A video that reports its end (or a timer that fires) the moment the story opens hasn't
    // really played: stay on it.
    if (Date.now() - shownAt.current < 800) return;
    ended.current = true;
    onStep(1);
  }, [onStep]);

  useEffect(() => {
    markSeen(story);
    const next = group.stories[index + 1];
    if (next?.type === "image" && !localOf(next.url)) Image.prefetch([smallPhoto(next.url), next.url], "memory-disk").catch(() => {});
    // Once, when this story opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A photo: five seconds, paused whenever something else has your attention.
  useEffect(() => {
    if (story.type !== "image") return;
    if (paused) {
      cancelAnimation(progress);
      return;
    }
    const left = (1 - progress.value) * PHOTO_MS;
    progress.value = withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
      if (done) scheduleOnRN(advance);
    });
  }, [paused, story.type, progress, advance]);

  // A video plays by itself, and its bar follows where it's up to: as long as the video, and
  // still while it waits for more of it to load.
  useEffect(() => {
    if (story.type !== "video" || status !== "readyToPlay") return;
    if (paused) player.pause();
    else player.play();
  }, [paused, status, story.type, player]);
  const currentTime = time?.currentTime ?? 0;
  useEffect(() => {
    if (story.type !== "video" || !player.duration) return;
    progress.value = withTiming(Math.min(1, currentTime / player.duration), { duration: 100, easing: Easing.linear });
  }, [currentTime, story.type, player, progress]);
  useEventListener(player, "playToEnd", advance);
  useEffect(() => {
    if (status === "error" && local) setPhoneCopy(false);
  }, [status, local]);
  const waiting = story.type === "video" ? status === "loading" || (status === "idle" && !player.duration) : !loaded;

  // Swipe down to close; swipe sideways for the next or last person's stories.
  const drag = useSharedValue(0);
  const slide = useSharedValue(0);
  const axis = useSharedValue(0); // 0 undecided, 1 sideways, 2 down
  const pan = usePanGesture({
    activeOffsetY: [-1000, 12],
    activeOffsetX: [-16, 16],
    onActivate: () => {
      axis.value = 0;
      scheduleOnRN(setHeld, true);
    },
    onUpdate: (e) => {
      if (axis.value === 0) axis.value = Math.abs(e.translationX) > Math.abs(e.translationY) ? 1 : 2;
      if (axis.value === 1) {
        const blocked = (e.translationX < 0 && !canNext) || (e.translationX > 0 && !canPrev);
        slide.value = blocked ? e.translationX * 0.25 : e.translationX;
      } else drag.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
      if (axis.value === 1) {
        const dir = slide.value < -width * 0.22 || e.velocityX < -700 ? 1 : slide.value > width * 0.22 || e.velocityX > 700 ? -1 : 0;
        if ((dir === 1 && canNext) || (dir === -1 && canPrev)) {
          slide.value = withTiming(-dir * width, { duration: 180 }, (done) => {
            if (done) scheduleOnRN(onPerson, dir as 1 | -1);
          });
          return;
        }
        slide.value = withSpring(0, spring.snappy);
        scheduleOnRN(setHeld, false);
        return;
      }
      if (drag.value > 120 || e.velocityY > 900) {
        drag.value = withTiming(height, { duration: 220 });
        scheduleOnRN(onClose);
      } else {
        drag.value = withSpring(0, spring.snappy);
        scheduleOnRN(setHeld, false);
      }
    },
  });
  const backdrop = useAnimatedStyle(() => ({ opacity: interpolate(drag.value, [0, height * 0.6], [1, 0], "clamp") }));
  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateX: slide.value }, { translateY: drag.value }, { scale: interpolate(drag.value, [0, height], [1, 0.85]) }],
    borderRadius: interpolate(Math.max(drag.value, Math.abs(slide.value)), [0, 80], [0, 24], "clamp"),
  }));

  // Your face on their story, and the heart.
  const [face, setFace] = useState<string | null>(null);
  const [bursts, setBursts] = useState<{ id: number; emoji: string }[]>([]);
  const burstId = useRef(0);
  useEffect(() => {
    if (mine) return;
    let live = true;
    myStoryReaction(me, story.id).then((r) => live && setFace(r));
    return () => {
      live = false;
    };
  }, [me, story.id, mine]);
  const react = (type: string) => {
    haptic.like();
    const id = burstId.current++;
    setBursts((b) => [...b, { id, emoji: STORY_FACES[type] ?? "❤️" }]);
    setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1300);
    const before = face;
    setFace(type);
    reactToStory(me, story, type).catch((e) => {
      setFace(before);
      toast.show(friendlyError(e), "error");
    });
  };
  const heart = () => {
    if (face !== "love") return react("love");
    setFace(null);
    unreactStory(me, story.id).catch(() => setFace("love"));
  };

  const sendReply = async () => {
    const text = reply.trim();
    if (!text) return;
    setReply("");
    try {
      await replyToStory(me, story, text);
      playSound("send");
      toast.show("Reply sent");
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  const remove = async () => {
    setMenu(false);
    try {
      await deleteStory(me, story.id);
      await qc.invalidateQueries({ queryKey: storiesKey(me) });
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  const seen = useQuery({
    queryKey: ["story-viewers", story.id],
    enabled: mine,
    staleTime: 30_000,
    queryFn: () => storyViewers(story.id, me),
  });

  return (
    <View style={styles.clear}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.root, backdrop]} />
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.page, sheet]}>
          {story.type === "image" ? (
            <>
              {/* The small copy, blurred, fills the edges (and shows at once while the full one loads). */}
              <Image
                source={{ uri: smallPhoto(story.url) }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                blurRadius={40}
                cachePolicy="memory-disk"
              />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />
              <Image
                source={{ uri: (phoneCopy && localOf(story.url)) || story.url }}
                placeholder={smallPhoto(story.url) !== story.url ? { uri: smallPhoto(story.url) } : undefined}
                placeholderContentFit={fill ? "cover" : "contain"}
                cachePolicy="memory-disk"
                style={StyleSheet.absoluteFill}
                contentFit={fill ? "cover" : "contain"}
                transition={120}
                onLoad={(e) => {
                  const r = e.source.width / e.source.height;
                  setFill(r > 0.5 && r < 0.62);
                  setLoaded(true);
                }}
                onError={() => (phoneCopy && localOf(story.url) ? setPhoneCopy(false) : setLoaded(true))}
              />
            </>
          ) : (
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
          )}
          {waiting && !held && (
            <View style={styles.spinner} pointerEvents="none">
              <ActivityIndicator color="#fff" size="large" />
            </View>
          )}

          {/* Tap zones: a third on the left goes back, the rest goes on. Hold anywhere to pause. */}
          <View style={StyleSheet.absoluteFill} pointerEvents={typing ? "none" : "auto"}>
            <View style={{ flex: 1, flexDirection: "row" }}>
              <Pressable
                style={{ flex: 1 }}
                accessibilityLabel="Previous"
                onPress={() => onStep(-1)}
                onLongPress={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
                delayLongPress={180}
              />
              <Pressable
                style={{ flex: 2 }}
                accessibilityLabel="Next"
                onPress={() => onStep(1)}
                onLongPress={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
                delayLongPress={180}
              />
            </View>
          </View>

          {!held && (
            <StoryOverlayLayer
              storyId={story.id}
              overlay={story.overlay}
              caption={null}
              mine={mine}
              me={me}
              onPause={setVoting}
              bottomInset={bottomH}
              fill={story.type === "image" && fill}
            />
          )}

          {!held && (
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(0,0,0,0.38)", "transparent"]}
              style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top + 110 }}
            />
          )}
          {!held && (
            <Animated.View entering={FadeIn.duration(150)} style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
              <View style={styles.bars} pointerEvents="none">
                {group.stories.map((s, i) => (
                  <Bar key={s.id} state={i < index ? "done" : i > index ? "todo" : "now"} progress={progress} />
                ))}
              </View>
              <View style={styles.head}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${group.name}'s profile`}
                  onPress={() => openProfile(group.userId)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}
                >
                  <Avatar uri={group.avatar} name={group.name} size={34} />
                  <Text variant="name" color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {mine ? "Your story" : group.name}
                  </Text>
                </Pressable>
                <Text variant="second" color="rgba(255,255,255,0.7)">
                  {shortTime(story.createdAt)}
                </Text>
                <View style={{ flex: 1 }} />
                {mine && (
                  <PressableScale accessibilityRole="button" accessibilityLabel="Story options" hitSlop={10} onPress={() => setMenu(true)}>
                    <Icon name="MoreHorizontal" size={24} color="#fff" />
                  </PressableScale>
                )}
                <PressableScale accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose}>
                  <Icon name="X" size={26} color="#fff" />
                </PressableScale>
              </View>
            </Animated.View>
          )}

          {bursts.map((b) => (
            <Burst key={b.id} emoji={b.emoji} bottom={bottomH} />
          ))}
        </Animated.View>
      </GestureDetector>

      {/* The bottom, as in the post photo viewer: the caption, then round pill buttons. */}
      {!held && (
        <KeyboardAvoidingView
          behavior="padding"
          style={styles.bottomWrap}
          pointerEvents="box-none"
          onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}
        >
          <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.55)"]} style={StyleSheet.absoluteFill} />
          <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
            {!!story.caption && <ExpandableCaption text={story.caption} onToggle={setReading} />}
            {mine ? (
              <View style={[styles.row, { justifyContent: "center" }]}>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Who's seen your story"
                  scaleTo={0.95}
                  onPress={() => setViewers(true)}
                  style={[styles.pill, styles.pillWide]}
                >
                  <Icon name="Eye" size={20} color="#fff" />
                  <Text style={styles.pillText} color="#fff">
                    {seen.data == null ? "Seen by …" : seen.data.length === 0 ? "No views yet" : `Seen by ${seen.data.length}`}
                  </Text>
                </PressableScale>
              </View>
            ) : (
              <View style={styles.row}>
                <View style={[styles.pill, styles.replyPill]}>
                  <TextInput
                    value={reply}
                    onChangeText={setReply}
                    onFocus={() => setTyping(true)}
                    onBlur={() => setTyping(false)}
                    placeholder={`Reply to ${first}`}
                    placeholderTextColor="rgba(255,255,255,0.75)"
                    selectionColor="#fff"
                    style={styles.reply}
                    returnKeyType="send"
                    onSubmitEditing={sendReply}
                  />
                  {reply.trim() ? (
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel="Send reply"
                      scaleTo={0.88}
                      onPress={sendReply}
                      style={styles.send}
                    >
                      <Icon name="Send" size={17} color="#000" />
                    </PressableScale>
                  ) : (
                    ["like", "haha"].map((t) => (
                      <PressableScale
                        key={t}
                        accessibilityRole="button"
                        accessibilityLabel={`Send ${STORY_FACES[t]}`}
                        scaleTo={0.8}
                        hitSlop={6}
                        onPress={() => react(t)}
                        style={styles.face}
                      >
                        <Text style={styles.faceText}>{STORY_FACES[t]}</Text>
                      </PressableScale>
                    ))
                  )}
                </View>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={face === "love" ? "Unlike story" : "Like story"}
                  scaleTo={0.85}
                  onPress={heart}
                  style={[styles.pill, styles.round]}
                >
                  <Icon name="Heart" size={22} color={face === "love" ? LIKED : "#fff"} solid={face === "love"} />
                </PressableScale>
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel="Share"
                  scaleTo={0.85}
                  onPress={() => setSharing(true)}
                  style={[styles.pill, styles.round]}
                >
                  <Icon name="Share" size={21} color="#fff" />
                </PressableScale>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      )}

      <Sheet open={menu} onClose={() => setMenu(false)} height="fit">
        <PressableScale scaleTo={0.98} onPress={remove} style={styles.action} accessibilityRole="button">
          <Icon name="Trash2" size={21} color="hsl(4, 66%, 50%)" />
          <Text variant="body" color="hsl(4, 66%, 50%)">
            Delete story
          </Text>
        </PressableScale>
      </Sheet>

      {mine && (
        <Sheet
          open={viewers}
          onClose={() => setViewers(false)}
          height={0.38}
          expandTo={0.88}
          header={
            <Text variant="name" style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
              Viewers{seen.data?.length ? ` · ${seen.data.length}` : ""}
            </Text>
          }
        >
          <FlatList
            data={seen.data ?? []}
            keyExtractor={(v) => v.id}
            ListEmptyComponent={
              <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 32 }}>
                {seen.isLoading ? "Loading…" : "Nobody has seen this story yet."}
              </Text>
            }
            renderItem={({ item: v }) => (
              <PressableScale
                scaleTo={0.98}
                accessibilityRole="button"
                onPress={() => {
                  setViewers(false);
                  openProfile(v.id);
                }}
                style={styles.viewer}
              >
                <Avatar uri={v.avatar} name={v.name} size={40} />
                <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
                  {v.name}
                </Text>
                <Text variant="second" tone="muted">
                  {shortTime(v.at)}
                </Text>
              </PressableScale>
            )}
          />
        </Sheet>
      )}

      {!mine && (
        <EmberShareSheet item={{ kind: "story", story, ownerName: group.name }} me={me} open={sharing} onClose={() => setSharing(false)} />
      )}
    </View>
  );
}

/** A face you sent, rising and fading, so you know it went. */
function Burst({ emoji, bottom }: { emoji: string; bottom: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 1200, easing: Easing.out(Easing.cubic) });
  }, [t]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value * t.value,
    transform: [{ translateY: -260 * t.value }, { scale: 0.6 + t.value * 1.2 }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.burst, { bottom: bottom + 10 }, style]}>
      <Text style={{ fontSize: 64, lineHeight: 76 }}>{emoji}</Text>
    </Animated.View>
  );
}

function Bar({ state, progress }: { state: "done" | "now" | "todo"; progress: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: state === "done" ? 1 : state === "todo" ? 0 : progress.value }] }));
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, fill]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  clear: { flex: 1, backgroundColor: "transparent" },
  page: { flex: 1, overflow: "hidden", backgroundColor: "#000" },
  spinner: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 10, gap: 10 },
  bars: { flexDirection: "row", gap: 4 },
  bar: { flex: 1, height: 2.5, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.3)" },
  barFill: { flex: 1, backgroundColor: "#fff", transformOrigin: "left" },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 2 },
  bottomWrap: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bottom: { paddingHorizontal: 16, paddingTop: 28, gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  pill: {
    height: 50,
    borderRadius: 25,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.4)",
    backgroundColor: "rgba(20,18,15,0.35)",
    flexDirection: "row",
    alignItems: "center",
  },
  pillWide: { gap: 10, paddingHorizontal: 20 },
  pillText: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
  round: { width: 50, justifyContent: "center" },
  replyPill: { flex: 1, paddingLeft: 18, paddingRight: 6, gap: 2 },
  reply: { flex: 1, height: 48, color: "#fff", fontFamily: fonts.sans, fontSize: 15 },
  face: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  faceText: { fontSize: 24, lineHeight: 30 },
  send: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  burst: { position: "absolute", alignSelf: "center" },
  action: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
  viewer: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 8 },
});
