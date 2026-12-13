import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { useToast } from "@/components/Toast";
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
import { aboutComment, openProfile, openReel } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { fetchNotes, markNotesSeen, notesKey, type Note } from "@/lib/notifications";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, spring, stagger } from "@/theme/tokens";

const BADGE: Record<string, IconName> = {
  like: "Heart",
  reaction: "Heart",
  comment: "MessageCircle",
  reply: "MessageCircle",
  reel_like: "Heart",
  reel_comment: "MessageCircle",
  story_reaction: "Heart",
  tag: "Tag",
  mention: "Tag",
  friend_request: "UserPlus",
  friend_accepted: "UserCheck",
  group_added: "UsersRound",
  group_invite: "UsersRound",
  event_reminder: "CalendarDays",
  warning: "Shield",
  announcement: "Megaphone",
  admin_ad: "Megaphone",
  admin_report: "Flag",
};

const key = notesKey;

/** Seconds to change your mind after deleting a batch. */
const UNDO_MS = 5000;

function section(date: string) {
  const d = new Date(date);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  if (now.getTime() - d.getTime() < 7 * 86_400_000) return "This week";
  return "Earlier";
}

/**
 * Notifications: Today, This week, Earlier. Unread rows carry a soft clay tint; swipe one away to
 * clear it, or press and hold (or tap Select) to pick several and delete them together.
 */
export default function Notifications() {
  const me = useUserId();
  const qc = useQueryClient();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const q = useQuery({
    queryKey: key(me),
    enabled: !!me,
    queryFn: () => fetchNotes(me!),
  });

  // New ones arrive as they happen.
  useEffect(() => {
    if (!me) return;
    const ch = supabase
      .channel(`notes-${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${me}` }, () => {
        qc.invalidateQueries({ queryKey: key(me) });
        // You're looking at the list, so a new one doesn't add to the bell.
        if (looking.current) markNotesSeen(me);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, qc]);

  // Opening the list clears the bell's number; each alert stays highlighted until you tap it.
  const looking = useRef(false);
  useFocusEffect(
    useCallback(() => {
      looking.current = true;
      markNotesSeen(me);
      return () => {
        looking.current = false;
      };
    }, [me])
  );

  const setList = (fn: (l: Note[]) => Note[]) => {
    qc.setQueryData<Note[]>(key(me), (l) => (l ? fn(l) : l));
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
    // An alert about a comment opens the comments, at that person's comment.
    const at = aboutComment(n.type, n.content) ? (n.actor?.id ?? "1") : null;
    if (["like", "reaction", "comment", "reply", "tag", "mention"].includes(n.type) && n.related_id)
      router.push({ pathname: "/post/[id]", params: at ? { id: n.related_id, comments: at } : { id: n.related_id } });
    else if ((n.type === "reel_like" || n.type === "reel_comment") && n.related_id) openReel(n.related_id, at);
    else if (n.type === "friend_request") router.push("/friends");
    else if (n.type === "friend_accepted" && n.actor) router.push({ pathname: "/profile/[id]", params: { id: n.actor.id } });
    else if (n.type === "event_reminder") router.push({ pathname: "/events", params: n.related_id ? { event: n.related_id } : {} });
    else if (n.type === "group_added" && n.related_id) router.push({ pathname: "/group/[id]", params: { id: n.related_id } });
    else if (n.type === "group_invite") router.push("/groups");
    else if (n.type === "group_mention") router.push("/chats");
    else if (n.type === "usage_alert") router.push("/admin");
    else if (n.type === "admin_ad")
      router.push({ pathname: "/admin", params: n.related_id ? { tab: "ads", ad: n.related_id } : { tab: "ads" } });
    else if (n.type === "admin_report") router.push({ pathname: "/admin", params: { tab: "open" } });
  };

  const clear = (n: Note) => {
    setList((l) => l.filter((x) => x.id !== n.id));
    supabase
      .from("notifications")
      .delete()
      .eq("id", n.id)
      .then(() => {});
  };

  // Select mode: null when off, otherwise the ids ticked.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selecting = picked !== null;
  const toggle = useCallback((id: string) => {
    setPicked((p) => {
      const next = new Set(p ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const startSelect = useCallback((id?: string) => setPicked(new Set(id ? [id] : [])), []);

  // A deleted batch leaves the list at once and is gone for good after a few seconds, unless you
  // tap Undo. Leaving the page finishes the delete straight away.
  const pending = useRef<{ ids: string[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const commit = useCallback(() => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = null;
    supabase
      .from("notifications")
      .delete()
      .in("id", p.ids)
      .then(() => {});
  }, []);
  useEffect(() => commit, [commit]);

  const deletePicked = () => {
    if (!picked || picked.size === 0) return;
    commit();
    const ids = [...picked];
    const before = qc.getQueryData<Note[]>(key(me)) ?? [];
    const removed = before.filter((n) => picked.has(n.id));
    setList((l) => l.filter((n) => !picked.has(n.id)));
    setPicked(null);
    pending.current = { ids, timer: setTimeout(commit, UNDO_MS) };
    toast.show(`${ids.length} notification${ids.length === 1 ? "" : "s"} deleted`, "default", {
      ms: UNDO_MS,
      action: {
        label: "Undo",
        onPress: () => {
          if (!pending.current) return;
          clearTimeout(pending.current.timer);
          pending.current = null;
          // Back in their places, newest first.
          setList((l) => [...l, ...removed].sort((a, b) => b.created_at.localeCompare(a.created_at)));
        },
      },
    });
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

  // The first screenful draws with the page; the rest once the slide-in has finished, so the
  // page opens straight away however many notifications you have.
  const [all, setAll] = useState(false);
  useEffect(() => {
    // The slide-in takes about 220 ms.
    const t = setTimeout(() => setAll(true), 260);
    return () => clearTimeout(t);
  }, []);
  // Rows already on the phone appear in place; only a fresh load fades in.
  const [animateIn] = useState(() => !qc.getQueryData(key(me)));
  const full = q.data ?? [];
  const list = all ? full : full.slice(0, 12);
  const unread = full.some((n) => !n.read);
  const allPicked = selecting && full.length > 0 && picked.size === full.length;
  let lastSection = "";

  const onRowPress = useCallback((n: Note) => (selecting ? toggle(n.id) : open(n)), [selecting, toggle]); // eslint-disable-line react-hooks/exhaustive-deps
  const onRowClear = useCallback((n: Note) => clear(n), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onRowHold = useCallback((n: Note) => (selecting ? toggle(n.id) : startSelect(n.id)), [selecting, toggle, startSelect]);

  return (
    <>
      <Screen
        title={selecting ? (picked.size ? `${picked.size} selected` : "Select") : "Notifications"}
        back
        padded
        actions={
          selecting ? (
            <>
              <PressableScale hitSlop={8} onPress={() => setPicked(allPicked ? new Set() : new Set(full.map((n) => n.id)))}>
                <Text variant="chip" tone="primary">
                  {allPicked ? "Deselect all" : "Select all"}
                </Text>
              </PressableScale>
              <PressableScale hitSlop={8} onPress={() => setPicked(null)}>
                <Text variant="chip">Cancel</Text>
              </PressableScale>
            </>
          ) : full.length > 0 ? (
            <>
              {unread && <IconButton icon="CheckCircle2" label="Mark all as read" onPress={readAll} />}
              <PressableScale hitSlop={8} onPress={() => startSelect()}>
                <Text variant="chip" tone="primary">
                  Select
                </Text>
              </PressableScale>
            </>
          ) : undefined
        }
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
                entering={animateIn && i < 10 ? FadeInDown.delay(stagger(i)).duration(320).easing(ease.out) : undefined}
                exiting={FadeOut.duration(160)}
                layout={LinearTransition.duration(240)}
              >
                {head && (
                  <Text variant="sectionTitle" style={{ marginTop: i ? 18 : 4, marginBottom: 6 }}>
                    {s}
                  </Text>
                )}
                <NoteRow
                  note={n}
                  selecting={selecting}
                  picked={!!picked?.has(n.id)}
                  onPress={onRowPress}
                  onHold={onRowHold}
                  onClear={onRowClear}
                />
              </Animated.View>
            );
          })
        )}
        {selecting && <View style={{ height: 96 }} />}
      </Screen>
      {selecting && (
        <Animated.View
          entering={FadeInDown.duration(200).easing(ease.out)}
          exiting={FadeOut.duration(140)}
          style={[styles.deleteBar, { paddingBottom: insets.bottom + 12 }]}
          pointerEvents="box-none"
        >
          <Button
            label={picked.size ? `Delete ${picked.size}` : "Delete"}
            icon="Trash2"
            variant="destructive"
            size="lg"
            full
            disabled={picked.size === 0}
            onPress={deletePicked}
          />
        </Animated.View>
      )}
    </>
  );
}

type RowProps = {
  note: Note;
  selecting: boolean;
  picked: boolean;
  onPress: (n: Note) => void;
  onHold: (n: Note) => void;
  onClear: (n: Note) => void;
};

/** One notification. Redrawn only when it or its tick changes, so ticking stays quick. */
const NoteRow = memo(function NoteRow({ note, selecting, picked, onPress, onHold, onClear }: RowProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const x = useSharedValue(0);
  const pan = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    onUpdate: (e) => {
      x.value = Math.min(0, e.translationX);
    },
    enabled: !selecting,
    onDeactivate: (e) => {
      if (x.value < -110 || e.velocityX < -900) {
        x.value = withTiming(-width, { duration: 200 }, () => scheduleOnRN(onClear, note));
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
            onPress={() => onPress(note)}
            onLongPress={() => onHold(note)}
            delayLongPress={350}
            style={[
              styles.row,
              { backgroundColor: picked ? colors.secondary : note.read ? colors.background : "hsla(15, 52%, 43%, 0.08)" },
            ]}
            accessibilityRole={selecting ? "checkbox" : "button"}
            accessibilityState={selecting ? { checked: picked } : undefined}
            accessibilityHint={selecting ? undefined : "Swipe left to clear, or press and hold to select"}
          >
            {selecting && (
              <View
                style={[
                  styles.tick,
                  picked ? { backgroundColor: colors.primary, borderColor: colors.primary } : { borderColor: colors.mutedForeground },
                ]}
              >
                {picked && <Icon name="Check" size={13} color={colors.primaryForeground} />}
              </View>
            )}
            <PressableScale
              scaleTo={0.94}
              disabled={!note.actor && !selecting}
              onPress={() => (selecting ? onPress(note) : openProfile(note.actor?.id))}
            >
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
});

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
  tick: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  deleteBar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12 },
});
