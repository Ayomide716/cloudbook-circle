import { smallPhoto } from "@shared/photo-sizes";
import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { GROUP_CATEGORIES } from "@shared/group-categories";
import { shortTime } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { LoadError } from "@/components/LoadError";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { joinGroup, useGroups, useGroupsHub, type GroupCard } from "@/lib/places";
import { useUserId } from "@/lib/session";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, stagger } from "@/theme/tokens";

const FIRST = 5;
const members = (n: number | null) => (n == null ? null : `${n.toLocaleString()} ${n === 1 ? "member" : "members"}`);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/**
 * Groups, as on the web, in one scroll: search; your groups (the ones with new posts first, a
 * clay dot and "3 new posts"); Discover, a row of tiles by what they're about; then the latest
 * posts from all your groups. Start a group from the plus at the top.
 */
export default function Groups() {
  const me = useUserId();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useGroups(me);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const mine = all.filter((g) => g.member);
  const hub = useGroupsHub(mine.map((g) => g.id));
  const posts = hub.data?.posts ?? [];
  const newCount = (g: GroupCard) => (hub.data?.newPosts ? (hub.data.newPosts.get(g.id) ?? 0) : 0);
  const lastPost = (g: GroupCard) => posts.find((p) => p.group_id === g.id)?.created_at;
  const ordered = [...mine].sort((a, b) => newCount(b) - newCount(a));
  const shown = showAll ? ordered : ordered.slice(0, FIRST);
  const withNews = ordered.filter((g) => newCount(g) > 0).length;
  const discover = all.filter((g) => !g.member && (category === "all" || g.category === category));
  const term = search.trim().toLowerCase();
  const found = term ? all.filter((g) => g.name.toLowerCase().includes(term)) : [];
  const nameOf = new Map(all.map((g) => [g.id, g.name]));

  const join = async (g: GroupCard) => {
    setBusy(g.id);
    haptic.light();
    try {
      await joinGroup(me!, g);
      await qc.invalidateQueries({ queryKey: ["groups", me] });
      if (g.is_private) toast.show("Request sent. You'll be told when an admin lets you in.");
      else router.push({ pathname: "/group/[id]", params: { id: g.id } });
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };
  const open = (id: string) => router.push({ pathname: "/group/[id]", params: { id } });
  const start = () => router.push({ pathname: "/create/[kind]", params: { kind: "group" } });

  const joinControl = (g: GroupCard, wide = false) =>
    g.member ? (
      <View style={[styles.state, wide && styles.stateWide]}>
        <Icon name="Check" size={14} color={colors.mutedForeground} />
        <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
          Joined
        </Text>
      </View>
    ) : g.requested ? (
      <View style={[styles.state, wide && styles.stateWide]}>
        <Icon name="Clock" size={14} color={colors.mutedForeground} />
        <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
          Requested
        </Text>
      </View>
    ) : (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={g.is_private ? `Ask to join ${g.name}` : `Join ${g.name}`}
        disabled={busy === g.id}
        scaleTo={0.95}
        onPress={() => join(g)}
        style={[styles.join, { backgroundColor: colors.secondary }, wide && { alignSelf: "stretch" }]}
      >
        <Text variant="chip">{busy === g.id ? "…" : g.is_private ? "Ask to join" : "Join"}</Text>
      </PressableScale>
    );

  const photo = (g: GroupCard, size: number, r: number) =>
    g.image_url ? (
      <Image source={{ uri: g.image_url }} style={{ width: size, height: size, borderRadius: r }} contentFit="cover" />
    ) : (
      <View style={[{ width: size, height: size, borderRadius: r, backgroundColor: colors.secondary }, styles.center]}>
        <Text style={{ fontFamily: fonts.serif, fontSize: size * 0.32 }}>{initials(g.name)}</Text>
      </View>
    );

  return (
    <Screen title="Groups" back actions={<IconButton icon="Plus" label="Start a group" onPress={start} />}>
      <View style={[styles.search, { backgroundColor: colors.secondary }]}>
        <Icon name="Search" size={18} color={colors.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search groups"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          style={[styles.searchInput, { color: colors.foreground }]}
        />
      </View>

      {q.isLoading ? (
        <View style={{ gap: 14, paddingHorizontal: space.page, paddingTop: 16 }}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Skeleton w={52} h={52} r={14} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton w="60%" h={12} />
                <Skeleton w="35%" h={10} />
              </View>
            </View>
          ))}
        </View>
      ) : q.isError ? (
        <LoadError onRetry={() => q.refetch()} />
      ) : term ? (
        <View style={{ paddingTop: 10 }}>
          <Text variant="second" tone="muted" style={styles.pad}>
            {found.length} {found.length === 1 ? "group" : "groups"} for "{search.trim()}"
          </Text>
          {found.length === 0 ? (
            <EmptyState
              icon="Search"
              title="No groups found"
              body="Try another word, or start the group yourself."
              action={{ label: "Start a group", onPress: start }}
            />
          ) : (
            found.map((g) => (
              <PressableScale key={g.id} scaleTo={0.99} onPress={() => open(g.id)} style={styles.row}>
                {photo(g, 52, 14)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="name" numberOfLines={1}>
                    {g.name}
                  </Text>
                  <Text variant="second" tone="muted" numberOfLines={1}>
                    {[g.is_private ? "Private" : "Public", members(g.members)].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                {joinControl(g)}
              </PressableScale>
            ))
          )}
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          {/* Your groups */}
          <View style={styles.head}>
            <Text variant="sectionTitle">Your groups</Text>
            {mine.length > 0 && (
              <Text variant="second" tone="muted">
                {withNews > 0 ? `${withNews} with new posts` : `${mine.length} ${mine.length === 1 ? "group" : "groups"}`}
              </Text>
            )}
          </View>
          {mine.length === 0 ? (
            <View style={[styles.pad, { gap: 12, paddingBottom: 8 }]}>
              <Text variant="body" tone="muted">
                You're not in any groups yet. Join one below, or start your own for your church, estate or old school.
              </Text>
              <Button label="Start a group" variant="soft" onPress={start} />
            </View>
          ) : (
            <View>
              {shown.map((g, i) => {
                const n = newCount(g);
                const last = lastPost(g);
                return (
                  <Animated.View key={g.id} entering={FadeInDown.delay(stagger(i)).duration(340).easing(ease.out)}>
                    <PressableScale scaleTo={0.99} onPress={() => open(g.id)} style={styles.row}>
                      {photo(g, 52, 14)}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <Text
                            style={{ fontFamily: n > 0 ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 15, flexShrink: 1 }}
                            numberOfLines={1}
                          >
                            {g.name}
                          </Text>
                          {g.is_private && <Icon name="Lock" size={13} color={colors.mutedForeground} />}
                        </View>
                        {n > 0 ? (
                          <Text variant="second" tone="primary" style={{ fontFamily: fonts.sansMedium }}>
                            {n > 9 ? "9+" : n} new {n === 1 ? "post" : "posts"}
                          </Text>
                        ) : (
                          <Text variant="second" tone="muted" numberOfLines={1}>
                            {last ? `Last post ${shortTime(last)}` : (members(g.members) ?? "No posts yet")}
                          </Text>
                        )}
                      </View>
                      {n > 0 ? (
                        <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                      ) : (
                        <Icon name="ChevronRight" size={16} color={colors.mutedForeground} />
                      )}
                    </PressableScale>
                  </Animated.View>
                );
              })}
              {ordered.length > FIRST && (
                <PressableScale onPress={() => setShowAll((s) => !s)} style={[styles.pad, { paddingVertical: 8 }]}>
                  <Text variant="chip" tone="muted">
                    {showAll ? "Show fewer" : `See all ${ordered.length}`}
                  </Text>
                </PressableScale>
              )}
            </View>
          )}

          {/* Discover */}
          <View style={[styles.head, { marginTop: 14 }]}>
            <Text variant="sectionTitle">Discover</Text>
            <PressableScale onPress={start} hitSlop={8}>
              <Text variant="chip" tone="primary">
                Start a group
              </Text>
            </PressableScale>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats}>
            {[{ value: "all", label: "All" }, ...GROUP_CATEGORIES].map((c) => {
              const on = category === c.value;
              return (
                <PressableScale
                  key={c.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  scaleTo={0.95}
                  onPress={() => {
                    haptic.tick();
                    setCategory(c.value);
                  }}
                  style={[styles.cat, { backgroundColor: on ? colors.foreground : colors.secondary }]}
                >
                  <Text variant="chip" color={on ? colors.background : colors.foreground}>
                    {c.label}
                  </Text>
                </PressableScale>
              );
            })}
          </ScrollView>
          {discover.length === 0 ? (
            <Text variant="body" tone="muted" style={styles.pad}>
              {category === "all" ? "You're in every group so far." : "No groups like that yet."}
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tiles}
              decelerationRate="fast"
              snapToInterval={172}
            >
              {discover.slice(0, 12).map((g) => (
                <View key={g.id} style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <PressableScale scaleTo={0.98} onPress={() => open(g.id)}>
                    {g.image_url ? (
                      <Image source={{ uri: g.image_url }} style={styles.tileImg} contentFit="cover" />
                    ) : (
                      <View style={[styles.tileImg, styles.center, { backgroundColor: colors.secondary }]}>
                        <Text style={{ fontFamily: fonts.serif, fontSize: 24 }}>{initials(g.name)}</Text>
                      </View>
                    )}
                  </PressableScale>
                  <View style={{ padding: 10, gap: 4 }}>
                    <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14, lineHeight: 18, minHeight: 36 }} numberOfLines={2}>
                      {g.name}
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Icon name={g.is_private ? "Lock" : "Globe"} size={12} color={colors.mutedForeground} />
                      <Text variant="second" tone="muted" style={{ fontSize: 12 }} numberOfLines={1}>
                        {members(g.members) ?? (g.is_private ? "Private" : "Public")}
                      </Text>
                    </View>
                    <View style={{ marginTop: 4 }}>{joinControl(g, true)}</View>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}

          {/* From your groups */}
          {mine.length > 0 && (
            <>
              <View style={[styles.head, { marginTop: 14 }]}>
                <Text variant="sectionTitle">From your groups</Text>
              </View>
              {hub.isLoading ? (
                <View style={{ paddingHorizontal: space.page, gap: 10 }}>
                  <Skeleton w="100%" h={90} r={14} />
                  <Skeleton w="100%" h={90} r={14} />
                </View>
              ) : posts.length === 0 ? (
                <EmptyState
                  icon="MessageCircle"
                  title="It's quiet in your groups"
                  body="Be the first to post: open a group and share something."
                />
              ) : (
                posts.map((p) => (
                  <PressableScale
                    key={p.id}
                    scaleTo={0.99}
                    onPress={() => open(p.group_id)}
                    style={[styles.post, { borderColor: colors.border }]}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <PressableScale scaleTo={0.94} onPress={() => openProfile(p.user_id)}>
                        <Avatar uri={p.profiles?.avatar_url} name={p.profiles?.full_name} size={36} />
                      </PressableScale>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text variant="name" numberOfLines={1} onPress={() => openProfile(p.user_id)}>
                          {p.profiles?.full_name ?? "Someone"}
                        </Text>
                        <Text variant="second" tone="muted" numberOfLines={1}>
                          {nameOf.get(p.group_id) ?? "Group"} · {shortTime(p.created_at)}
                        </Text>
                      </View>
                    </View>
                    {!!p.content && (
                      <Text variant="body" numberOfLines={4}>
                        {p.content}
                      </Text>
                    )}
                    {!!p.image_url && <Image source={{ uri: smallPhoto(p.image_url) }} style={styles.postImg} contentFit="cover" />}
                  </PressableScale>
                ))
              )}
            </>
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: space.page },
  center: { alignItems: "center", justifyContent: "center" },
  search: {
    marginHorizontal: space.page,
    marginBottom: 8,
    height: 44,
    borderRadius: radius.round,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.page,
    paddingTop: 10,
    paddingBottom: 6,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  state: { flexDirection: "row", alignItems: "center", gap: 4 },
  stateWide: { height: 32, justifyContent: "center" },
  join: { height: 32, paddingHorizontal: 16, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  cats: { gap: 8, paddingHorizontal: space.page, paddingBottom: 10 },
  cat: { height: 32, paddingHorizontal: 14, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  tiles: { gap: 12, paddingHorizontal: space.page, paddingBottom: 4 },
  tile: { width: 160, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  tileImg: { width: "100%", height: 92 },
  post: { marginHorizontal: space.page, marginBottom: 10, padding: 12, gap: 10, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  postImg: { width: "100%", aspectRatio: 4 / 3, borderRadius: 12 },
});
