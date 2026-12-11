import { LinearGradient } from "expo-linear-gradient";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { shortTime } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { Iris, takeStoryOrigin } from "@/components/stories/Iris";
import { StoryOverlayLayer } from "@/components/stories/StoryOverlayLayer";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { deleteStory, replyToStory, storiesKey, useMarkSeen, useStories, type Story } from "@/lib/stories";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

const PHOTO_MS = 5000;

/**
 * A person's stories, one after another, full screen. Tap the right side for the next, the left
 * for the one before, hold to pause, swipe down to close. After the last, the next person's begin.
 */
export default function StoryViewer() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const me = useUserId();
  const groups = useStories(me).data ?? [];
  useSystemBars({ icons: "light", hideStatusBar: true });
  // Which person, and which of their stories. Fixed when the viewer opens, so the order doesn't
  // shift under you as stories are marked watched.
  const order = useRef<string[] | null>(null);
  if (!order.current && groups.length) order.current = groups.map((g) => g.userId);
  const [person, setPerson] = useState(userId);
  const group = groups.find((g) => g.userId === person);
  const [index, setIndex] = useState(() => {
    const g = groups.find((x) => x.userId === userId);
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
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    cancelAnimation(iris);
    iris.value = withTiming(0, { duration: 300, easing: Easing.in(Easing.quad) }, (done) => {
      if (done) scheduleOnRN(leave);
    });
  }, [iris, leave]);
  const step = useCallback(
    (dir: 1 | -1) => {
      if (!group) return close();
      const ni = index + dir;
      if (ni >= 0 && ni < group.stories.length) return setIndex(ni);
      const ids = order.current ?? [];
      const at = ids.indexOf(group.userId) + dir;
      const next = groups.find((g) => g.userId === ids[at]);
      if (!next) return dir === 1 ? close() : setIndex(0);
      setPerson(next.userId);
      setIndex(
        dir === 1
          ? Math.max(
              0,
              next.stories.findIndex((s) => !s.seen)
            )
          : next.stories.length - 1
      );
    },
    [group, groups, index, close]
  );

  return (
    <Iris at={person === from.userId ? from : { ...from, x: screenW / 2, y: screenH / 2 }} progress={iris}>
      {!group || !group.stories[index] ? (
        <View style={styles.root} />
      ) : (
        <StoryPage
          key={group.stories[index].id}
          story={group.stories[index]}
          group={group}
          index={index}
          me={me!}
          onStep={step}
          onClose={close}
        />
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
  onClose,
}: {
  story: Story;
  group: { userId: string; name: string; avatar: string | null; stories: Story[] };
  index: number;
  me: string;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const toast = useToast();
  const qc = useQueryClient();
  const markSeen = useMarkSeen(me);
  const mine = story.userId === me;
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reply, setReply] = useState("");
  const [voting, setVoting] = useState(false);
  const [loaded, setLoaded] = useState(story.type === "image" ? false : true);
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
  const paused = held || typing || menu || voting || !loaded || !focused;

  const player = useVideoPlayer(story.type === "video" ? story.url : null, (p) => {
    p.loop = false;
  });
  const { status } = useEvent(player, "statusChange", { status: player.status });

  // The fill of this story's bar, 0 to 1, on the UI thread.
  const progress = useSharedValue(0);
  const total = story.type === "video" ? Math.max(1, (player.duration || 15) * 1000) : PHOTO_MS;
  const advance = useCallback(() => onStep(1), [onStep]);

  useEffect(() => {
    markSeen(story);
    const next = group.stories[index + 1];
    if (next?.type === "image") Image.prefetch(next.url).catch(() => {});
    // Once, when this story opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (story.type === "video") {
      if (status !== "readyToPlay") return;
      if (paused) player.pause();
      else player.play();
    }
    if (paused) {
      cancelAnimation(progress);
      return;
    }
    const left = (1 - progress.value) * total;
    progress.value = withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
      if (done) scheduleOnRN(advance);
    });
  }, [paused, status, total, story.type, player, progress, advance]);

  // Swipe down to close: the story shrinks a little and follows the finger.
  const drag = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetY: [-1000, 12],
    failOffsetX: [-20, 20],
    onActivate: () => scheduleOnRN(setHeld, true),
    onUpdate: (e) => {
      drag.value = Math.max(0, e.translationY);
    },
    onDeactivate: (e) => {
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
    transform: [{ translateY: drag.value }, { scale: interpolate(drag.value, [0, height], [1, 0.85]) }],
    borderRadius: interpolate(drag.value, [0, 80], [0, 24], "clamp"),
  }));

  const sendReply = async () => {
    const text = reply.trim();
    if (!text) return;
    setReply("");
    haptic.light();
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
      haptic.success();
      await qc.invalidateQueries({ queryKey: storiesKey(me) });
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  return (
    <View style={styles.clear}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.root, backdrop]} />
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.page, sheet]}>
          {story.type === "image" ? (
            <>
              <Image source={{ uri: story.url }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
              <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.35)" }]} />
              <Image
                source={{ uri: story.url }}
                style={StyleSheet.absoluteFill}
                contentFit={fill ? "cover" : "contain"}
                transition={120}
                onLoad={(e) => {
                  const r = e.source.width / e.source.height;
                  setFill(r > 0.5 && r < 0.62);
                  setLoaded(true);
                }}
                onError={() => setLoaded(true)}
              />
            </>
          ) : (
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
          )}

          {/* Tap zones: a third on the left goes back, the rest goes on. Hold anywhere to pause. */}
          <View style={StyleSheet.absoluteFill} pointerEvents={typing ? "none" : "auto"}>
            <View style={{ flex: 1, flexDirection: "row" }}>
              <Pressable
                style={{ flex: 1 }}
                accessibilityLabel="Previous"
                onPress={() => {
                  haptic.tick();
                  onStep(-1);
                }}
                onLongPress={() => setHeld(true)}
                onPressOut={() => setHeld(false)}
                delayLongPress={180}
              />
              <Pressable
                style={{ flex: 2 }}
                accessibilityLabel="Next"
                onPress={() => {
                  haptic.tick();
                  onStep(1);
                }}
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
              caption={story.caption}
              mine={mine}
              me={me}
              onPause={setVoting}
              bottomInset={insets.bottom}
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
        </Animated.View>
      </GestureDetector>

      {!mine && !held && (
        <KeyboardAvoidingView behavior="padding" style={[styles.replyWrap, { paddingBottom: insets.bottom + 10 }]}>
          <TextInput
            value={reply}
            onChangeText={setReply}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            placeholder={`Reply to ${group.name.split(" ")[0]}`}
            placeholderTextColor="rgba(255,255,255,0.7)"
            selectionColor="#fff"
            style={styles.reply}
            returnKeyType="send"
            onSubmitEditing={sendReply}
          />
          {!!reply.trim() && (
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="Send reply"
              scaleTo={0.88}
              onPress={sendReply}
              style={styles.send}
            >
              <Icon name="Send" size={18} color="#000" />
            </PressableScale>
          )}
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
    </View>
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
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 10, gap: 10 },
  bars: { flexDirection: "row", gap: 4 },
  bar: { flex: 1, height: 2.5, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.3)" },
  barFill: { flex: 1, backgroundColor: "#fff", transformOrigin: "left" },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 2 },
  replyWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  reply: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.45)",
    paddingHorizontal: 18,
    color: "#fff",
    fontFamily: fonts.sans,
    fontSize: 15,
    backgroundColor: "rgba(0,0,0,0.2)",
  },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  action: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
});
