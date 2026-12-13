/**
 * Sharing a post, reel, Watch video or story, Ember first: send it to people and chat groups
 * here (as a card in the chat), put it on your story, copy its link, or hand it to another app.
 * A friends-only post goes only to people who can see it. "Share to your story" respects each
 * person's setting (profiles.allow_reshare), and the database checks it too.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as FS from "expo-file-system/legacy";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { ActivityIndicator, FlatList, Linking, Share, StyleSheet, TextInput, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useFriends, type Conversation } from "@/lib/chats";
import { friendlyError } from "@/lib/errors";
import { forwardMessages } from "@/lib/message-actions";
import { preparePhoto, rememberLocal, uploadMedia, uploadPhoto } from "@/lib/media";
import { shareLocalFile, shareToWhatsApp } from "@/lib/share-file";
import { canShareTo } from "../../../modules/ember-media";
import { sharedLink, type SharedKind } from "@/lib/shared-links";
import { playSound } from "@/lib/sounds";
import { useUpdatePost } from "@/lib/feed";
import { addStory, storiesKey, type Story } from "@/lib/stories";
import { supabase } from "@/lib/supabase";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts } from "@/theme/tokens";

/** Whether this person lets others put their posts and stories on their own story. */
export function useReshareAllowed(ownerId: string | null | undefined, me: string | null) {
  const { data } = useQuery({
    queryKey: ["allow-reshare", ownerId],
    enabled: !!ownerId && ownerId !== me,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("allow_reshare").eq("id", ownerId!).maybeSingle();
      // Before the update's SQL is run the column isn't there yet: allowed, as the default.
      if (error) return true;
      return data?.allow_reshare !== false;
    },
  });
  return ownerId === me || data !== false;
}

export type Shareable =
  | {
      kind: "post";
      id: string;
      ownerId: string;
      author: string;
      content: string | null;
      photo: string | null;
      /** The post's video, sent as the file itself to other apps. */
      video?: string | null;
      audience: string;
    }
  | { kind: "reel"; id: string; ownerId: string; video?: string | null }
  | { kind: "watch"; id: string; ownerId: string; title: string }
  | { kind: "story"; story: Story; ownerName: string }
  /** Chat messages sent on, marked "Forwarded". */
  | { kind: "forward"; messages: { content: string; image_url: string | null }[] };

type Target = { key: string; kind: "person" | "group"; id: string; name: string; avatar: string | null };

/** How many times a reel was shared. Before Update 22's SQL is run there's no count: 0. */
export const reelSharesKey = (id: string) => ["reel-shares", id];
export function useReelShares(id: string) {
  return useQuery({
    queryKey: reelSharesKey(id),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("reel_shares" as "post_shares")
        .select("id", { count: "exact", head: true })
        .eq("reel_id" as "post_id", id);
      return error ? 0 : (count ?? 0);
    },
  });
}

export function EmberShareSheet({ item, me, open, onClose }: { item: Shareable; me: string; open: boolean; onClose: () => void }) {
  const updatePost = useUpdatePost();
  // A post's or reel's share count: one for each time it's sent to chats, put on a story or sent to other apps.
  const countShare = (via: "chat" | "story" | "apps") => {
    if (item.kind === "reel") {
      qc.setQueryData<number>(reelSharesKey(item.id), (n) => (n ?? 0) + 1);
      supabase
        .from("reel_shares" as "post_shares")
        .insert({ reel_id: item.id, user_id: me, via } as never)
        .then(() => {});
      return;
    }
    if (item.kind !== "post") return;
    updatePost(item.id, (p) => ({ ...p, shares: (p.shares ?? 0) + 1 }));
    supabase
      .from("post_shares")
      .insert({ post_id: item.id, user_id: me, via })
      .then(() => {});
  };
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const ownerId = item.kind === "story" ? item.story.userId : item.kind === "forward" ? me : item.ownerId;
  const allowed = useReshareAllowed(ownerId, me);
  const link = item.kind === "story" || item.kind === "forward" ? null : sharedLink({ kind: item.kind as SharedKind, id: item.id });
  // Someone's story isn't sent into chats: it would outlast its 24 hours and reach people they didn't pick.
  const chats = item.kind !== "story";
  const friendsOnly = item.kind === "post" && item.audience === "friends";
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Map<string, Target>>(new Map());
  const [sending, setSending] = useState(false);
  const [outBusy, setOutBusy] = useState(false);

  useEffect(() => {
    if (open) return;
    setPicked(new Map());
    setNote("");
    setQuery("");
  }, [open]);

  // Who you can send to: recent chats first, then other friends, then your chat groups.
  // Recent chats as the chat list last loaded them (no second live connection for this).
  const recent = open && chats ? qc.getQueryData<Conversation[]>(["chats", me]) : undefined;
  const friends = useFriends(open && chats ? me : null).data;
  const groups = useQuery({
    queryKey: ["my-chat-groups", me],
    enabled: open && chats,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Target[]> => {
      const { data } = await supabase.from("group_members").select("group_id, groups(id, name, image_url, is_chat)").eq("user_id", me);
      type G = { id: string; name: string; image_url: string | null; is_chat: boolean } | null;
      return (data ?? []).flatMap((m) => {
        const g = (m as unknown as { groups: G }).groups;
        return g?.is_chat ? [{ key: `g:${g.id}`, kind: "group" as const, id: g.id, name: g.name, avatar: g.image_url }] : [];
      });
    },
  });
  // A friends-only post: only its author and their friends can see it.
  const audience = useQuery({
    queryKey: ["friends-of", ownerId],
    enabled: open && friendsOnly,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("friendships")
        .select("user_id, friend_id")
        .or(`user_id.eq.${ownerId},friend_id.eq.${ownerId}`)
        .eq("status", "accepted");
      return new Set([ownerId, ...(data ?? []).map((f) => (f.user_id === ownerId ? f.friend_id : f.user_id))]);
    },
  });

  const targets = useMemo(() => {
    const seen = new Set<string>();
    const out: Target[] = [];
    const add = (t: Target) => {
      if (seen.has(t.key) || t.id === me) return;
      seen.add(t.key);
      out.push(t);
    };
    for (const c of recent ?? [])
      add({ key: `p:${c.person.id}`, kind: "person", id: c.person.id, name: c.person.full_name || "Someone", avatar: c.person.avatar_url });
    for (const g of groups.data ?? []) add(g);
    for (const f of friends ?? [])
      add({ key: `p:${f.id}`, kind: "person", id: f.id, name: f.full_name || "Someone", avatar: f.avatar_url });
    const q = query.trim().toLowerCase();
    return q ? out.filter((t) => t.name.toLowerCase().includes(q)) : out;
  }, [recent, groups.data, friends, query, me]);

  const blocked = (t: Target) => friendsOnly && (t.kind === "group" || !(audience.data?.has(t.id) ?? false));
  const toggle = (t: Target) =>
    setPicked((p) => {
      const n = new Map(p);
      if (n.has(t.key)) n.delete(t.key);
      else n.set(t.key, t);
      return n;
    });

  const send = async () => {
    if (!picked.size || sending) return;
    if (item.kind === "forward") {
      setSending(true);
      const failed = await forwardMessages(me, item.messages, [...picked.values()]);
      setSending(false);
      if (failed) return toast.show("Some messages didn't send. Try again.", "error");
      playSound("send");
      toast.show(picked.size === 1 ? `Forwarded to ${[...picked.values()][0].name.split(" ")[0]}` : `Forwarded to ${picked.size} chats`);
      qc.invalidateQueries({ queryKey: ["chats", me] });
      return onClose();
    }
    if (!link) return;
    setSending(true);
    const content = note.trim() ? `${note.trim()}\n${link}` : link;
    try {
      const people = [...picked.values()].filter((t) => t.kind === "person");
      const rooms = [...picked.values()].filter((t) => t.kind === "group");
      const results = await Promise.all([
        people.length ? supabase.from("messages").insert(people.map((t) => ({ sender_id: me, receiver_id: t.id, content }))) : null,
        rooms.length ? supabase.from("group_messages").insert(rooms.map((t) => ({ group_id: t.id, user_id: me, content }))) : null,
      ]);
      const err = results.find((r) => r?.error)?.error;
      if (err) throw err;
      playSound("send");
      countShare("chat");
      // "View" opens the chat it went to (with several, the first you picked).
      const first = [...picked.values()][0];
      toast.show(picked.size === 1 ? `Sent to ${first.name.split(" ")[0]}` : `Sent to ${picked.size} chats`, "default", {
        action: {
          label: "View",
          onPress: () =>
            router.push(
              first.kind === "group"
                ? { pathname: "/group/[id]", params: { id: first.id } }
                : { pathname: "/chat/[id]", params: { id: first.id } }
            ),
        },
      });
      qc.invalidateQueries({ queryKey: ["chats", me] });
      onClose();
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setSending(false);
    }
  };

  // Share to your story.
  const storyBlock =
    item.kind === "reel" || item.kind === "watch" || item.kind === "forward"
      ? "hide"
      : !allowed
        ? "They've turned off sharing to stories"
        : ownerId !== me && item.kind === "post" && item.audience === "friends"
          ? "Only public posts can go on your story"
          : ownerId !== me && item.kind === "story" && item.story.audience === "close_friends"
            ? "Close friends stories can't be shared"
            : null;
  const done = () => {
    countShare("story");
    setBusy(false);
    setDrawing(false);
    playSound("posted");
    qc.invalidateQueries({ queryKey: storiesKey(me) });
    toast.show("Added to your story");
    onClose();
  };
  const failed = (e: unknown) => {
    setBusy(false);
    setDrawing(false);
    toast.show(friendlyError(e), "error");
  };
  const toStory = async () => {
    if (busy || storyBlock) return;
    setBusy(true);
    if (item.kind === "post") return setDrawing(true);
    if (item.kind !== "story") return;
    try {
      const s = item.story;
      await addStory(me, s.url, s.type, { overlay: { from: { story_id: s.id, user_id: s.userId, name: item.ownerName } } });
      done();
    } catch (e) {
      failed(e);
    }
  };
  const postShot = async (uri: string) => {
    if (item.kind !== "post") return;
    try {
      const p = await preparePhoto(uri, 1080, 1920, 1920);
      const url = await uploadPhoto("post-images", p);
      rememberLocal(url, p.uri);
      await addStory(me, url, "image", { overlay: { post_id: item.id } });
      done();
    } catch (e) {
      failed(e);
    }
  };

  const actions: { icon: IconName; label: string; onPress: () => void; busy?: boolean; off?: string }[] = [];
  if (storyBlock !== "hide")
    actions.push({ icon: "PlusCircle", label: "Your story", onPress: toStory, busy, off: storyBlock ?? undefined });
  if (link) {
    const title = item.kind === "post" ? `${item.author} on Ember` : item.kind === "watch" ? item.title : "A reel on Ember";
    const words = `${title}: ${link}`;
    actions.push({
      icon: "MessageCircle",
      label: "WhatsApp",
      onPress: () => {
        // WhatsApp's own "Send to" list, with the link (its preview shows the post).
        Linking.openURL(`whatsapp://send?text=${encodeURIComponent(words)}`)
          .then(() => {
            countShare("apps");
            onClose();
          })
          .catch(() => toast.show("WhatsApp isn't on this phone"));
      },
    });
    actions.push({
      icon: "Link",
      label: "Copy link",
      onPress: () => Clipboard.setStringAsync(link).then(() => toast.show("Link copied")),
    });
    // The photo or video itself goes with the link (to WhatsApp Status, Instagram, X…).
    const media = item.kind === "post" ? (item.video ?? item.photo) : item.kind === "reel" ? (item.video ?? null) : null;
    const download = async () => {
      const src = media!;
      const clean = src.split("#")[0].split("?")[0];
      const ext = (clean.match(/\.(\w{2,4})$/)?.[1] ?? (item.kind === "reel" || (item.kind === "post" && item.video) ? "mp4" : "jpg")).toLowerCase();
      const mime = ext === "mp4" || ext === "mov" || ext === "webm" ? `video/${ext === "mov" ? "quicktime" : ext}` : `image/${ext === "jpg" ? "jpeg" : ext}`;
      const got = await FS.downloadAsync(src.split("#")[0], `${FS.cacheDirectory}ember-share-${Date.now()}.${ext}`);
      if (got.status >= 400) throw new Error("download");
      return { uri: got.uri, mime };
    };
    if (media && canShareTo) {
      actions.push({
        icon: "CircleDashed",
        label: "WhatsApp Status",
        busy: outBusy,
        onPress: async () => {
          if (outBusy) return;
          setOutBusy(true);
          try {
            const f = await download();
            if (await shareToWhatsApp(f.uri, f.mime, words)) {
              countShare("apps");
              onClose();
            } else toast.show("WhatsApp isn't on this phone");
          } catch {
            toast.show("Couldn't get the file. Check your connection.", "error");
          } finally {
            setOutBusy(false);
          }
        },
      });
    }
    actions.push({
      icon: "Share",
      label: "More apps",
      busy: outBusy,
      onPress: async () => {
        if (outBusy) return;
        if (!media) {
          onClose();
          Share.share({ message: words })
            .then((r) => {
              if (r.action === Share.sharedAction) countShare("apps");
            })
            .catch(() => {});
          return;
        }
        setOutBusy(true);
        try {
          const clean = media.split("#")[0].split("?")[0];
          const ext = (clean.match(/\.(\w{2,4})$/)?.[1] ?? (item.kind === "reel" || item.kind === "post" && item.video ? "mp4" : "jpg")).toLowerCase();
          const mime = ext === "mp4" || ext === "mov" || ext === "webm" ? `video/${ext === "mov" ? "quicktime" : ext}` : `image/${ext === "jpg" ? "jpeg" : ext}`;
          const local = `${FS.cacheDirectory}ember-share-${Date.now()}.${ext}`;
          const got = await FS.downloadAsync(media.split("#")[0], local);
          if (got.status >= 400) throw new Error("download");
          await shareLocalFile(got.uri, mime, words);
          countShare("apps");
          onClose();
        } catch {
          // Couldn't fetch the file: the link still goes.
          onClose();
          Share.share({ message: words }).catch(() => {});
        } finally {
          setOutBusy(false);
        }
      },
    });
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={() => !busy && onClose()}
        height={chats ? 0.72 : "fit"}
        expandTo={chats ? 0.94 : undefined}
        keyboard="inset"
      >
        <View style={{ flex: chats ? 1 : undefined, paddingBottom: chats ? 0 : 12 }}>
          {item.kind === "forward" && (
            <Text variant="name" style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
              Forward {item.messages.length > 1 ? `${item.messages.length} messages` : "message"} to…
            </Text>
          )}
          <View style={[styles.actions, !actions.length && { display: "none" }]}>
            {actions.map((a) => (
              <PressableScale
                key={a.label}
                scaleTo={0.92}
                accessibilityRole="button"
                accessibilityLabel={a.off ? `${a.label}. ${a.off}` : a.label}
                onPress={a.off ? () => toast.show(a.off!) : a.onPress}
                style={[styles.action, a.off ? { opacity: 0.45 } : null]}
              >
                <View style={[styles.actionIcon, { backgroundColor: colors.secondary }]}>
                  {a.busy ? <ActivityIndicator color={colors.foreground} /> : <Icon name={a.icon} size={22} color={colors.foreground} />}
                </View>
                <Text variant="second" numberOfLines={1}>
                  {a.label}
                </Text>
              </PressableScale>
            ))}
          </View>
          {item.kind === "story" && storyBlock && (
            <Text variant="second" tone="muted" style={{ paddingHorizontal: 20, paddingTop: 4 }}>
              {storyBlock}.
            </Text>
          )}

          {chats && (
            <>
              <View style={[styles.search, { backgroundColor: colors.secondary }]}>
                <Icon name="Search" size={17} color={colors.mutedForeground} />
                <TextInput
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search people and groups"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.searchInput, { color: colors.foreground }]}
                />
              </View>
              {friendsOnly && (
                <Text variant="second" tone="muted" style={{ paddingHorizontal: 20, paddingBottom: 6 }}>
                  This post is for friends only, so it can go only to people who can see it.
                </Text>
              )}
              <FlatList
                style={{ flex: 1 }}
                data={targets}
                keyExtractor={(t) => t.key}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text variant="second" tone="muted" style={{ textAlign: "center", paddingTop: 24 }}>
                    {query ? "Nobody by that name." : "Your chats and friends show here."}
                  </Text>
                }
                renderItem={({ item: t }) => {
                  const off = blocked(t);
                  const on = picked.has(t.key);
                  return (
                    <PressableScale
                      scaleTo={0.98}
                      disabled={off}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on, disabled: off }}
                      onPress={() => toggle(t)}
                      style={[styles.target, off && { opacity: 0.4 }]}
                    >
                      <Avatar uri={t.avatar} name={t.name} size={42} />
                      <View style={{ flex: 1 }}>
                        <Text variant="body" numberOfLines={1}>
                          {t.name}
                        </Text>
                        {(t.kind === "group" || off) && (
                          <Text variant="second" tone="muted" numberOfLines={1}>
                            {off ? "Can't see this post" : "Group chat"}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.check,
                          { borderColor: on ? colors.primary : colors.input, backgroundColor: on ? colors.primary : "transparent" },
                        ]}
                      >
                        {on && <Icon name="Check" size={15} color={colors.primaryForeground} />}
                      </View>
                    </PressableScale>
                  );
                }}
              />
              {picked.size > 0 && (
                <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.background }]}>
                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    editable={item.kind !== "forward"}
                    placeholder={item.kind === "forward" ? `${picked.size} selected` : "Add a message"}
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.note, { color: colors.foreground, backgroundColor: colors.secondary }]}
                  />
                  <PressableScale
                    scaleTo={0.92}
                    accessibilityRole="button"
                    accessibilityLabel={`Send to ${picked.size}`}
                    onPress={send}
                    style={[styles.send, { backgroundColor: colors.primary }]}
                  >
                    {sending ? (
                      <ActivityIndicator color={colors.primaryForeground} />
                    ) : (
                      <Text style={styles.sendText} color={colors.primaryForeground}>
                        Send{picked.size > 1 ? ` (${picked.size})` : ""}
                      </Text>
                    )}
                  </PressableScale>
                </View>
              )}
            </>
          )}
        </View>
      </Sheet>
      {drawing && item.kind === "post" && <PostStoryCard post={item} onShot={postShot} onError={failed} />}
    </>
  );
}

/**
 * The post as a card on Ember's clay colour, drawn off screen at 9:16 and turned into a picture:
 * the author, the words and the first photo, as the web draws it.
 */
function PostStoryCard({
  post,
  onShot,
  onError,
}: {
  post: Extract<Shareable, { kind: "post" }>;
  onShot: (uri: string) => void;
  onError: (e: unknown) => void;
}) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [ready, setReady] = useState(!post.photo);
  const taken = useRef(false);

  useEffect(() => {
    // A photo that never loads still gets the card, without it.
    const t = setTimeout(() => setReady(true), 6000);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ready || taken.current) return;
    taken.current = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(async () => {
        try {
          const uri = await captureRef(ref, { format: "jpg", quality: 0.92, width: 1080, height: 1920, result: "tmpfile" });
          onShot(uri);
        } catch (e) {
          onError(e);
        }
      })
    );
  }, [ready, onShot, onError]);

  const text = post.content?.replace(/@\[([^\]]+)\]\([^)]+\)/g, "@$1").trim() ?? "";
  return (
    <View pointerEvents="none" style={styles.offscreen}>
      <View ref={ref} collapsable={false} style={styles.canvas}>
        <LinearGradient
          colors={["#D9774F", "#B5593A", "#7E3A24"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.4, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.card, !post.photo && { paddingBottom: 18 }]}>
          <Text style={styles.cardName} color="#171512" numberOfLines={1}>
            {post.author}
          </Text>
          {!!text && (
            <Text style={styles.cardText} color="#2B2723" numberOfLines={post.photo ? 4 : 10}>
              {text}
            </Text>
          )}
          {!!post.photo && (
            <Image
              source={{ uri: post.photo }}
              style={styles.cardPhoto}
              contentFit="cover"
              onLoad={() => setReady(true)}
              onError={() => setReady(true)}
            />
          )}
        </View>
        <Text style={styles.brand} color="rgba(255,255,255,0.85)">
          ember.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: 18, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 },
  action: { alignItems: "center", gap: 6, width: 72 },
  actionIcon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: 21,
  },
  searchInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15, paddingVertical: 0 },
  target: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 7 },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  note: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 16, fontFamily: fonts.sans, fontSize: 15 },
  send: { height: 44, minWidth: 84, paddingHorizontal: 18, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  sendText: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
  offscreen: { position: "absolute", left: -4000, top: 0 },
  canvas: { width: 360, height: 640, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  card: { width: 300, backgroundColor: "#fff", borderRadius: 18, overflow: "hidden", paddingTop: 18 },
  cardName: { fontFamily: fonts.sansBold, fontSize: 17, paddingHorizontal: 18 },
  cardText: { fontFamily: fonts.sansMedium, fontSize: 15, lineHeight: 21, paddingHorizontal: 18, marginTop: 8 },
  cardPhoto: { width: 300, height: 300, marginTop: 14 },
  brand: { position: "absolute", bottom: 28, fontFamily: fonts.serif, fontSize: 22 },
});
