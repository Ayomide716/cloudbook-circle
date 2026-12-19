/**
 * Two small cards at the top of Home: friends with a birthday today (with a quick wish), and
 * your memories from this day in earlier years. Each can be closed for the day.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useBirthdaysToday } from "@/lib/birthdays";
import { useMemories, yearsAgo } from "@/lib/memories";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";
import { useQuery } from "@tanstack/react-query";
import { fetchAnnouncements } from "@/lib/admin";
import { setPref, usePrefs } from "@/lib/prefs";

// Per account, so hiding a card on a shared phone hides it only for the account that hid it.
const closedKey = (me: string, what: string) => `ember:home-card-closed:${me}:${what}`;

function useClosedToday(me: string, what: string) {
  const [closed, setClosed] = useState(true);
  const today = new Date().toDateString();
  useEffect(() => {
    AsyncStorage.getItem(closedKey(me, what))
      .then((v) => setClosed(v === today))
      .catch(() => setClosed(false));
  }, [me, what, today]);
  const close = () => {
    setClosed(true);
    AsyncStorage.setItem(closedKey(me, what), today).catch(() => {});
  };
  return [closed, close] as const;
}

const first = (name: string) => name.split(" ")[0] || name;

export function BirthdaysCard({ me }: { me: string }) {
  const { colors } = useTheme();
  const today = useBirthdaysToday(me);
  const [closed, close] = useClosedToday(me, "birthdays");
  if (closed || !today.length) return null;
  const one = today[0];
  const wish = (id: string, name: string) =>
    router.push({ pathname: "/chat/[id]", params: { id, text: `Happy birthday, ${first(name)}! 🎉` } });
  return (
    <Animated.View
      entering={FadeIn.duration(260)}
      exiting={FadeOut.duration(180)}
      layout={LinearTransition}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={[styles.badge, { backgroundColor: colors.primary }]}>
        <Icon name="Cake" size={22} color={colors.primaryForeground} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={styles.title} numberOfLines={2}>
          {today.length === 1
            ? `${one.name}'s birthday is today`
            : `${first(one.name)} and ${today.length - 1} other${today.length > 2 ? "s" : ""} have birthdays today`}
        </Text>
        <View style={{ flexDirection: "row" }}>
          {today.slice(0, 5).map((f, i) => (
            <PressableScale key={f.id} onPress={() => wish(f.id, f.name)} style={{ marginLeft: i ? -8 : 0 }}>
              <View style={{ borderRadius: 99, borderWidth: 2, borderColor: colors.card }}>
                <Avatar uri={f.avatar} name={f.name} size={26} />
              </View>
            </PressableScale>
          ))}
        </View>
      </View>
      <Button label={today.length === 1 ? `Wish ${first(one.name)}` : "Wish them"} variant="soft" onPress={() => wish(one.id, one.name)} />
      <PressableScale accessibilityLabel="Hide birthdays for today" hitSlop={10} onPress={close} style={styles.close}>
        <Icon name="X" size={14} color={colors.mutedForeground} />
      </PressableScale>
    </Animated.View>
  );
}

export function MemoriesCard({ me }: { me: string }) {
  const { colors } = useTheme();
  const memories = useMemories(me).data ?? [];
  const [closed, close] = useClosedToday(me, "memories");
  if (closed || !memories.length) return null;
  const top = memories[0];
  const photo = top.post.image_urls[0] ?? null;
  return (
    <Animated.View entering={FadeIn.duration(260)} exiting={FadeOut.duration(180)} layout={LinearTransition}>
      <PressableScale
        scaleTo={0.985}
        onPress={() => router.push("/memories")}
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        {photo ? (
          <Image source={{ uri: photo }} style={styles.thumb} contentFit="cover" transition={150} />
        ) : (
          <View style={[styles.badge, { backgroundColor: colors.accent }]}>
            <Icon name="History" size={22} color={colors.primary} />
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="second" tone="primary" style={{ fontFamily: fonts.sansSemiBold }}>
            On this day · {yearsAgo(top.years)}
          </Text>
          <Text style={styles.title} numberOfLines={2}>
            {memories.length === 1 ? "You have a memory to look back on" : `You have ${memories.length} memories to look back on`}
          </Text>
        </View>
        <Icon name="ChevronRight" size={18} color={colors.mutedForeground} />
        <PressableScale accessibilityLabel="Hide memories for today" hitSlop={10} onPress={close} style={styles.close}>
          <Icon name="X" size={14} color={colors.mutedForeground} />
        </PressableScale>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: space.page,
    marginTop: 10,
    padding: 12,
    paddingRight: 28,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  thumb: { width: 52, height: 52, borderRadius: 12 },
  title: { fontFamily: fonts.sansSemiBold, fontSize: 15, lineHeight: 20 },
  close: { position: "absolute", top: 6, right: 6, width: 22, height: 22, alignItems: "center", justifyContent: "center" },
});

/** The newest announcement from Ember's team, until it ends or you close it. */
export function AnnouncementCard({ me }: { me: string }) {
  const { colors } = useTheme();
  // Closed announcements are kept as "account:announcement", so each account closes its own.
  const closed = usePrefs().closedAnnouncements;
  const list =
    useQuery({ queryKey: ["announcements", "active"], staleTime: 5 * 60_000, queryFn: () => fetchAnnouncements(true) }).data ?? [];
  const a = list.find((x) => !closed.includes(`${me}:${x.id}`));
  if (!a) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(260)}
      exiting={FadeOut.duration(180)}
      layout={LinearTransition}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={[styles.badge, { backgroundColor: colors.primary }]}>
        <Icon name="Megaphone" size={22} color={colors.primaryForeground} />
      </View>
      <View style={{ flex: 1, gap: 4, paddingRight: 18 }}>
        <Text style={styles.title}>{a.title}</Text>
        {!!a.body && (
          <Text variant="second" tone="muted">
            {a.body}
          </Text>
        )}
      </View>
      <PressableScale
        accessibilityLabel="Close this announcement"
        hitSlop={10}
        onPress={() => setPref("closedAnnouncements", [...closed.slice(-60), `${me}:${a.id}`])}
        style={styles.close}
      >
        <Icon name="X" size={14} color={colors.mutedForeground} />
      </PressableScale>
    </Animated.View>
  );
}
