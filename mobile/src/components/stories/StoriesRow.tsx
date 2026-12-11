import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { pickPhotos } from "@/lib/pick";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { addStory, storiesKey, useStories, type StoryGroup } from "@/lib/stories";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { space, stagger } from "@/theme/tokens";

const SIZE = 64;

/** The ring round a story bubble: clay while there's something you haven't watched, a hairline after. */
function Ring({ unseen, children }: { unseen: boolean; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.ring, { borderColor: unseen ? colors.primary : colors.border, borderWidth: unseen ? 2 : 1 }]}>{children}</View>
  );
}

/** Your story first (tap + to add a photo), then your friends', unwatched ones first. */
export function StoriesRow() {
  const { colors } = useTheme();
  const me = useUserId();
  const profile = useMyProfile().data;
  const toast = useToast();
  const qc = useQueryClient();
  const groups = useStories(me).data ?? [];
  const mine = groups.find((g) => g.userId === me);
  const others = groups.filter((g) => g.userId !== me);
  const [adding, setAdding] = useState(false);

  const add = async () => {
    if (!me || adding) return;
    const picked = await pickPhotos(1);
    if (!picked?.[0]) return;
    setAdding(true);
    try {
      const p = await preparePhoto(picked[0].uri, picked[0].width, picked[0].height, 1600);
      const url = await uploadMedia("post-images", p.uri, "image/webp");
      await addStory(me, url, "image");
      haptic.success();
      playSound("posted");
      toast.show("Your story is up for 24 hours");
      qc.invalidateQueries({ queryKey: storiesKey(me) });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setAdding(false);
    }
  };

  const open = (g: StoryGroup) => {
    haptic.tick();
    router.push({ pathname: "/story/[userId]", params: { userId: g.userId } });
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
          <Ring unseen={false}>
            <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={SIZE} />
            {adding && (
              <View style={[StyleSheet.absoluteFill, styles.busy]}>
                <ActivityIndicator color="#fff" />
              </View>
            )}
          </Ring>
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
          <PressableScale scaleTo={0.95} accessibilityRole="button" accessibilityLabel={`${g.name}'s story`} onPress={() => open(g)}>
            <Ring unseen={g.unseen}>
              <Avatar uri={g.avatar} name={g.name} size={SIZE} />
            </Ring>
          </PressableScale>
          <Text variant="second" tone={g.unseen ? "default" : "muted"} numberOfLines={1} style={styles.name}>
            {g.name.split(" ")[0]}
          </Text>
        </Animated.View>
      ))}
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
});
