import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { TaggedText } from "@/components/TaggedText";
import { hasTags } from "@/lib/hashtags";
import type { StoryOverlay } from "@/lib/stories";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { openProfile } from "@/lib/nav";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

/**
 * The 9:16 frame a story is drawn in, centred on the screen: filling it (`cover`, cropped a
 * little at the sides on a tall phone) or whole within it (`contain`).
 */
export function useStoryFrame(fill = false) {
  const { width, height } = useWindowDimensions();
  const w = fill ? Math.max(width, (height * 9) / 16) : Math.min(width, (height * 9) / 16);
  const h = (w * 16) / 9;
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
}

/**
 * What can be tapped on a story, laid exactly over it: a poll to vote on (then the results), the
 * people mentioned (open their profile), the post it shares, and its caption. The same data as
 * the web's stories.overlay.
 */
export function StoryOverlayLayer({
  storyId,
  overlay,
  caption,
  mine,
  me,
  onPause,
  bottomInset,
  fill = false,
}: {
  storyId: string;
  overlay: StoryOverlay | null;
  caption: string | null;
  mine: boolean;
  me: string;
  onPause: (paused: boolean) => void;
  bottomInset: number;
  /** The story fills the screen (see useStoryFrame). */
  fill?: boolean;
}) {
  const frame = useStoryFrame(fill);
  if (!overlay && !caption) return null;
  const at = (x: number, y: number) => ({ left: frame.left + x * frame.width, top: frame.top + y * frame.height });
  const open = (path: Parameters<typeof router.push>[0]) => {
    router.push(path);
  };
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {overlay?.mentions?.map((m) => (
        // An invisible button over the mention sticker drawn on the picture.
        <PressableScale
          key={m.id}
          accessibilityRole="button"
          accessibilityLabel={`Open ${m.name}'s profile`}
          onPress={() => open({ pathname: "/profile/[id]", params: { id: m.id } })}
          style={[styles.mention, at(m.x, m.y)]}
        />
      ))}
      {overlay?.poll && (
        <View pointerEvents="box-none" style={[styles.pollAnchor, at(overlay.poll.x, overlay.poll.y), { width: frame.width * 0.68 }]}>
          <StoryPollCard storyId={storyId} poll={overlay.poll} mine={mine} me={me} onPause={onPause} width={frame.width * 0.68} />
        </View>
      )}
      {overlay?.post_id && (
        <PressableScale
          accessibilityRole="button"
          onPress={() => open({ pathname: "/post/[id]", params: { id: overlay.post_id! } })}
          style={[styles.viewPost, { bottom: bottomInset + 12 }]}
        >
          <Icon name="Link" size={16} color="#171512" />
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14 }} color="#171512">
            View post
          </Text>
        </PressableScale>
      )}
      {overlay?.from && (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Shared from ${overlay.from.name}'s story. Open their profile`}
          onPress={() => openProfile(overlay.from!.user_id)}
          style={[styles.viewPost, styles.from, { bottom: bottomInset + 12 }]}
        >
          <Icon name="RefreshCw" size={15} color="#fff" />
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14 }} color="#fff" numberOfLines={1}>
            From {overlay.from.name}
          </Text>
        </PressableScale>
      )}
      {!!caption && (
        <View pointerEvents={hasTags(caption) ? "box-none" : "none"} style={[styles.caption, { bottom: bottomInset + (mine ? 28 : 84) }]}>
          <TaggedText variant="body" color="#fff" tagColor="#fff" style={{ textAlign: "center" }}>
            {caption}
          </TaggedText>
        </View>
      )}
    </View>
  );
}

function StoryPollCard({
  storyId,
  poll,
  mine,
  me,
  onPause,
  width,
}: {
  storyId: string;
  poll: NonNullable<StoryOverlay["poll"]>;
  mine: boolean;
  me: string;
  onPause: (p: boolean) => void;
  width: number;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [results, setResults] = useState<number[] | null>(null);
  const [voters, setVoters] = useState(false);

  const loadResults = async () => {
    const { data } = await supabase.rpc("story_poll_results", { _story: storyId });
    const rows = (data ?? []) as { option: number; votes: number }[];
    setResults(poll.options.map((_, i) => Number(rows.find((r) => r.option === i)?.votes ?? 0)));
  };

  useEffect(() => {
    let live = true;
    setPicked(null);
    setResults(null);
    (async () => {
      // Your own poll shows its results straight away, and you can vote in it too (as on Instagram).
      if (mine) loadResults();
      const { data } = await supabase.from("story_poll_votes").select("option").eq("story_id", storyId).eq("user_id", me).maybeSingle();
      if (!live || !data) return;
      setPicked(data.option);
      if (!mine) await loadResults();
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyId, mine]);

  const vote = async (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    onPause(true);
    await supabase.from("story_poll_votes").insert({ story_id: storyId, user_id: me, option: i });
    await loadResults();
    setTimeout(() => onPause(false), 1200);
  };

  const total = results?.reduce((a, b) => a + b, 0) ?? 0;
  return (
    <Animated.View entering={FadeIn.duration(200)} style={[styles.poll, { width }]}>
      <Text style={styles.pollQ} color="#171512">
        {poll.question}
      </Text>
      {poll.options.map((o, i) => {
        const pct = results && total ? Math.round((results[i] / total) * 100) : 0;
        return (
          <PressableScale
            key={i}
            accessibilityRole="button"
            accessibilityLabel={results ? `${o}, ${pct} percent` : `Vote ${o}`}
            disabled={picked !== null}
            scaleTo={0.97}
            onPress={() => vote(i)}
            style={styles.pollOption}
          >
            {results && <View style={[styles.pollFill, { width: `${pct}%` }, picked === i && styles.pollFillMine]} />}
            <Text style={styles.pollText} color="#171512" numberOfLines={1}>
              {o}
            </Text>
            {results && (
              <Text style={styles.pollText} color="#171512">
                {pct}%
              </Text>
            )}
          </PressableScale>
        );
      })}
      {mine && results && (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="See who voted"
          disabled={!total}
          hitSlop={8}
          onPress={() => {
            onPause(true);
            setVoters(true);
          }}
        >
          <Text variant="second" color="rgba(23,21,18,0.6)" style={{ textAlign: "center", fontSize: 12 }}>
            {total} {total === 1 ? "vote" : "votes"}
            {total ? " · See who voted" : ""}
          </Text>
        </PressableScale>
      )}
      {mine && (
        <PollVoters
          open={voters}
          storyId={storyId}
          options={poll.options}
          onClose={() => {
            setVoters(false);
            onPause(false);
          }}
        />
      )}
    </Animated.View>
  );
}

type Voter = { user_id: string; option: number; name: string; avatar: string | null };

/**
 * Who voted on your story poll, under each answer, as on Instagram. Only the story's owner can
 * read other people's votes (the database's rule), so only they see this.
 */
function PollVoters({ open, storyId, options, onClose }: { open: boolean; storyId: string; options: string[]; onClose: () => void }) {
  const { colors } = useTheme();
  const [list, setList] = useState<Voter[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    (async () => {
      const { data: votes } = await supabase.from("story_poll_votes").select("user_id, option").eq("story_id", storyId);
      const ids = [...new Set((votes ?? []).map((v) => v.user_id))];
      const { data: people } = ids.length
        ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
        : { data: [] as { id: string; full_name: string | null; avatar_url: string | null }[] };
      const who = new Map((people ?? []).map((p) => [p.id, p]));
      if (live)
        setList(
          (votes ?? []).map((v) => ({
            user_id: v.user_id,
            option: v.option,
            name: who.get(v.user_id)?.full_name ?? "Someone",
            avatar: who.get(v.user_id)?.avatar_url ?? null,
          }))
        );
    })();
    return () => {
      live = false;
    };
  }, [open, storyId]);
  return (
    <Sheet open={open} onClose={onClose} height={0.6}>
      <Text variant="sectionTitle" style={{ textAlign: "center", marginBottom: 8 }}>
        Who voted
      </Text>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.page, paddingBottom: 16, gap: 18 }}>
        {list === null ? (
          <Text variant="second" tone="muted" style={{ textAlign: "center" }}>
            Loading…
          </Text>
        ) : (
          options.map((o, i) => {
            const here = list.filter((v) => v.option === i);
            return (
              <View key={i} style={{ gap: 8 }}>
                <Text variant="name">
                  {o}{" "}
                  <Text variant="second" tone="muted">
                    · {here.length}
                  </Text>
                </Text>
                {here.length === 0 ? (
                  <Text variant="second" tone="muted">
                    No votes yet
                  </Text>
                ) : (
                  here.map((v) => (
                    <PressableScale
                      key={v.user_id}
                      scaleTo={0.98}
                      onPress={() => {
                        onClose();
                        setTimeout(() => openProfile(v.user_id), 260);
                      }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
                    >
                      <Avatar uri={v.avatar} name={v.name} size={34} />
                      <Text variant="body" color={colors.foreground}>
                        {v.name}
                      </Text>
                    </PressableScale>
                  ))
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  mention: { position: "absolute", width: 140, height: 44, marginLeft: -70, marginTop: -22, borderRadius: 12 },
  pollAnchor: { position: "absolute", alignItems: "center", transform: [{ translateX: "-50%" }, { translateY: "-50%" }] },
  poll: { backgroundColor: "#fff", borderRadius: 18, padding: 12, gap: 6, shadowOpacity: 0.2, shadowRadius: 18, elevation: 8 },
  pollQ: { fontFamily: fonts.sansSemiBold, fontSize: 16, lineHeight: 21, textAlign: "center", marginBottom: 4 },
  pollOption: {
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(23,21,18,0.06)",
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  pollFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(23,21,18,0.1)" },
  pollFillMine: { backgroundColor: "hsla(15, 52%, 43%, 0.25)" },
  pollText: { fontFamily: fonts.sansMedium, fontSize: 14, flexShrink: 1 },
  viewPost: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: "#fff",
  },
  from: { backgroundColor: "rgba(20,18,15,0.55)", maxWidth: "80%" },
  caption: {
    position: "absolute",
    left: 24,
    right: 24,
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
