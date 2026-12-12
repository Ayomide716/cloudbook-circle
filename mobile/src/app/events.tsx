import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useConfirm } from "@/components/Confirm";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { IconButton } from "@/components/IconButton";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { adminRemove, useIsAdmin } from "@/lib/admin";
import { friendlyError } from "@/lib/errors";
import { setRsvp, useEvents, type EventCard, type Rsvp } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, space, stagger } from "@/theme/tokens";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Events: what's coming up and the ones you're going to. Going and Interested on each card. */
export default function Events() {
  const me = useUserId();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useEvents(me);
  const confirm = useConfirm();
  const isAdmin = useIsAdmin();
  // Opened from a notification: that event comes first, marked.
  const { event: openId } = useLocalSearchParams<{ event?: string }>();
  const [tab, setTab] = useState<"upcoming" | "mine" | "hosting">("upcoming");
  const list = (q.data ?? [])
    .filter((e) => (tab === "mine" ? !!e.mine : tab === "hosting" ? e.created_by === me : true))
    .sort((a, b) => (a.id === openId ? -1 : b.id === openId ? 1 : 0));

  const remove = async (e: EventCard) => {
    const asAdmin = e.created_by !== me;
    const yes = await confirm({
      title: asAdmin ? "Remove this event?" : "Delete this event?",
      body: asAdmin ? "It's removed for everyone, its host included, with who's going." : "It's removed for everyone, with who's going.",
      confirm: asAdmin ? "Remove" : "Delete",
      danger: true,
    });
    if (!yes) return;
    const before = qc.getQueryData<EventCard[]>(["events", me]);
    qc.setQueryData<EventCard[]>(["events", me], (l) => l?.filter((x) => x.id !== e.id));
    let error: unknown = null;
    if (asAdmin) await adminRemove("events", e.id).catch((x) => (error = x));
    else error = (await supabase.from("events").delete().eq("id", e.id).eq("created_by", me!)).error;
    if (error) {
      qc.setQueryData(["events", me], before);
      return toast.show(friendlyError(error), "error");
    }
    toast.show(asAdmin ? "Event removed" : "Event deleted");
  };

  const rsvp = async (e: EventCard, next: Rsvp) => {
    const to = e.mine === next ? null : next;
    const apply = (from: Rsvp | null, t: Rsvp | null) =>
      qc.setQueryData<EventCard[]>(["events", me], (l) =>
        l?.map((x) =>
          x.id !== e.id
            ? x
            : {
                ...x,
                mine: t,
                going: x.going + (t === "going" ? 1 : 0) - (from === "going" ? 1 : 0),
                interested: x.interested + (t === "interested" ? 1 : 0) - (from === "interested" ? 1 : 0),
              }
        )
      );
    apply(e.mine, to);
    try {
      await setRsvp(me!, e.id, e.mine, to);
    } catch (err) {
      apply(to, e.mine);
      toast.show(friendlyError(err), "error");
    }
  };

  return (
    <Screen
      title="Events"
      back
      padded
      actions={
        <IconButton
          icon="Plus"
          label="Create event"
          onPress={() => router.push({ pathname: "/create/[kind]", params: { kind: "event" } })}
        />
      }
    >
      <View style={{ marginHorizontal: -space.page + 14, marginBottom: 10 }}>
        <Chips
          value={tab}
          onChange={setTab}
          options={[
            { value: "upcoming", label: "Upcoming" },
            { value: "mine", label: "Your events" },
            { value: "hosting", label: "Hosting" },
          ]}
        />
      </View>
      {q.isLoading ? (
        <View style={{ gap: 12 }}>
          {[0, 1].map((i) => (
            <Skeleton key={i} w="100%" h={240} r={16} />
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon="CalendarDays"
          title={tab === "upcoming" ? "Nothing coming up" : tab === "mine" ? "No plans yet" : "You're not hosting anything"}
          body={tab === "upcoming" ? "New events show up here." : "Tap Going or Interested on an event to keep it here."}
        />
      ) : (
        <View style={{ gap: 12 }}>
          {list.map((e, i) => {
            const d = new Date(e.start_date);
            return (
              <Animated.View key={e.id} entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}>
                <Card
                  image={e.cover_image}
                  placeholder={<Icon name="CalendarDays" size={30} color={colors.mutedForeground} />}
                  style={e.id === openId ? { borderColor: colors.primary } : undefined}
                >
                  <View style={styles.head}>
                    <View style={[styles.date, { borderColor: colors.border }]}>
                      <Text style={[styles.month, { color: colors.primary }]}>
                        {d.toLocaleString("en-US", { month: "short" }).toUpperCase()}
                      </Text>
                      <Text style={[styles.day, { color: colors.foreground }]}>{d.getDate()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="sectionTitle" numberOfLines={2}>
                        {e.name}
                      </Text>
                      <Text variant="second" tone="muted">
                        {when(e.start_date)}
                        {e.location ? ` · ${e.location}` : ""}
                      </Text>
                    </View>
                  </View>
                  {!!e.description && (
                    <Text variant="body" numberOfLines={3} style={{ marginTop: 6 }}>
                      {e.description}
                    </Text>
                  )}
                  <Text variant="second" tone="muted" style={{ marginTop: 6 }}>
                    {e.going} going · {e.interested} interested
                  </Text>
                  <View style={styles.actions}>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Going"
                        icon="CheckCircle2"
                        variant={e.mine === "going" ? "ink" : "soft"}
                        full
                        onPress={() => rsvp(e, "going")}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        label="Interested"
                        icon="Star"
                        variant={e.mine === "interested" ? "ink" : "soft"}
                        full
                        onPress={() => rsvp(e, "interested")}
                      />
                    </View>
                  </View>
                  {(e.created_by === me || isAdmin) && (
                    <View style={{ marginTop: 10 }}>
                      <Button
                        label={e.created_by === me ? "Delete event" : "Remove as admin"}
                        icon={e.created_by === me ? "Trash2" : "Shield"}
                        variant="soft"
                        full
                        onPress={() => remove(e)}
                      />
                    </View>
                  )}
                </Card>
              </Animated.View>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", gap: 12, alignItems: "center" },
  date: { width: 52, height: 56, borderWidth: 1, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  month: { fontFamily: fonts.sansBold, fontSize: 11, letterSpacing: 0.6 },
  day: { fontFamily: fonts.serif, fontSize: 22, lineHeight: 26 },
  actions: { flexDirection: "row", gap: 10, marginTop: 12 },
});
