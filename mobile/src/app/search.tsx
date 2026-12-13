import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/BackButton";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { PersonRow } from "@/components/PersonRow";
import { CommentsSheet } from "@/components/post/CommentsSheet";
import { PostCard } from "@/components/post/PostCard";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import type { Post } from "@/lib/feed";
import { useSuggestions } from "@/lib/people";
import {
  searchable,
  useBlockList,
  useRecentSearches,
  useSearch,
  type FoundGroup,
  type FoundPage,
  type FoundPerson,
  type FoundReel,
  type Recent,
} from "@/lib/search";
import { useUserId } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Tab = "all" | "people" | "posts" | "reels" | "groups" | "pages" | "tags";
const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "people", label: "People" },
  { value: "posts", label: "Posts" },
  { value: "reels", label: "Reels" },
  { value: "groups", label: "Groups" },
  { value: "pages", label: "Pages" },
  { value: "tags", label: "Hashtags" },
];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * Search everything on Ember: people, posts, reels, groups, pages and hashtags, each on its own
 * tab, with All showing the best of each. Before you type: your recent searches (each with an X),
 * then people you may know. Blocked and banned people never show up.
 */
export default function Search() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const me = useUserId();
  useSystemBars();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [comments, setComments] = useState<Post | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term), 250);
    return () => clearTimeout(t);
  }, [term]);

  const blocked = useBlockList(me);
  const hidden = useMemo(() => blocked.data ?? new Set<string>(), [blocked.data]);
  const found = useSearch(debounced, me);
  const suggestions = useSuggestions(me);
  const recent = useRecentSearches(me);
  const searching = searchable(debounced);

  const people = useMemo(() => (found.people.data ?? []).filter((p) => p.id !== me && !hidden.has(p.id)), [found.people.data, hidden, me]);
  const posts = useMemo(() => (found.posts.data ?? []).filter((p) => !hidden.has(p.user_id)), [found.posts.data, hidden]);
  const reels = useMemo(() => (found.reels.data ?? []).filter((r) => !hidden.has(r.user_id)), [found.reels.data, hidden]);
  const groups = found.groups.data ?? [];
  const pages = found.pages.data ?? [];
  const tags = found.tags.data ?? [];
  const suggested = (suggestions.data ?? []).filter((p) => !hidden.has(p.id)).slice(0, 8);

  // A typed search goes into Recent when you press Search on the keyboard, or when you leave
  // this screen (to a post, a reel, a profile, or back) while its results are showing.
  const shown = useRef("");
  shown.current = searching ? debounced.trim() : "";
  const add = recent.add;
  useFocusEffect(
    useCallback(
      () => () => {
        if (shown.current) add({ kind: "term", q: shown.current });
      },
      [add]
    )
  );

  const openPerson = (p: { id: string; full_name: string | null; avatar_url: string | null; is_verified?: boolean | null }) => {
    recent.add({ kind: "person", id: p.id, name: p.full_name ?? "Ember user", avatar: p.avatar_url, verified: !!p.is_verified });
    router.push({ pathname: "/profile/[id]", params: { id: p.id } });
  };
  const openGroup = (g: { id: string; name: string; image_url: string | null }) => {
    recent.add({ kind: "group", id: g.id, name: g.name, image: g.image_url });
    router.push({ pathname: "/group/[id]", params: { id: g.id } });
  };
  const openPage = (p: { id: string; name: string; avatar_url: string | null }) => {
    recent.add({ kind: "page", id: p.id, name: p.name, image: p.avatar_url });
    router.push({ pathname: "/page/[id]", params: { id: p.id } });
  };
  const openTag = (tag: string) => {
    recent.add({ kind: "tag", tag });
    router.push({ pathname: "/hashtag/[tag]", params: { tag } });
  };
  const openReel = (r: FoundReel) => router.push({ pathname: "/(tabs)/reels", params: { reel: r.id } });
  const openRecent = (r: Recent) => {
    if (r.kind === "term") {
      setTerm(r.q);
      setDebounced(r.q);
      setTab("all");
      recent.add(r);
    } else if (r.kind === "person") openPerson({ id: r.id, full_name: r.name, avatar_url: r.avatar, is_verified: r.verified });
    else if (r.kind === "group") openGroup({ id: r.id, name: r.name, image_url: r.image });
    else if (r.kind === "page") openPage({ id: r.id, name: r.name, avatar_url: r.image });
    else openTag(r.tag);
  };

  // ── Pieces ────────────────────────────────────────────────────────────────────────────────
  const personRow = (p: FoundPerson) => (
    <PersonRow
      key={p.id}
      name={p.full_name ?? "Ember user"}
      avatar={p.avatar_url}
      verified={!!p.is_verified}
      onPress={() => openPerson(p)}
    />
  );
  const groupRow = (g: FoundGroup) => (
    <PersonRow
      key={g.id}
      name={g.name}
      avatar={g.image_url}
      second={`${g.is_private ? "Private" : "Public"} group · ${plural(g.members, "member")}`}
      onPress={() => openGroup(g)}
    />
  );
  const pageRow = (p: FoundPage) => (
    <PersonRow
      key={p.id}
      name={p.name}
      avatar={p.avatar_url}
      second={[p.category ? p.category[0].toUpperCase() + p.category.slice(1) : "Page", plural(p.followers_count ?? 0, "follower")].join(
        " · "
      )}
      onPress={() => openPage(p)}
    />
  );
  const tagRow = (t: { tag: string; uses: number }) => (
    <IconRow key={t.tag} icon="Hash" title={`#${t.tag}`} second={plural(t.uses, "post")} onPress={() => openTag(t.tag)} />
  );
  const tile = (width - space.page * 2 - 8) / 3;
  const reelGrid = (list: FoundReel[]) => (
    <View style={styles.grid}>
      {list.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="button"
          accessibilityLabel={r.caption ?? "Reel"}
          onPress={() => openReel(r)}
          style={[styles.reel, { width: tile, height: tile * 1.6, backgroundColor: colors.secondary }]}
        >
          {r.thumbnail_url ? (
            <Image source={{ uri: r.thumbnail_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, styles.center]}>
              <Icon name="Play" size={22} color={colors.mutedForeground} solid />
            </View>
          )}
        </Pressable>
      ))}
    </View>
  );
  const postList = (list: Post[]) => list.map((p) => <PostCard key={p.id} post={p} userId={me!} onComments={setComments} />);

  // One kind's tab: its list, or loading, no connection, or nothing found.
  type Q = { isLoading: boolean; isError: boolean; refetch: () => unknown };
  const body = (q: Q, count: number, empty: { icon: IconName; title: string }, list: () => ReactNode) => {
    if (count > 0) return <View style={{ marginHorizontal: -space.page }}>{list()}</View>;
    if (q.isLoading) return <Loading />;
    if (q.isError) return <NoConnection onRetry={() => q.refetch()} />;
    return <EmptyState icon={empty.icon} title={empty.title} body="Check the spelling, or try a shorter word." />;
  };

  const results = () => {
    if (tab === "people")
      return body(found.people, people.length, { icon: "Users", title: "No one by that name" }, () => people.map(personRow));
    if (tab === "posts") return body(found.posts, posts.length, { icon: "FileText", title: "No posts found" }, () => postList(posts));
    if (tab === "reels") return body(found.reels, reels.length, { icon: "Film", title: "No reels found" }, () => reelGrid(reels));
    if (tab === "groups")
      return body(found.groups, groups.length, { icon: "UsersRound", title: "No groups found" }, () => groups.map(groupRow));
    if (tab === "pages") return body(found.pages, pages.length, { icon: "Flag", title: "No pages found" }, () => pages.map(pageRow));
    if (tab === "tags") return body(found.tags, tags.length, { icon: "Hash", title: "No hashtags found" }, () => tags.map(tagRow));
    // All: the best few of each kind, then the posts.
    const kinds = [found.people, found.posts, found.reels, found.groups, found.pages, found.tags];
    const total = people.length + posts.length + reels.length + groups.length + pages.length + tags.length;
    if (total === 0) {
      if (kinds.some((k) => k.isLoading)) return <Loading />;
      if (kinds.some((k) => k.isError)) return <NoConnection onRetry={() => kinds.forEach((k) => k.refetch())} />;
      return <EmptyState icon="Search" title={`Nothing for “${debounced.trim()}”`} body="Check the spelling, or try a shorter word." />;
    }
    return (
      <>
        {people.length > 0 && (
          <Section title="People" link={people.length > 3 ? { label: "See all", onPress: () => setTab("people") } : undefined}>
            {people.slice(0, 3).map(personRow)}
          </Section>
        )}
        {tags.length > 0 && (
          <Section title="Hashtags" link={tags.length > 3 ? { label: "See all", onPress: () => setTab("tags") } : undefined}>
            {tags.slice(0, 3).map(tagRow)}
          </Section>
        )}
        {groups.length > 0 && (
          <Section title="Groups" link={groups.length > 2 ? { label: "See all", onPress: () => setTab("groups") } : undefined}>
            {groups.slice(0, 2).map(groupRow)}
          </Section>
        )}
        {pages.length > 0 && (
          <Section title="Pages" link={pages.length > 2 ? { label: "See all", onPress: () => setTab("pages") } : undefined}>
            {pages.slice(0, 2).map(pageRow)}
          </Section>
        )}
        {reels.length > 0 && (
          <Section title="Reels" link={reels.length > 3 ? { label: "See all", onPress: () => setTab("reels") } : undefined}>
            {reelGrid(reels.slice(0, 3))}
          </Section>
        )}
        {posts.length > 0 && <Section title="Posts">{postList(posts.slice(0, 10))}</Section>}
        {kinds.some((k) => k.isError) && (
          <Text variant="second" tone="muted" style={{ textAlign: "center", marginTop: 12 }}>
            Some results couldn't load. Check your connection.
          </Text>
        )}
      </>
    );
  };

  return (
    <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]}>
      <View style={styles.bar}>
        <BackButton />
        <View style={[styles.field, { backgroundColor: colors.secondary }]}>
          <Icon name="Search" size={17} color={colors.mutedForeground} />
          <TextInput
            ref={input}
            autoFocus
            value={term}
            onChangeText={setTerm}
            onSubmitEditing={() => {
              const q = term.trim();
              setDebounced(term);
              if (searchable(q)) recent.add({ kind: "term", q });
            }}
            placeholder="Search Ember"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            returnKeyType="search"
            autoCorrect={false}
            style={[styles.input, { color: colors.foreground }]}
          />
          {term.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={10}
              onPress={() => {
                setTerm("");
                setDebounced("");
                setTab("all");
                input.current?.focus();
              }}
            >
              <Icon name="XCircle" size={18} color={colors.mutedForeground} solid />
            </Pressable>
          )}
        </View>
      </View>
      {searching && (
        <View style={{ paddingTop: 12 }}>
          <Chips options={TABS} value={tab} onChange={setTab} />
        </View>
      )}
      <Animated.ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: space.page, paddingBottom: insets.bottom + 40 }}
      >
        {searching ? (
          <Animated.View key={`${tab}:${debounced}`} entering={FadeIn.duration(180)}>
            {results()}
          </Animated.View>
        ) : (
          <>
            {recent.list.length > 0 && (
              <Section title="Recent" link={{ label: "Clear all", onPress: recent.clear }}>
                {recent.list.map((r) => (
                  <RecentRow key={recent.idOf(r)} item={r} onPress={() => openRecent(r)} onRemove={() => recent.remove(r)} />
                ))}
              </Section>
            )}
            {suggested.length > 0 && (
              <Section title="People you may know">
                {suggested.map((p) => (
                  <PersonRow
                    key={p.id}
                    name={p.full_name ?? "Ember user"}
                    avatar={p.avatar_url}
                    verified={!!p.is_verified}
                    second={p.mutual ? plural(p.mutual, "mutual friend") : undefined}
                    onPress={() => openPerson(p)}
                  />
                ))}
              </Section>
            )}
          </>
        )}
      </Animated.ScrollView>
      <CommentsSheet post={comments} userId={me ?? ""} onClose={() => setComments(null)} />
    </View>
  );
}

function Section({ title, link, children }: { title: string; link?: { label: string; onPress: () => void }; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 18 }}>
      <View style={styles.sectionHead}>
        <Text variant="sectionTitle">{title}</Text>
        {link && (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={link.onPress}>
            <Text variant="second" style={{ color: colors.primary, fontFamily: fonts.sansSemiBold }}>
              {link.label}
            </Text>
          </Pressable>
        )}
      </View>
      <View style={{ marginHorizontal: -space.page }}>{children}</View>
    </View>
  );
}

function IconRow({
  icon,
  title,
  second,
  onPress,
  trailing,
}: {
  icon: IconName;
  title: string;
  second?: string;
  onPress: () => void;
  trailing?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} scaleTo={0.985} style={styles.iconRow}>
      <View style={[styles.iconTile, { backgroundColor: colors.secondary }]}>
        <Icon name={icon} size={20} color={colors.foreground} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="name" numberOfLines={1}>
          {title}
        </Text>
        {second ? (
          <Text variant="second" tone="muted" numberOfLines={1}>
            {second}
          </Text>
        ) : null}
      </View>
      {trailing}
    </PressableScale>
  );
}

function RecentRow({ item, onPress, onRemove }: { item: Recent; onPress: () => void; onRemove: () => void }) {
  const { colors } = useTheme();
  const x = (
    <Pressable accessibilityRole="button" accessibilityLabel="Remove from recent" hitSlop={10} onPress={onRemove} style={{ padding: 4 }}>
      <Icon name="X" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
  if (item.kind === "person")
    return <PersonRow name={item.name} avatar={item.avatar} verified={item.verified} onPress={onPress} trailing={x} />;
  if (item.kind === "group") return <PersonRow name={item.name} avatar={item.image} second="Group" onPress={onPress} trailing={x} />;
  if (item.kind === "page") return <PersonRow name={item.name} avatar={item.image} second="Page" onPress={onPress} trailing={x} />;
  if (item.kind === "tag") return <IconRow icon="Hash" title={`#${item.tag}`} onPress={onPress} trailing={x} />;
  return <IconRow icon="Clock" title={item.q} onPress={onPress} trailing={x} />;
}

function Loading() {
  const { colors } = useTheme();
  return (
    <View style={{ paddingVertical: 40 }}>
      <ActivityIndicator color={colors.mutedForeground} />
    </View>
  );
}

function NoConnection({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon="WifiOff"
      title="No connection"
      body="Search needs the internet. Check your connection and try again."
      action={{ label: "Try again", onPress: onRetry }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.page },
  field: { flex: 1, height: 42, borderRadius: radius.round, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 16, paddingVertical: 0 },
  sectionHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  iconRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 10, minHeight: 64 },
  iconTile: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingHorizontal: space.page },
  reel: { borderRadius: 10, overflow: "hidden" },
  center: { alignItems: "center", justifyContent: "center" },
});
