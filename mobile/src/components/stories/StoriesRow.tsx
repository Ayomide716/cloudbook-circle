import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Image } from "expo-image";
import { smallPhoto } from "@shared/photo-sizes";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { setStoryOrigin } from "@/components/stories/Iris";
import { Text } from "@/components/Text";
import { useMyProfile, useUserId } from "@/lib/session";
import { haptic } from "@/lib/haptics";
import { openProfile } from "@/lib/nav";
import { setStoryMuted, useStories, useStoriesLive, type StoryGroup } from "@/lib/stories";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space, stagger } from "@/theme/tokens";
import { CLOSE_GREEN } from "@/lib/stories";

const SIZE = 64;

/**
 * The ring round a story bubble: clay while there's something you haven't watched (green when
 * it's for close friends), a hairline after.
 */
function Ring({ unseen, close = false, children }: { unseen: boolean; close?: boolean; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.ring, { borderColor: unseen ? (close ? CLOSE_GREEN : colors.primary) : colors.border, borderWidth: unseen ? 2 : 1 }]}
    >
      {children}
    </View>
  );
}

/**
 * Your story first (tap + to add a photo), then your friends': unwatched ones newest first, then
 * watched ones, then muted people. New stories appear as they're posted. Hold a friend's bubble to
 * open their profile or mute (or unmute) their stories.
 */
export function StoriesRow() {
  const { colors } = useTheme();
  const toast = useToast();
  const me = useUserId();
  useStoriesLive(me);
  const [held, setHeld] = useState<StoryGroup | null>(null);
  const profile = useMyProfile().data;
  const groups = useStories(me).data ?? [];
  // The first photo of each unseen story is fetched ahead (its small copy), so a story opens
  // with its picture already there.
  const ahead = groups
    .filter((g) => g.unseen)
    .slice(0, 8)
    .map((g) => g.stories[0])
    .filter((st) => st?.type === "image")
    .map((st) => smallPhoto(st.url))
    .join("|");
  useEffect(() => {
    if (ahead) Image.prefetch(ahead.split("|"), "memory-disk").catch(() => {});
  }, [ahead]);
  const mine = groups.find((g) => g.userId === me);
  const others = groups.filter((g) => g.userId !== me);

  const add = () => {
    router.push("/story-new");
  };

  // Each ring's place on screen, so the story can grow out of it.
  const rings = useRef(new Map<string, ComponentRef<typeof View> | null>());
  const open = (g: StoryGroup) => {
    const go = () => router.push({ pathname: "/story/[userId]", params: { userId: g.userId } });
    const node = rings.current.get(g.userId);
    if (!node) {
      setStoryOrigin(null);
      return go();
    }
    node.measureInWindow((x: number, y: number, w: number, h: number) => {
      setStoryOrigin(w ? { userId: g.userId, x: x + w / 2, y: y + h / 2, r: w / 2 } : null);
      go();
    });
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.track}>
      <View style={styles.bubble}>
        <PressableScale
          scaleTo={0.95}
          accessibilityRole="button"
          accessibilityLabel={mine ? "Your story" : "Add to your story"}
          onPress={() => (mine ? open(mine) : add())}
        >
          <View ref={(n) => void (me && rings.current.set(me, n))} collapsable={false}>
            <Ring unseen={false}>
              <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={SIZE} />
            </Ring>
          </View>
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Add to your story"
          scaleTo={0.85}
          hitSlop={8}
          onPress={add}
          style={[styles.plus, { backgroundColor: colors.foreground, borderColor: colors.background }]}
        >
          <Icon name="Plus" size={12} color={colors.background} />
        </PressableScale>
        <Text variant="second" numberOfLines={1} style={styles.name}>
          Your story
        </Text>
      </View>
      {others.map((g, i) => (
        <Animated.View key={g.userId} entering={FadeIn.delay(stagger(i)).duration(260)} style={styles.bubble}>
          <PressableScale
            scaleTo={0.95}
            accessibilityRole="button"
            accessibilityLabel={`${g.name}'s story${g.muted ? ", muted" : ""}`}
            accessibilityHint="Hold for more options"
            onPress={() => open(g)}
            onLongPress={() => {
              haptic.hold();
              setHeld(g);
            }}
            style={g.muted ? { opacity: 0.45 } : undefined}
          >
            <View ref={(n) => void rings.current.set(g.userId, n)} collapsable={false}>
              <Ring unseen={g.unseen && !g.muted} close={g.stories.some((s) => !s.seen && s.audience === "close_friends")}>
                <Avatar uri={g.avatar} name={g.name} size={SIZE} />
              </Ring>
            </View>
          </PressableScale>
          <Text variant="second" tone={g.unseen && !g.muted ? "default" : "muted"} numberOfLines={1} style={styles.name}>
            {g.name.split(" ")[0]}
          </Text>
        </Animated.View>
      ))}
      <Sheet open={!!held} onClose={() => setHeld(null)} height="fit">
        {held && (
          <>
            <Pressable
              accessibilityRole="button"
              style={styles.sheetRow}
              onPress={() => {
                const who = held.userId;
                setHeld(null);
                openProfile(who);
              }}
            >
              <Icon name="User" size={21} color={colors.foreground} />
              <Text variant="body">View {held.name.split(" ")[0]}'s profile</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.sheetRow}
              onPress={() => {
                const g = held;
                setHeld(null);
                if (!me) return;
                const first = g.name.split(" ")[0];
                setStoryMuted(me, g.userId, !g.muted)
                  .then(() => toast.show(g.muted ? `${first}'s stories are back` : `${first}'s stories are muted. They won't know.`))
                  .catch(() => toast.show("Couldn't change that. Check your connection.", "error"));
              }}
            >
              <Icon name={held.muted ? "BellRing" : "BellOff"} size={21} color={colors.foreground} />
              <Text variant="body">
                {held.muted ? `Unmute ${held.name.split(" ")[0]}'s stories` : `Mute ${held.name.split(" ")[0]}'s stories`}
              </Text>
            </Pressable>
          </>
        )}
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  track: { paddingHorizontal: space.page, paddingVertical: 12, gap: 12 },
  bubble: { alignItems: "center", gap: 6, width: 74 },
  ring: { padding: 3, borderRadius: 999 },
  busy: { margin: 3, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  plus: {
    position: "absolute",
    right: 2,
    top: SIZE - 14,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { fontSize: 12, maxWidth: 74 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
});
