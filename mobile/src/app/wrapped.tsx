/**
 * Ember Wrapped: your month or year on Ember as story-style slides. Tap the right side for the
 * next slide, the left to go back, hold to pause. The last slide is a card you can save or share.
 */
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { saveLocalToPhone, shareLocalFile } from "@/lib/share-file";
import { useMyProfile, useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { setPref, usePrefs } from "@/lib/prefs";
import { useWrappedMusic } from "@/lib/wrapped-music";
import { periodRange, useWrapped, WEEKDAYS, WrappedNotReady, type Period, type Wrapped } from "@/lib/wrapped";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";

const SLIDE_MS = 5200;
const INK = "#FBF6EE";
const SOFT = "rgba(251,246,238,0.72)";
const PALETTES: [string, string, string][] = [
  ["#D9774F", "#B5593A", "#5E2A1A"],
  ["#2F2A6B", "#5B3FA0", "#C2618E"],
  ["#0F4C47", "#1D7A6B", "#E0B252"],
  ["#5E1E2B", "#A4364A", "#F08A5D"],
  ["#1B2D4F", "#2E5C8A", "#7FC2D6"],
  ["#3B2A1A", "#8A5A2B", "#E7B66B"],
  ["#2A1B3D", "#6B2F6B", "#F2A65A"],
  ["#141210", "#3A2A20", "#B5593A"],
];
const PERIODS: { value: Period; label: string }[] = [
  { value: "this-month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "this-year", label: "This year" },
  { value: "last-year", label: "Last year" },
];

/** A number that counts up when its slide appears. */
function CountUp({ to, style }: { to: number; style: object }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!to) return setN(0);
    const start = Date.now();
    const dur = Math.min(1400, 500 + to * 8);
    const id = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / dur);
      setN(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t >= 1) clearInterval(id);
    }, 32);
    return () => clearInterval(id);
  }, [to]);
  return <Text style={style}>{n.toLocaleString()}</Text>;
}

type Slide = { key: string; render: () => React.ReactNode };

function slidesFor(w: Wrapped, label: string, name: string): Slide[] {
  const out: Slide[] = [];
  const total = w.posts + w.reels + w.stories;
  out.push({
    key: "intro",
    render: () => (
      <View style={styles.center}>
        <Animated.Text entering={FadeInDown.delay(150).duration(500)} style={styles.kicker}>
          EMBER WRAPPED
        </Animated.Text>
        <Animated.Text entering={ZoomIn.delay(300).springify().damping(12)} style={styles.hero}>
          {label}
        </Animated.Text>
        <Animated.Text entering={FadeInUp.delay(700).duration(500)} style={styles.line}>
          Here's how {name} spent it on Ember.
        </Animated.Text>
      </View>
    ),
  });
  out.push({
    key: "shared",
    render: () => (
      <View style={styles.center}>
        <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
          You shared
        </Animated.Text>
        <CountUp to={total} style={styles.big} />
        <Animated.Text entering={FadeInUp.delay(300).duration(400)} style={styles.line}>
          {total === 1 ? "thing" : "things"} with your people
        </Animated.Text>
        <Animated.View entering={FadeIn.delay(900).duration(500)} style={styles.chips}>
          <Stat n={w.posts} label="posts" />
          <Stat n={w.photos} label="with photos" />
          <Stat n={w.reels} label="reels" />
          <Stat n={w.stories} label="stories" />
        </Animated.View>
      </View>
    ),
  });
  out.push({
    key: "love",
    render: () => (
      <View style={styles.center}>
        <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
          People loved it
        </Animated.Text>
        <CountUp to={w.reactions} style={styles.big} />
        <Animated.Text entering={FadeInUp.delay(300).duration(400)} style={styles.line}>
          {w.reactions === 1 ? "reaction" : "reactions"} on your posts and reels
        </Animated.Text>
        <Animated.View entering={FadeIn.delay(900).duration(500)} style={styles.chips}>
          <Stat n={w.comments} label="comments" />
          <Stat n={w.story_views} label="story views" />
        </Animated.View>
      </View>
    ),
  });
  out.push({
    key: "chats",
    render: () => (
      <View style={styles.center}>
        <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
          You sent
        </Animated.Text>
        <CountUp to={w.messages} style={styles.big} />
        <Animated.Text entering={FadeInUp.delay(300).duration(400)} style={styles.line}>
          messages to {w.people} {w.people === 1 ? "person" : "people"}
        </Animated.Text>
      </View>
    ),
  });
  if (w.top_friend) {
    const f = w.top_friend;
    out.push({
      key: "friend",
      render: () => (
        <View style={styles.center}>
          <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
            Your most-messaged friend
          </Animated.Text>
          <Animated.View entering={ZoomIn.delay(250).springify().damping(11)} style={styles.ring}>
            <Avatar uri={f.avatar} name={f.name} size={132} />
          </Animated.View>
          <Animated.Text entering={FadeInUp.delay(500).duration(400)} style={styles.name}>
            {f.name ?? "A friend"}
          </Animated.Text>
          <Animated.Text entering={FadeInUp.delay(700).duration(400)} style={styles.line}>
            {f.messages.toLocaleString()} messages between you
          </Animated.Text>
        </View>
      ),
    });
  }
  if (w.top_post && w.top_post.reactions > 0) {
    const p = w.top_post;
    out.push({
      key: "post",
      render: () => (
        <View style={styles.center}>
          <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
            Your most-loved post
          </Animated.Text>
          <Animated.View entering={ZoomIn.delay(200).springify().damping(13)} style={styles.postCard}>
            {p.image ? <Image source={{ uri: p.image }} style={styles.postPhoto} contentFit="cover" /> : null}
            {!!p.content && (
              <Text style={styles.postText} numberOfLines={p.image ? 3 : 8} color="#2B2723">
                {p.content}
              </Text>
            )}
          </Animated.View>
          <Animated.Text entering={FadeInUp.delay(600).duration(400)} style={styles.line}>
            {p.reactions.toLocaleString()} {p.reactions === 1 ? "reaction" : "reactions"}
          </Animated.Text>
        </View>
      ),
    });
  }
  out.push({
    key: "rhythm",
    render: () => (
      <View style={styles.center}>
        <Animated.Text entering={FadeInDown.duration(400)} style={styles.line}>
          You showed up on
        </Animated.Text>
        <CountUp to={w.active_days} style={styles.big} />
        <Animated.Text entering={FadeInUp.delay(300).duration(400)} style={styles.line}>
          {w.active_days === 1 ? "day" : "different days"}
        </Animated.Text>
        <Animated.View entering={FadeIn.delay(900).duration(500)} style={{ gap: 6, alignItems: "center", marginTop: 18 }}>
          {!!w.busiest_weekday && <Text style={styles.small}>Your busiest day: {WEEKDAYS[w.busiest_weekday]}</Text>}
          {w.new_friends > 0 && (
            <Text style={styles.small}>
              {w.new_friends} new {w.new_friends === 1 ? "friend" : "friends"}
            </Text>
          )}
        </Animated.View>
      </View>
    ),
  });
  return out;
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipN}>{n.toLocaleString()}</Text>
      <Text style={styles.chipL}>{label}</Text>
    </View>
  );
}

/** The card at the end: the year or month on one image, to save or share. */
function SummaryCard({ w, label, name, avatar }: { w: Wrapped; label: string; name: string; avatar: string | null }) {
  const rows: [string, number][] = [
    ["Posts", w.posts],
    ["Reels", w.reels],
    ["Stories", w.stories],
    ["Reactions", w.reactions],
    ["Messages", w.messages],
    ["Active days", w.active_days],
  ];
  return (
    <View style={styles.summary}>
      <LinearGradient colors={PALETTES[0]} start={{ x: 0, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
      <Text style={styles.kicker}>EMBER WRAPPED</Text>
      <Text style={styles.summaryTitle}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 }}>
        <Avatar uri={avatar} name={name} size={40} />
        <Text style={styles.summaryName} numberOfLines={1}>
          {name}
        </Text>
      </View>
      <View style={styles.grid}>
        {rows.map(([l, n]) => (
          <View key={l} style={styles.cell}>
            <Text style={styles.cellN}>{n.toLocaleString()}</Text>
            <Text style={styles.cellL}>{l}</Text>
          </View>
        ))}
      </View>
      {w.top_friend && <Text style={styles.small}>Most-messaged: {w.top_friend.name ?? "a friend"}</Text>}
      <Text style={styles.wordmark}>ember.</Text>
    </View>
  );
}

export default function WrappedScreen() {
  const music = usePrefs().wrappedMusic;
  useWrappedMusic(music);
  useSystemBars({ icons: "light" });
  const params = useLocalSearchParams<{ period?: Period }>();
  const [period, setPeriod] = useState<Period>(
    PERIODS.some((p) => p.value === params.period) ? params.period! : new Date().getDate() <= 7 ? "last-month" : "this-month"
  );
  const me = useUserId();
  const profile = useMyProfile().data;
  const q = useWrapped(me, period);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const toast = useToast();
  const label = periodRange(period).label;
  const name = profile?.full_name ?? "You";
  const slides = q.data ? slidesFor(q.data, label, name.split(" ")[0]) : [];
  const count = slides.length + 1;
  const [i, setI] = useState(0);
  const progress = useSharedValue(0);
  const paused = useRef(false);
  const card = useRef<ComponentRef<typeof View>>(null);
  const [busy, setBusy] = useState<"save" | "share" | null>(null);

  useEffect(() => setI(0), [period]);

  const next = () => setI((x) => Math.min(count - 1, x + 1));
  const back = () => setI((x) => Math.max(0, x - 1));

  useEffect(() => {
    if (!q.data) return;
    progress.value = 0;
    if (i >= count - 1) return;
    progress.value = withTiming(1, { duration: SLIDE_MS, easing: Easing.linear }, (done) => {
      if (done) runOnJS(next)();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, q.data, count]);

  const pause = () => {
    paused.current = true;
    cancelAnimation(progress);
  };
  const resume = () => {
    if (!paused.current) return;
    paused.current = false;
    if (i >= count - 1) return;
    const left = (1 - progress.value) * SLIDE_MS;
    progress.value = withTiming(1, { duration: left, easing: Easing.linear }, (done) => {
      if (done) runOnJS(next)();
    });
  };

  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  const take = async (how: "save" | "share") => {
    if (!card.current) return;
    setBusy(how);
    try {
      const uri = await captureRef(card, { format: "png", width: 1080, height: 1920, result: "tmpfile" });
      if (how === "save") {
        const r = await saveLocalToPhone(uri);
        toast.show(
          r === "saved" ? "Saved to your gallery" : "Ember needs permission to save to your gallery",
          r === "saved" ? "success" : "error"
        );
      } else await shareLocalFile(uri, "image/png");
    } catch {
      toast.show("Couldn't make the image. Try again.", "error");
    } finally {
      setBusy(null);
    }
  };

  const palette = PALETTES[i % PALETTES.length];
  const notReady = q.error instanceof WrappedNotReady;

  return (
    <View style={styles.root}>
      <LinearGradient colors={palette} start={{ x: 0, y: 0 }} end={{ x: 0.6, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        {!!q.data && (
          <View style={styles.bars}>
            {Array.from({ length: count }, (_, k) => (
              <View key={k} style={styles.barTrack}>
                {k < i ? (
                  <View style={[styles.barFill, { width: "100%" }]} />
                ) : k === i ? (
                  <Animated.View style={[styles.barFill, bar]} />
                ) : null}
              </View>
            ))}
          </View>
        )}
        <View style={styles.topRow}>
          <View style={styles.periods}>
            {PERIODS.map((p) => (
              <PressableScale
                key={p.value}
                onPress={() => {
                  haptic.select();
                  setPeriod(p.value);
                }}
                style={[styles.period, p.value === period && styles.periodOn]}
              >
                <Text style={[styles.periodText, p.value === period && { color: "#1B1A17" }]}>{p.label}</Text>
              </PressableScale>
            ))}
          </View>
          <PressableScale
            accessibilityLabel={music ? "Turn the music off" : "Turn the music on"}
            hitSlop={12}
            onPress={() => {
              haptic.select();
              setPref("wrappedMusic", !music);
            }}
            style={{ marginRight: 14 }}
          >
            <Icon name={music ? "Volume2" : "VolumeX"} size={22} color={INK} />
          </PressableScale>
          <PressableScale
            accessibilityLabel="Close"
            hitSlop={12}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          >
            <Icon name="X" size={24} color={INK} />
          </PressableScale>
        </View>
      </View>

      {q.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={INK} size="large" />
          <Text style={[styles.line, { marginTop: 16 }]}>Adding up your {label}…</Text>
        </View>
      ) : q.isError ? (
        <View style={styles.center}>
          <Text style={styles.name}>{notReady ? "Almost ready" : "Couldn't load"}</Text>
          <Text style={[styles.line, { marginTop: 8 }]}>
            {notReady ? "Ember Wrapped needs a small server update first. Check back soon." : "Check your connection and try again."}
          </Text>
          {!notReady && (
            <PressableScale onPress={() => q.refetch()} style={[styles.action, { marginTop: 20 }]}>
              <Text style={styles.actionText}>Try again</Text>
            </PressableScale>
          )}
        </View>
      ) : i < slides.length ? (
        <Pressable
          style={{ flex: 1 }}
          onPressIn={pause}
          onPressOut={resume}
          onPress={(e) => (e.nativeEvent.locationX < width * 0.3 ? back() : next())}
        >
          <Animated.View key={`${period}-${i}`} entering={FadeIn.duration(350)} style={{ flex: 1 }}>
            {slides[i].render()}
          </Animated.View>
        </Pressable>
      ) : q.data ? (
        <Animated.View entering={FadeIn.duration(350)} style={[styles.center, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable onPress={back} style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: width * 0.15 }} />
          <View style={styles.preview}>
            <View ref={card} collapsable={false} style={{ width: 1080 / 3, height: 1920 / 3 }}>
              <SummaryCard w={q.data} label={label} name={name} avatar={profile?.avatar_url ?? null} />
            </View>
          </View>
          <View style={styles.actions}>
            <PressableScale onPress={() => take("save")} style={styles.action}>
              {busy === "save" ? <ActivityIndicator color="#1B1A17" /> : <Icon name="Download" size={18} color="#1B1A17" />}
              <Text style={styles.actionText}>Save</Text>
            </PressableScale>
            <PressableScale onPress={() => take("share")} style={styles.action}>
              {busy === "share" ? <ActivityIndicator color="#1B1A17" /> : <Icon name="Share2" size={18} color="#1B1A17" />}
              <Text style={styles.actionText}>Share</Text>
            </PressableScale>
          </View>
          <PressableScale onPress={() => setI(0)} hitSlop={10}>
            <Text style={[styles.small, { marginTop: 14 }]}>Watch again</Text>
          </PressableScale>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#141210" },
  top: { paddingHorizontal: 12, gap: 10, zIndex: 2 },
  bars: { flexDirection: "row", gap: 4 },
  barTrack: { flex: 1, height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.28)", overflow: "hidden" },
  barFill: { height: 3, backgroundColor: INK },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  periods: { flexDirection: "row", gap: 6, flexShrink: 1, flexWrap: "wrap" },
  period: { paddingHorizontal: 10, height: 28, borderRadius: 14, justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
  periodOn: { backgroundColor: INK },
  periodText: { fontFamily: fonts.sansSemiBold, fontSize: 12, color: INK },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  kicker: { fontFamily: fonts.sansBold, fontSize: 13, letterSpacing: 3, color: SOFT, marginBottom: 10 },
  hero: { fontFamily: fonts.serif, fontSize: 64, lineHeight: 72, color: INK, textAlign: "center" },
  big: { fontFamily: fonts.serif, fontSize: 96, lineHeight: 108, color: INK, textAlign: "center" },
  line: { fontFamily: fonts.sansMedium, fontSize: 19, lineHeight: 26, color: SOFT, textAlign: "center" },
  name: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 40, color: INK, textAlign: "center", marginTop: 16 },
  small: { fontFamily: fonts.sansSemiBold, fontSize: 15, color: SOFT, textAlign: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 24 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center" },
  chipN: { fontFamily: fonts.sansBold, fontSize: 20, color: INK },
  chipL: { fontFamily: fonts.sansMedium, fontSize: 12, color: SOFT },
  ring: { padding: 6, borderRadius: 999, borderWidth: 3, borderColor: INK, marginTop: 20 },
  postCard: { width: 260, borderRadius: 20, backgroundColor: "#FBF6EE", overflow: "hidden", marginVertical: 20 },
  postPhoto: { width: 260, height: 260 },
  postText: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 24, padding: 16 },
  preview: { borderRadius: 20, overflow: "hidden", elevation: 12 },
  summary: { flex: 1, padding: 24, justifyContent: "center" },
  summaryTitle: { fontFamily: fonts.serif, fontSize: 44, lineHeight: 50, color: INK, marginBottom: 16 },
  summaryName: { fontFamily: fonts.sansSemiBold, fontSize: 16, color: INK, flexShrink: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 14, marginBottom: 18 },
  cell: { width: "50%" },
  cellN: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 36, color: INK },
  cellL: { fontFamily: fonts.sansMedium, fontSize: 13, color: SOFT },
  wordmark: { position: "absolute", bottom: 20, right: 24, fontFamily: fonts.serif, fontSize: 22, color: INK },
  actions: { flexDirection: "row", gap: 12, marginTop: 20 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 46,
    paddingHorizontal: 22,
    borderRadius: 23,
    backgroundColor: INK,
  },
  actionText: { fontFamily: fonts.sansSemiBold, fontSize: 15, color: "#1B1A17" },
});
