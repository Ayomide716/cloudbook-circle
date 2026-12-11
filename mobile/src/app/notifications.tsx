import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { shortTime } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { unreadKey } from "@/lib/notifications";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, spring, stagger } from "@/theme/tokens";

type Note = {
  id: string;
  type: string;
  content: string;
  read: boolean;
  created_at: string;
  related_id: string | null;
  actor: { id: string; full_name: string | null; avatar_url: string | null } | null;
};

const BADGE: Record<string, IconName> = {
  like: "Heart",
  reaction: "Heart",
  comment: "MessageCircle",
  tag: "Tag",
  mention: "Tag",
  friend_request: "UserPlus",
  friend_accepted: "UserCheck",
  group_added: "UsersRound",
  group_invite: "UsersRound",
  event_reminder: "CalendarDays",
};

const key = (me: string | null) => ["notifications", me];

function section(date: string) {
  const d = new Date(date);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  if (now.getTime() - d.getTime() < 7 * 86_400_000) return "This week";
  return "Earlier";
}

/** Notifications: Today, This week, Earlier. Unread rows carry a soft clay tint; swipe one away to clear it. */
export default function Notifications() {
  const me = useUserId();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key(me),
    enabled: !!me,
    queryFn: async (): Promise<Note[]> => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, type, content, read, created_at, related_id, actor_id")
        .eq("user_id", me!)
        .order("created_at", { ascending: false })
        .limit(80);
      if (error) throw error;
      const ids = [...new Set((data ?? []).map((n) => n.actor_id).filter(Boolean) as string[])];
      const { data: people } = ids.length
        ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
        : { data: [] };
      return (data ?? []).map((n) => ({
        id: n.id,
        type: n.type,
        content: n.content,
        read: !!n.read,
        created_at: n.created_at ?? new Date().toISOString(),
        related_id: n.related_id,
        actor: (people ?? []).find((p) => p.id === n.actor_id) ?? null,
      }));
    },
  });

  // New ones arrive as they happen.
  useEffect(() => {
    if (!me) return;
    const ch = supabase
      .channel(`notes-${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${me}` }, () =>
        qc.invalidateQueries({ queryKey: key(me) })
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, qc]);

  const setList = (fn: (l: Note[]) => Note[]) => {
    qc.setQueryData<Note[]>(key(me), (l) => (l ? fn(l) : l));
    qc.setQueryData<number>(unreadKey(me), () => (qc.getQueryData<Note[]>(key(me)) ?? []).filter((n) => !n.read).length);
  };

  const open = async (n: Note) => {
    if (!n.read) {
      setList((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      supabase
        .from("notifications")
        .update({ read: true })
        .eq("id", n.id)
        .then(() => {});
    }
    if (["like", "reaction", "comment", "tag", "mention"].includes(n.type) && n.related_id)
      router.push({ pathname: "/post/[id]", params: { id: n.related_id } });
    else if (n.type === "friend_request") router.push("/friends");
    else if (n.type === "friend_accepted" && n.actor) router.push({ pathname: "/profile/[id]", params: { id: n.actor.id } });
    else if (n.type === "event_reminder") router.push({ pathname: "/events", params: n.related_id ? { event: n.related_id } : {} });
    else if (n.type === "group_added" && n.related_id) router.push({ pathname: "/group/[id]", params: { id: n.related_id } });
    else if (n.type === "group_invite") router.push("/groups");
    else if (n.type === "group_mention") router.push("/chats");
    else if (n.type === "usage_alert") router.push("/admin");
  };

  const clear = (n: Note) => {
    setList((l) => l.filter((x) => x.id !== n.id));
    supabase
      .from("notifications")
      .delete()
      .eq("id", n.id)
      .then(() => {});
  };

  const readAll = () => {
    setList((l) => l.map((x) => ({ ...x, read: true })));
    supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", me!)
      .eq("read", false)
      .then(() => {});
  };

  const list = q.data ?? [];
  const unread = list.some((n) => !n.read);
  let lastSection = "";

  return (
    <Screen
      title="Notifications"
      back
      padded
      actions={unread ? <IconButton icon="CheckCircle2" label="Mark all as read" onPress={readAll} /> : undefined}
    >
      {q.isLoading ? (
        <View style={{ gap: 18, paddingVertical: 12 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={48} h={48} r={24} />
              <View style={{ gap: 6, flex: 1 }}>
                <Skeleton w="80%" h={12} />
                <Skeleton w={60} h={10} />
              </View>
            </View>
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState icon="Bell" title="You're all caught up" body="Likes, comments and friend requests show up here." />
      ) : (
        list.map((n, i) => {
          const s = section(n.created_at);
          const head = s !== lastSection;
          lastSection = s;
          return (
            <Animated.View
              key={n.id}
              entering={FadeInDown.delay(stagger(i)).duration(320).easing(ease.out)}
              exiting={FadeOut.duration(160)}
              layout={LinearTransition.duration(240)}
            >
              {head && (
                <Text variant="sectionTitle" style={{ marginTop: i ? 18 : 4, marginBottom: 6 }}>
                  {s}
                </Text>
              )}
              <NoteRow note={n} onPress={() => open(n)} onClear={() => clear(n)} />
            </Animated.View>
          );
        })
      )}
    </Screen>
  );
}

function NoteRow({ note, onPress, onClear }: { note: Note; onPress: () => void; onClear: () => void }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    onUpdate: (e) => {
      x.value = Math.min(0, e.translationX);
    },
    onDeactivate: (e) => {
      if (x.value < -110 || e.velocityX < -900) {
        x.value = withTiming(-width, { duration: 200 }, () => scheduleOnRN(onClear));
      } else x.value = withSpring(0, spring.snappy);
    },
  });
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const badge = BADGE[note.type] ?? "Bell";
  return (
    <View>
      <View style={[StyleSheet.absoluteFill, styles.under, { backgroundColor: colors.secondary }]}>
        <Icon name="Trash2" size={20} color={colors.mutedForeground} />
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={row}>
          <PressableScale
            scaleTo={0.985}
            onPress={onPress}
            style={[styles.row, { backgroundColor: note.read ? colors.background : "hsla(15, 52%, 43%, 0.08)" }]}
            accessibilityRole="button"
            accessibilityHint="Swipe left to clear"
          >
            <PressableScale scaleTo={0.94} disabled={!note.actor} onPress={() => openProfile(note.actor?.id)}>
              <Avatar uri={note.actor?.avatar_url} name={note.actor?.full_name} size={48} />
              <View style={[styles.badge, { backgroundColor: colors.foreground, borderColor: colors.background }]}>
                <Icon name={badge} size={11} color={colors.background} solid />
              </View>
            </PressableScale>
            <View style={{ flex: 1 }}>
              <Text variant="body" numberOfLines={3}>
                {note.content}
              </Text>
              <Text variant="second" tone={note.read ? "muted" : "primary"} style={{ fontSize: 12, marginTop: 2 }}>
                {shortTime(note.created_at)}
              </Text>
            </View>
            {!note.read && <View style={[styles.dot, { backgroundColor: colors.primary }]} />}
          </PressableScale>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginHorizontal: -10,
    borderRadius: 16,
  },
  under: { alignItems: "flex-end", justifyContent: "center", paddingRight: 22, borderRadius: 16, marginHorizontal: -10 },
  badge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 9, height: 9, borderRadius: 5 },
});
