export { RouteError as ErrorBoundary } from "@/components/RouteError";
import { smallPhoto } from "@shared/photo-sizes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { categoryLabel } from "@shared/group-categories";
import { shortTime } from "@shared/time";
import { openProfile } from "@/lib/nav";
import { adminRemove, useIsAdmin } from "@/lib/admin";
import { useConfirm } from "@/components/Confirm";
import { useCalls } from "@/lib/calls/CallProvider";
import { useGroupCallPeople, useGroupCallsReady } from "@/lib/calls/group";
import { Avatar } from "@/components/Avatar";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { EmptyState } from "@/components/EmptyState";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Skeleton } from "@/components/Skeleton";
import { Switch } from "@/components/Switch";
import { MediaViewer, type Viewing } from "@/components/chat/MediaViewer";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { useFriends } from "@/lib/people";
import { joinGroup, useGroup, useGroupPosts, useGroups } from "@/lib/places";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { HELD_MESSAGE } from "@/lib/admin";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space, spring } from "@/theme/tokens";

type Role = "admin" | "moderator" | "member";
type Member = { user_id: string; role: Role; full_name: string | null; avatar_url: string | null };
type Request = { id: string; user_id: string; full_name: string | null; avatar_url: string | null };
type Section = "posts" | "members";
const RANK: Record<string, number> = { admin: 0, moderator: 1, member: 2 };

/** Who's in the group (with their roles) and, for admins and moderators, who's asking to join. */
function useGroupPeople(id: string, enabled: boolean, staff: boolean) {
  return useQuery({
    queryKey: ["group-people", id, staff],
    enabled,
    queryFn: async () => {
      const [{ data: rows, error }, reqs] = await Promise.all([
        supabase.from("group_members").select("user_id, role").eq("group_id", id),
        staff
          ? supabase.from("group_join_requests").select("id, user_id").eq("group_id", id).order("created_at")
          : Promise.resolve({ data: [] as { id: string; user_id: string }[] }),
      ]);
      if (error) throw error;
      const ids = [...new Set([...(rows ?? []).map((r) => r.user_id), ...(reqs.data ?? []).map((r) => r.user_id)])];
      const { data: profs } = ids.length
        ? await supabase.from("profiles").select("id, full_name, avatar_url").in("id", ids)
        : { data: [] as { id: string; full_name: string | null; avatar_url: string | null }[] };
      const p = new Map((profs ?? []).map((x) => [x.id, x]));
      const members: Member[] = (rows ?? [])
        .map((r) => ({
          user_id: r.user_id,
          role: (r.role as Role) ?? "member",
          full_name: p.get(r.user_id)?.full_name ?? null,
          avatar_url: p.get(r.user_id)?.avatar_url ?? null,
        }))
        .sort((a, b) => (RANK[a.role] ?? 3) - (RANK[b.role] ?? 3) || (a.full_name ?? "").localeCompare(b.full_name ?? ""));
      const requests: Request[] = (reqs.data ?? []).map((r) => ({
        id: r.id,
        user_id: r.user_id,
        full_name: p.get(r.user_id)?.full_name ?? null,
        avatar_url: p.get(r.user_id)?.avatar_url ?? null,
      }));
      return { members, requests };
    },
  });
}

/**
 * A group, as on the web: the cover, its name (tap for About), who's in it, one main button
 * (Invite, Join or Requested) and a ⋯ menu; then Posts and Members. Admins and moderators see
 * who's asking to join, and admins can change roles or remove people.
 */
export default function GroupPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useUserId()!;
  const profile = useMyProfile().data;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  useSystemBars({ icons: "light" });
  const groups = useGroups(me);
  const listed = groups.data?.find((x) => x.id === id);
  // The group by itself too: it carries the posting rules, which the list doesn't.
  const single = useGroup(id, me, true);
  const g = single.data ?? listed ?? undefined;
  const canSee = !!g && (g.member || !g.is_private);
  const people = useGroupPeople(id, !!g && canSee, true);
  const members = people.data?.members ?? [];
  const requests = people.data?.requests ?? [];
  const myRole = members.find((m) => m.user_id === me)?.role ?? null;
  const isAdmin = myRole === "admin";
  const siteAdmin = useIsAdmin();
  const confirm = useConfirm();
  const calls = useCalls();
  const inThisCall = calls.group?.id === id;
  const callsReady = useGroupCallsReady();
  const inCall = useGroupCallPeople(id, callsReady && !!g?.member && !inThisCall);
  const callGroup = (voice: boolean) => {
    if (!g) return;
    setSheet(null);
    if (inCall.length) calls.joinGroupCall({ id: g.id, name: g.name }, voice);
    else
      calls.startGroupCall(
        { id: g.id, name: g.name },
        voice,
        members.map((m) => m.user_id)
      );
  };
  const isStaff = isAdmin || myRole === "moderator";
  // Only members post (the database checks this too), and only admins and moderators when the group says so.
  const canPost = !!g?.member && (g.whoCanPost !== "admins" || isStaff);
  const posts = useGroupPosts(id, canSee);
  const [section, setSection] = useState<Section>("posts");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<null | "about" | "menu" | "edit" | "invite" | "posting">(null);
  const [person, setPerson] = useState<Member | null>(null);
  const [viewing, setViewing] = useState<Viewing>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["groups", me] });
    qc.invalidateQueries({ queryKey: ["group-people", id] });
    qc.invalidateQueries({ queryKey: ["group", id] });
  };

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null } | void>, done?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fn();
      if (res && res.error) throw res.error;
      if (done) toast.show(done);
      refresh();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const post = async () => {
    const body = text.trim();
    if (!body) return;
    setText("");
    const { data: rows, error } = await supabase.from("group_posts").insert({ group_id: id, user_id: me, content: body }).select("id");
    if (error) {
      setText(body);
      return toast.show(friendlyError(error), "error");
    }
    // Nothing came back: held for a banned word (a post waiting for group approval still comes back).
    if (!rows?.length && !(g?.approvePosts && !isStaff)) {
      setText(body);
      return toast.show(HELD_MESSAGE);
    }
    playSound("posted");
    if (g?.approvePosts && !isStaff) toast.show("Sent to the admins. It shows once they approve it.");
    qc.invalidateQueries({ queryKey: ["group-posts", id] });
  };

  const review = (postId: string, approve: boolean) =>
    run(
      async () => {
        const r = await supabase.rpc("review_group_post", { _post: postId, _approve: approve });
        qc.invalidateQueries({ queryKey: ["group-posts", id] });
        return r;
      },
      approve ? "Post approved" : "Post declined"
    );
  const waiting = (posts.data ?? []).filter((p) => p.status === "pending").length;

  const removePost = (postId: string) =>
    run(async () => {
      const r = await supabase.from("group_posts").delete().eq("id", postId);
      qc.invalidateQueries({ queryKey: ["group-posts", id] });
      return r;
    }, "Post deleted");

  // Ember's admins can take down any group, members and posts with it.
  const removeGroup = async () => {
    setSheet(null);
    const yes = await confirm({
      title: `Remove ${g?.name ?? "this group"}?`,
      body: "It's removed for every member, with all its posts. This can't be undone.",
      confirm: "Remove",
      danger: true,
    });
    if (!yes) return;
    try {
      await adminRemove("groups", id);
      qc.invalidateQueries({ queryKey: ["groups"] });
      toast.show("Group removed");
      router.back();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    }
  };

  const admins = members.filter((m) => m.role === "admin").length;
  const leave = () => {
    setSheet(null);
    if (members.length === 1)
      return run(async () => {
        let r: { error: { message: string; code?: string } | null } = await supabase.rpc("delete_group_as_last_member", { _group: id });
        if (r.error?.code === "PGRST202") r = await supabase.from("groups").delete().eq("id", id);
        if (!r.error) router.back();
        return r;
      }, "The group was deleted");
    if (isAdmin && admins === 1) return toast.show("Make someone else an admin first, so the group keeps one.");
    return run(() => supabase.from("group_members").delete().eq("group_id", id).eq("user_id", me), `You left ${g?.name}`);
  };

  const faces = members.slice(0, 5);
  const memberLine = useMemo(() => {
    const names = members.map((m) => m.full_name?.split(" ")[0]).filter(Boolean) as string[];
    if (!names.length) return "";
    if (names.length <= 2) return names.join(" and ");
    return `${names.slice(0, 2).join(", ")} and ${names.length - 2} ${names.length - 2 === 1 ? "other" : "others"}`;
  }, [members]);

  if (!g && (single.isError || (single.isSuccess && !single.data))) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.background, paddingTop: insets.top + 70 }]}>
        <EmptyState
          icon="UsersRound"
          title={single.isError ? "Couldn't open this group" : "This group isn't here"}
          body={single.isError ? "Check your connection and try again." : "It may have been deleted, or it's private."}
          action={single.isError ? { label: "Try again", onPress: () => single.refetch() } : undefined}
        />
        <View style={[styles.back, { top: insets.top + 10 }]}>
          <BackButton glass />
        </View>
      </View>
    );
  }

  if (!g) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        <Skeleton w="100%" h={190} r={0} />
        <View style={{ padding: space.page, gap: 10 }}>
          <Skeleton w={220} h={24} />
          <Skeleton w={160} h={12} />
        </View>
        <View style={[styles.back, { top: insets.top + 10 }]}>
          <BackButton glass />
        </View>
      </View>
    );
  }

  const meta = [
    g.is_private ? "Private" : "Public",
    g.members != null ? `${g.members} ${g.members === 1 ? "member" : "members"}` : null,
    categoryLabel(g.category),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled"
      >
        {g.image_url ? (
          <Image source={{ uri: g.image_url }} style={styles.cover} contentFit="cover" />
        ) : (
          <LinearGradient
            colors={["hsla(15, 52%, 43%, 0.22)", colors.secondary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.cover}
          />
        )}

        <View style={[styles.sheetTop, { backgroundColor: colors.background }]}>
          <PressableScale scaleTo={0.99} onPress={() => setSheet("about")} accessibilityLabel={`About ${g.name}`}>
            <Text style={styles.name}>
              {g.name} <Icon name="ChevronRight" size={20} color={colors.mutedForeground} />
            </Text>
          </PressableScale>
          <View style={styles.metaRow}>
            <Icon name={g.is_private ? "Lock" : "Globe"} size={14} color={colors.mutedForeground} />
            <Text variant="second" tone="muted">
              {meta}
            </Text>
          </View>

          {g.member && (
            <PressableScale
              scaleTo={0.99}
              onPress={() => router.push({ pathname: "/group-chat/[id]", params: { id } })}
              accessibilityRole="button"
              accessibilityLabel="Open the group chat"
              style={[styles.callRow, { backgroundColor: colors.secondary }]}
            >
              <Icon name="MessageCircle" size={17} color={colors.primary} />
              <Text variant="second" style={{ flex: 1 }} numberOfLines={1}>
                Group chat
              </Text>
              <Icon name="ChevronRight" size={16} color={colors.mutedForeground} />
            </PressableScale>
          )}
          {g.member && (inCall.length > 0 || inThisCall) && (
            <PressableScale
              scaleTo={0.99}
              onPress={() => (inThisCall ? router.push("/group-call") : callGroup(!inCall.some((p) => p.video)))}
              accessibilityRole="button"
              accessibilityLabel={inThisCall ? "Back to the call" : "Join the group call"}
              style={[styles.callRow, { backgroundColor: colors.secondary }]}
            >
              <Icon name={inCall.some((p) => p.video) ? "Video" : "Phone"} size={17} color={colors.primary} />
              <Text variant="second" style={{ flex: 1 }} numberOfLines={1}>
                {inThisCall
                  ? "You're in the call"
                  : `${inCall.length === 1 ? (inCall[0].name?.split(" ")[0] ?? "Someone") + " is" : `${inCall.length} people are`} in a call`}
              </Text>
              <Text variant="second" style={{ fontFamily: fonts.sansSemiBold }} color={colors.primary}>
                {inThisCall ? "Open" : "Join"}
              </Text>
            </PressableScale>
          )}

          {faces.length > 0 && (
            <PressableScale scaleTo={0.99} onPress={() => (g.member ? setSection("members") : setSheet("about"))} style={styles.faces}>
              <View style={{ flexDirection: "row" }}>
                {faces.map((m, i) => (
                  <View key={m.user_id} style={[styles.face, { borderColor: colors.background, marginLeft: i ? -8 : 0 }]}>
                    <Avatar uri={m.avatar_url} name={m.full_name} size={26} />
                  </View>
                ))}
              </View>
              <Text variant="second" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                {memberLine}
              </Text>
            </PressableScale>
          )}

          <View style={styles.actions}>
            <View style={{ flex: 1 }}>
              {g.member ? (
                <Button label="Invite" icon="UserPlus" full onPress={() => setSheet("invite")} />
              ) : g.requested ? (
                <Button
                  label="Requested"
                  icon="Clock"
                  variant="soft"
                  full
                  loading={busy}
                  onPress={() =>
                    run(() => supabase.from("group_join_requests").delete().eq("group_id", id).eq("user_id", me), "Request withdrawn")
                  }
                />
              ) : (
                <Button
                  label={g.is_private ? "Ask to join" : "Join group"}
                  icon="UserPlus"
                  full
                  loading={busy}
                  onPress={() =>
                    run(
                      async () => {
                        await joinGroup(me, g);
                      },
                      g.is_private ? "Request sent. An admin will let you in." : `You joined ${g.name}`
                    )
                  }
                />
              )}
            </View>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel="More for this group"
              scaleTo={0.92}
              onPress={() => setSheet("menu")}
              style={[styles.more, { backgroundColor: colors.secondary }]}
            >
              <Icon name="MoreHorizontal" size={20} color={colors.foreground} />
            </PressableScale>
          </View>
        </View>

        <Tabs section={section} onChange={setSection} badge={isStaff ? requests.length : 0} />

        {isStaff && requests.length > 0 && section === "posts" && (
          <PressableScale
            scaleTo={0.99}
            onPress={() => setSection("members")}
            style={[styles.askBanner, { borderColor: "hsla(15, 52%, 43%, 0.25)" }]}
          >
            <View style={{ flexDirection: "row" }}>
              {requests.slice(0, 3).map((r, i) => (
                <View key={r.id} style={[styles.face, { borderColor: colors.background, marginLeft: i ? -8 : 0 }]}>
                  <Avatar uri={r.avatar_url} name={r.full_name} size={28} />
                </View>
              ))}
            </View>
            <Text variant="body" style={{ flex: 1 }} numberOfLines={1}>
              {requests.length} {requests.length === 1 ? "person" : "people"} asked to join
            </Text>
            <Icon name="ChevronRight" size={16} color={colors.mutedForeground} />
          </PressableScale>
        )}

        {!canSee ? (
          <EmptyState
            icon="Lock"
            title="This group is private"
            body="Ask to join and an admin will let you in. Then you'll see its posts and people."
          />
        ) : section === "posts" ? (
          <View>
            {isStaff && waiting > 0 && (
              <View style={[styles.notice, { backgroundColor: colors.secondary }]}>
                <Icon name="Clock" size={18} color={colors.foreground} />
                <Text variant="second" style={{ flex: 1 }}>
                  {waiting === 1 ? "1 post is" : `${waiting} posts are`} waiting for your approval below.
                </Text>
              </View>
            )}
            {g.member && !canPost && (
              <View style={[styles.notice, { backgroundColor: colors.secondary }]}>
                <Icon name="Lock" size={18} color={colors.mutedForeground} />
                <Text variant="second" tone="muted" style={{ flex: 1 }}>
                  Only admins can post in this group.
                </Text>
              </View>
            )}
            {!g.member && (
              <View style={[styles.notice, { backgroundColor: colors.secondary }]}>
                <Icon name="UserPlus" size={18} color={colors.mutedForeground} />
                <Text variant="second" tone="muted" style={{ flex: 1 }}>
                  {g.requested
                    ? "Your request is with the admins. Once you're in, you can post here."
                    : "Join the group to post and take part."}
                </Text>
              </View>
            )}
            {canPost && (
              <View style={[styles.composer, { borderColor: colors.border }]}>
                <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={36} />
                <TextInput
                  value={text}
                  onChangeText={setText}
                  placeholder={g.approvePosts && !isStaff ? "Write something (an admin approves it first)" : "Write something to the group"}
                  placeholderTextColor={colors.mutedForeground}
                  selectionColor={colors.primary}
                  multiline
                  style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
                />
                {!!text.trim() && (
                  <PressableScale
                    accessibilityRole="button"
                    accessibilityLabel="Post"
                    scaleTo={0.88}
                    onPress={post}
                    style={[styles.send, { backgroundColor: colors.foreground }]}
                  >
                    <Icon name="Send" size={17} color={colors.background} />
                  </PressableScale>
                )}
              </View>
            )}
            {posts.isLoading ? (
              <View style={{ padding: space.page, gap: 10 }}>
                <Skeleton w="100%" h={90} r={14} />
              </View>
            ) : (posts.data ?? []).length === 0 ? (
              <EmptyState
                icon="FileText"
                title="No posts yet"
                body={g.member ? "Start the first conversation." : "Join to start the first conversation."}
              />
            ) : (
              posts.data!.map((p) => (
                <View key={p.id} style={[styles.post, { borderColor: colors.border }]}>
                  <View style={styles.author}>
                    <PressableScale scaleTo={0.94} onPress={() => openProfile(p.user_id)}>
                      <Avatar uri={p.profiles?.avatar_url} name={p.profiles?.full_name} size={36} />
                    </PressableScale>
                    <View style={{ flex: 1 }}>
                      <Text variant="name" onPress={() => openProfile(p.user_id)}>
                        {p.profiles?.full_name ?? "Someone"}
                      </Text>
                      <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                        {shortTime(p.created_at)}
                      </Text>
                    </View>
                    {(p.user_id === me || isStaff || siteAdmin) && (
                      <PressableScale accessibilityLabel="Delete post" hitSlop={10} onPress={() => removePost(p.id)}>
                        <Icon name="Trash2" size={18} color={colors.mutedForeground} />
                      </PressableScale>
                    )}
                  </View>
                  {p.status === "pending" && (
                    <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
                      {p.user_id === me && !isStaff ? "Waiting for an admin to approve it. Only you can see it." : "Waiting for approval"}
                    </Text>
                  )}
                  {!!p.content && <Text variant="body">{p.content}</Text>}
                  {!!p.image_url && (
                    <PressableScale
                      scaleTo={0.99}
                      accessibilityLabel="Open photo"
                      onPress={() => setViewing({ uri: p.image_url!, video: false })}
                    >
                      <Image source={{ uri: smallPhoto(p.image_url) }} style={styles.photo} contentFit="cover" />
                    </PressableScale>
                  )}
                  {p.status === "pending" && isStaff && (
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" icon="Check" full loading={busy} onPress={() => review(p.id, true)} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button label="Decline" variant="soft" full loading={busy} onPress={() => review(p.id, false)} />
                      </View>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        ) : (
          <View style={{ paddingTop: 8 }}>
            {isStaff && requests.length > 0 && (
              <>
                <Text variant="sectionTitle" style={styles.pad}>
                  Asking to join · {requests.length}
                </Text>
                {requests.map((r) => (
                  <View key={r.id} style={styles.personRow}>
                    <PressableScale scaleTo={0.94} onPress={() => openProfile(r.user_id)}>
                      <Avatar uri={r.avatar_url} name={r.full_name} size={42} />
                    </PressableScale>
                    <Text variant="name" numberOfLines={1} style={{ flex: 1 }} onPress={() => openProfile(r.user_id)}>
                      {r.full_name ?? "Someone"}
                    </Text>
                    <PressableScale
                      accessibilityRole="button"
                      scaleTo={0.94}
                      onPress={() =>
                        run(() => supabase.rpc("approve_group_request", { _request: r.id }), `${r.full_name ?? "They"} joined the group`)
                      }
                      style={[styles.smallBtn, { backgroundColor: colors.foreground }]}
                    >
                      <Text variant="chip" color={colors.background}>
                        Let in
                      </Text>
                    </PressableScale>
                    <PressableScale
                      accessibilityRole="button"
                      scaleTo={0.94}
                      onPress={() => run(() => supabase.from("group_join_requests").delete().eq("id", r.id), "Request declined")}
                      style={[styles.smallBtn, { backgroundColor: colors.secondary }]}
                    >
                      <Text variant="chip">Decline</Text>
                    </PressableScale>
                  </View>
                ))}
              </>
            )}
            <Text variant="sectionTitle" style={[styles.pad, { marginTop: 10 }]}>
              Members · {members.length}
            </Text>
            {members.map((m) => (
              <PressableScale
                key={m.user_id}
                scaleTo={0.99}
                onPress={() =>
                  isAdmin && m.user_id !== me ? setPerson(m) : router.push({ pathname: "/profile/[id]", params: { id: m.user_id } })
                }
                style={styles.personRow}
              >
                <Avatar uri={m.avatar_url} name={m.full_name} size={42} />
                <View style={{ flex: 1 }}>
                  <Text variant="name" numberOfLines={1}>
                    {m.full_name ?? "Ember user"}
                    {m.user_id === me ? " (you)" : ""}
                  </Text>
                  <Text variant="second" tone="muted">
                    {m.role === "admin" ? "Admin" : m.role === "moderator" ? "Moderator" : "Member"}
                  </Text>
                </View>
                {isAdmin && m.user_id !== me && <Icon name="MoreHorizontal" size={18} color={colors.mutedForeground} />}
              </PressableScale>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={[styles.back, { top: insets.top + 10 }]}>
        <BackButton glass />
      </View>

      {/* About */}
      <Sheet open={sheet === "about"} onClose={() => setSheet(null)} height={0.55}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.page, gap: 10, paddingBottom: 24 }}>
          <Text variant="sectionTitle">About this group</Text>
          <Text variant="body">{g.description || "No description yet."}</Text>
          <View style={styles.metaRow}>
            <Icon name={g.is_private ? "Lock" : "Globe"} size={15} color={colors.mutedForeground} />
            <Text variant="second" tone="muted">
              {g.is_private
                ? "Private: only members see who's in it and what they post."
                : "Public: anyone can see who's in it and what they post."}
            </Text>
          </View>
          {!!categoryLabel(g.category) && (
            <View style={styles.metaRow}>
              <Icon name="Tag" size={15} color={colors.mutedForeground} />
              <Text variant="second" tone="muted">
                {categoryLabel(g.category)}
              </Text>
            </View>
          )}
        </ScrollView>
      </Sheet>

      {/* ⋯ menu */}
      <Sheet open={sheet === "menu"} onClose={() => setSheet(null)} height="fit">
        <View style={{ paddingHorizontal: 8 }}>
          <MenuRow icon="Info" label="About this group" onPress={() => setSheet("about")} />
          {g.member && (
            <MenuRow
              icon="MessageCircle"
              label="Group chat"
              onPress={() => {
                setSheet(null);
                router.push({ pathname: "/group-chat/[id]", params: { id } });
              }}
            />
          )}
          {g.member && callsReady && <MenuRow icon="Phone" label="Group voice call" onPress={() => callGroup(true)} />}
          {g.member && callsReady && <MenuRow icon="Video" label="Group video call" onPress={() => callGroup(false)} />}
          {g.member && <MenuRow icon="Users" label="Members" onPress={() => (setSheet(null), setSection("members"))} />}
          {isAdmin && <MenuRow icon="Pencil" label="Edit group" onPress={() => setSheet("edit")} />}
          {isAdmin && <MenuRow icon="SlidersHorizontal" label="Posting rules" onPress={() => setSheet("posting")} />}
          {g.member && (
            <MenuRow icon="LogOut" label={members.length === 1 ? "Leave and delete group" : "Leave group"} danger onPress={leave} />
          )}
          {siteAdmin && <MenuRow icon="Shield" label="Remove group as admin" danger onPress={removeGroup} />}
        </View>
      </Sheet>

      <MediaViewer item={viewing} onClose={() => setViewing(null)} />
      <PostingSheet
        open={sheet === "posting"}
        group={g}
        onClose={() => setSheet(null)}
        onSaved={() => {
          setSheet(null);
          refresh();
          qc.invalidateQueries({ queryKey: ["group-posts", id] });
        }}
      />

      <EditGroupSheet
        open={sheet === "edit"}
        group={{ id: g.id, name: g.name, description: g.description, is_private: !!g.is_private }}
        onClose={() => setSheet(null)}
        onSaved={() => {
          setSheet(null);
          refresh();
          toast.show("Group updated", "success");
        }}
      />

      <InviteSheet
        open={sheet === "invite"}
        me={me}
        groupId={id}
        memberIds={new Set(members.map((m) => m.user_id))}
        onClose={() => setSheet(null)}
        onAdded={refresh}
      />

      {/* An admin's choices for one member. */}
      <Sheet open={!!person} onClose={() => setPerson(null)} height="fit">
        {person && (
          <View style={{ paddingHorizontal: 8 }}>
            <View style={[styles.personRow, { paddingTop: 0 }]}>
              <Avatar uri={person.avatar_url} name={person.full_name} size={42} />
              <Text variant="name" style={{ flex: 1 }} numberOfLines={1}>
                {person.full_name ?? "Ember user"}
              </Text>
            </View>
            <MenuRow
              icon="UserRound"
              label="See profile"
              onPress={() => (setPerson(null), router.push({ pathname: "/profile/[id]", params: { id: person.user_id } }))}
            />
            {person.role !== "admin" && (
              <MenuRow
                icon="Crown"
                label="Make admin"
                onPress={() => {
                  const p = person;
                  setPerson(null);
                  run(
                    () => supabase.rpc("set_group_member_role", { _group: id, _user: p.user_id, _role: "admin" }),
                    `${p.full_name ?? "They"} can now manage the group`
                  );
                }}
              />
            )}
            {person.role === "member" && (
              <MenuRow
                icon="ShieldCheck"
                label="Make moderator"
                onPress={() => {
                  const p = person;
                  setPerson(null);
                  run(
                    () => supabase.rpc("set_group_member_role", { _group: id, _user: p.user_id, _role: "moderator" }),
                    `${p.full_name ?? "They"} can now help moderate`
                  );
                }}
              />
            )}
            {person.role !== "member" && (
              <MenuRow
                icon="UserMinus"
                label={person.role === "admin" ? "Remove as admin" : "Remove as moderator"}
                onPress={() => {
                  const p = person;
                  setPerson(null);
                  run(() => supabase.rpc("set_group_member_role", { _group: id, _user: p.user_id, _role: "member" }), "Role changed");
                }}
              />
            )}
            <MenuRow
              icon="Ban"
              label="Remove from group"
              danger
              onPress={() => {
                const p = person;
                setPerson(null);
                run(() => supabase.rpc("remove_group_member", { _group: id, _user: p.user_id }), `${p.full_name ?? "They"} was removed`);
              }}
            />
          </View>
        )}
      </Sheet>
    </View>
  );
}

function Tabs({ section, onChange, badge }: { section: Section; onChange: (s: Section) => void; badge: number }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const half = w / 2;
  const line = useAnimatedStyle(
    () => ({ transform: [{ translateX: withSpring(section === "posts" ? 0 : half, spring.snappy) }] }),
    [section, half]
  );
  return (
    <View style={[styles.tabs, { borderColor: colors.border }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {(["posts", "members"] as Section[]).map((s) => {
        const on = s === section;
        return (
          <PressableScale
            key={s}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            scaleTo={0.97}
            onPress={() => {
              if (on) return;
              onChange(s);
            }}
            style={styles.tab}
          >
            <Text
              style={{ fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 15 }}
              color={on ? colors.foreground : colors.mutedForeground}
            >
              {s === "posts" ? "Posts" : "Members"}
            </Text>
            {s === "members" && badge > 0 && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={{ fontSize: 11, fontFamily: fonts.sansSemiBold }} color={colors.primaryForeground}>
                  {badge}
                </Text>
              </View>
            )}
          </PressableScale>
        );
      })}
      {w > 0 && <Animated.View style={[styles.underline, { width: half - 48, backgroundColor: colors.foreground }, line]} />}
    </View>
  );
}

function MenuRow({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  const { colors } = useTheme();
  const tint = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale
      accessibilityRole="button"
      scaleTo={0.98}
      onPress={() => {
        onPress();
      }}
      style={styles.menuRow}
    >
      <Icon name={icon} size={20} color={tint} />
      <Text variant="body" color={tint}>
        {label}
      </Text>
    </PressableScale>
  );
}

function EditGroupSheet({
  open,
  group,
  onClose,
  onSaved,
}: {
  open: boolean;
  group: { id: string; name: string; description: string | null; is_private: boolean };
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? "");
  const [privacy, setPrivacy] = useState<"public" | "private">(group.is_private ? "private" : "public");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setDescription(group.description ?? "");
    setPrivacy(group.is_private ? "private" : "public");
  }, [open, group.name, group.description, group.is_private]);
  const save = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    const { error } = await supabase
      .from("groups")
      .update({ name: name.trim(), description: description.trim() || null, is_private: privacy === "private" })
      .eq("id", group.id);
    setSaving(false);
    if (error) return toast.show(friendlyError(error), "error");
    onSaved();
  };
  return (
    <Sheet open={open} onClose={onClose} height={0.7} expandTo={0.92}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.page, gap: 14, paddingBottom: 30 }}>
        <Text variant="sectionTitle">Edit group</Text>
        <Field label="Name" value={name} onChangeText={setName} maxLength={120} />
        <Field
          label="What's it about?"
          value={description}
          onChangeText={setDescription}
          multiline
          style={{ minHeight: 90, textAlignVertical: "top", paddingTop: 12 }}
        />
        <Text variant="second">Who can join</Text>
        <Chips
          scroll={false}
          options={[
            { value: "public" as const, label: "Anyone" },
            { value: "private" as const, label: "People you approve" },
          ]}
          value={privacy}
          onChange={setPrivacy}
        />
        <Button label={saving ? "Saving…" : "Save"} full loading={saving} disabled={!name.trim()} onPress={save} />
      </ScrollView>
    </Sheet>
  );
}

function InviteSheet({
  open,
  me,
  groupId,
  memberIds,
  onClose,
  onAdded,
}: {
  open: boolean;
  me: string;
  groupId: string;
  memberIds: Set<string>;
  onClose: () => void;
  onAdded: () => void;
}) {
  const { colors } = useTheme();
  const toast = useToast();
  const friends = useFriends(me, open);
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<Set<string>>(new Set());
  const shown = (friends.data ?? []).filter((f) => !q.trim() || f.full_name?.toLowerCase().includes(q.trim().toLowerCase()));
  const add = async (fid: string, name: string | null) => {
    const { error } = await supabase.rpc("add_group_member", { _group: groupId, _user: fid });
    if (error) return toast.show(friendlyError(error), "error");
    setAdded((s) => new Set(s).add(fid));
    toast.show(`${name ?? "They"} ${name ? "was" : "were"} invited`);
    onAdded();
  };
  return (
    <Sheet open={open} onClose={onClose} height={0.7} expandTo={0.92}>
      <View style={{ paddingHorizontal: space.page, gap: 10, flex: 1 }}>
        <Text variant="sectionTitle">Invite friends</Text>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search friends"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.search, { backgroundColor: colors.secondary, color: colors.foreground }]}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          {shown.length === 0 ? (
            <Text variant="second" tone="muted" style={{ paddingVertical: 14 }}>
              {friends.isLoading ? "Loading your friends…" : "No friends to invite yet."}
            </Text>
          ) : (
            shown.map((f) => {
              const inIt = memberIds.has(f.id) || added.has(f.id);
              return (
                <View key={f.id} style={[styles.personRow, { paddingHorizontal: 0 }]}>
                  <Avatar uri={f.avatar_url} name={f.full_name} size={40} />
                  <Text variant="name" numberOfLines={1} style={{ flex: 1 }}>
                    {f.full_name ?? "Ember user"}
                  </Text>
                  {inIt ? (
                    <Text variant="second" tone="muted">
                      {memberIds.has(f.id) ? "In the group" : "Invited"}
                    </Text>
                  ) : (
                    <PressableScale
                      scaleTo={0.94}
                      onPress={() => add(f.id, f.full_name)}
                      style={[styles.smallBtn, { backgroundColor: colors.secondary }]}
                    >
                      <Text variant="chip">Invite</Text>
                    </PressableScale>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

/** For admins: who can post, and whether new posts wait for approval. */
function PostingSheet({
  open,
  group,
  onClose,
  onSaved,
}: {
  open: boolean;
  group: { id: string; whoCanPost?: "members" | "admins"; approvePosts?: boolean };
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [who, setWho] = useState<"members" | "admins">(group.whoCanPost ?? "members");
  const [approve, setApprove] = useState(!!group.approvePosts);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setWho(group.whoCanPost ?? "members");
    setApprove(!!group.approvePosts);
  }, [open, group.whoCanPost, group.approvePosts]);
  const save = async () => {
    setSaving(true);
    const { error } = await supabase.rpc("set_group_posting", { _group: group.id, _who: who, _approve: approve });
    setSaving(false);
    if (error) return toast.show(friendlyError(error), "error");
    toast.show("Posting rules saved");
    onSaved();
  };
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: space.page, gap: 14, paddingBottom: 8 }}>
        <Text variant="sectionTitle">Posting rules</Text>
        <View style={{ gap: 8 }}>
          <Text variant="second" tone="muted">
            Who can post
          </Text>
          <Chips
            scroll={false}
            value={who}
            onChange={(v: "members" | "admins") => setWho(v)}
            options={[
              { value: "members", label: "All members" },
              { value: "admins", label: "Admins only" },
            ]}
          />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text variant="body">Approve posts first</Text>
            <Text variant="second" tone="muted">
              New posts from members wait until an admin or moderator approves them.
            </Text>
          </View>
          <Switch label="Approve posts first" value={approve} onChange={setApprove} />
        </View>
        <Button label="Save" full loading={saving} onPress={save} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: space.page,
    marginTop: 10,
    padding: 12,
    borderRadius: radius.card,
  },
  flex: { flex: 1 },
  back: { position: "absolute", left: 12 },
  cover: { width: "100%", height: 190 },
  sheetTop: {
    marginTop: -20,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: space.page,
    paddingTop: 16,
    paddingBottom: 14,
  },
  name: { fontFamily: fonts.serif, fontSize: 28, lineHeight: 33 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  faces: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  callRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    paddingHorizontal: 14,
    height: 46,
    borderRadius: radius.card,
  },
  face: { borderWidth: 2, borderRadius: 999 },
  actions: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 16 },
  more: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  underline: { position: "absolute", bottom: 0, left: 24, height: 2, borderRadius: 1 },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  askBanner: {
    marginHorizontal: space.page,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: "hsla(15, 52%, 43%, 0.07)",
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: space.page,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderRadius: radius.round,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontFamily: fonts.sans,
    fontSize: 15,
  },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  post: { paddingVertical: 14, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.page },
  author: { flexDirection: "row", alignItems: "center", gap: 10 },
  photo: { height: 220, borderRadius: radius.card, marginTop: 4 },
  pad: { paddingHorizontal: space.page, paddingVertical: 6 },
  personRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 8 },
  smallBtn: { height: 32, paddingHorizontal: 14, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 12, paddingVertical: 14 },
  search: { height: 44, borderRadius: 12, paddingHorizontal: 12, fontFamily: fonts.sans, fontSize: 15 },
});
