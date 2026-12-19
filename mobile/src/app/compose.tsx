import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeInDown, LinearTransition, ZoomIn, ZoomOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BACKGROUND_MAX_LENGTH, POST_BACKGROUNDS } from "@shared/post-backgrounds";
import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/IconButton";
import { Sheet } from "@/components/Sheet";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { clearDraft, loadDraft, saveDraft, takePendingPhotos, type PickedPhoto } from "@/lib/compose-store";
import { friendlyError } from "@/lib/errors";
import { HELD_MESSAGE } from "@/lib/admin";
import { preparePhoto, uploadPhoto } from "@/lib/media";
import { cancelUpload, coverOf, postUpload, setUploadCover, startUpload, useUpload } from "@/lib/uploads";
import { cachedPost, fetchPost, useUpdatePost } from "@/lib/feed";
import { useFriends, type Friend } from "@/lib/people";
import { gradientOf } from "@/lib/gradients";
import { pickPhotos } from "@/lib/pick";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { isNetworkError, isOnline, queuePost } from "@/lib/outbox";
import { useSystemBars } from "@/lib/system-bars";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, spring } from "@/theme/tokens";

type Photo = PickedPhoto & { key: string; url?: string; local?: string; preview?: string | null; progress: number; failed?: boolean };
const EXPIRY = [
  { key: "never", label: "Stays up", ms: 0 },
  { key: "24h", label: "24 hours", ms: 864e5 },
  { key: "7d", label: "7 days", ms: 6048e5 },
  { key: "30d", label: "30 days", ms: 2592e6 },
] as const;

type Video = { uri: string; mime: string; job: string };
// Videos are shrunk to 720p before upload, so a big recording usually ends up well under the
// 100 MB the server takes; this only turns away files too big to shrink in reasonable time.
const VIDEO_MAX_MB = 1000;
const VIDEO_MAX_SECONDS = 180;

/**
 * The post composer: words, a colour, photos (up to 10) or one video, a poll, friends you're
 * with, a place and how long it stays up. Media uploads while you write.
 */
export default function Compose() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // Three photos a row, sized in points: a % width with aspectRatio in a wrapping row came out
  // with no height on Android, so the photos didn't show (the "no preview" report).
  const { width: screenW } = useWindowDimensions();
  const thumbSize = Math.floor((screenW - space.page * 2 - 12) / 3);
  const toast = useToast();
  const qc = useQueryClient();
  const userId = useUserId()!;
  const me = useMyProfile().data;
  useSystemBars();
  const [text, setText] = useState("");
  const [bg, setBg] = useState<string | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [place, setPlace] = useState("");
  const [showPlace, setShowPlace] = useState(false);
  const [expiry, setExpiry] = useState(0);
  const [friendsOnly, setFriendsOnly] = useState(false);
  const [posting, setPosting] = useState(false);
  const [video, setVideo] = useState<Video | null>(null);
  const [poll, setPoll] = useState<{ question: string; options: string[] } | null>(null);
  const [tagged, setTagged] = useState<Friend[]>([]);
  const [tagging, setTagging] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const videoPlayer = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = true;
    p.muted = true;
  });
  useEffect(() => {
    if (video) videoPlayer.play();
  }, [video?.uri, videoPlayer]); // eslint-disable-line react-hooks/exhaustive-deps

  const addVideo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoMaxDuration: VIDEO_MAX_SECONDS, quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.fileSize && a.fileSize > VIDEO_MAX_MB * 1024 * 1024) return toast.show(`Videos can be up to ${VIDEO_MAX_MB} MB`, "error");
    if (a.duration && a.duration / 1000 > VIDEO_MAX_SECONDS + 1) return toast.show("Videos can be up to 3 minutes", "error");
    // A video stands alone in a post, as on the web.
    setPhotos([]);
    setBg(null);
    // It starts shrinking and uploading now, and carries on in the background after Post.
    if (video) cancelUpload(video.job);
    const mime = a.mimeType ?? "video/mp4";
    setVideo({ uri: a.uri, mime, job: startUpload({ uri: a.uri, mime, folder: "post-videos" }) });
  };

  const addPhotos = (picked: PickedPhoto[]) => {
    const room = 10 - photos.length;
    if (picked.length > room) toast.show("You can add up to 10 photos.");
    const fresh: Photo[] = picked.slice(0, room).map((p, i) => ({ ...p, key: `${Date.now()}-${i}`, progress: 0 }));
    setPhotos((cur) => [...cur, ...fresh]);
    setBg(null);
    setVideo(null);
    // Each photo is shrunk and uploaded straight away; it stays dimmed until it's up.
    fresh.forEach(async (p) => {
      try {
        const prepared = await preparePhoto(p.uri, p.width, p.height);
        // Show the shrunk copy as soon as it's made: it always decodes, unlike some originals.
        setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, local: prepared.uri } : x)));
        const url = await uploadPhoto("post-images", prepared, (progress) =>
          setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, progress } : x)))
        );
        setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, url, preview: prepared.preview, progress: 1 } : x)));
      } catch (e) {
        setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, failed: true } : x)));
        toast.show(friendlyError(e), "error");
      }
    });
  };

  const { add, text: sharedWords, edit } = useLocalSearchParams<{ add?: string; text?: string; edit?: string }>();
  // Editing a post you already shared: its words, photos, place, friends and audience. A video or
  // a poll stays as it is.
  const editing = typeof edit === "string" && edit ? edit : null;
  const [kept, setKept] = useState<{ video: boolean; poll: boolean; before: string } | null>(null);
  const updatePost = useUpdatePost();
  useEffect(() => {
    if (!editing) return;
    (async () => {
      const p = cachedPost(qc, editing) ?? (await fetchPost(editing, userId).catch(() => null));
      if (!p) {
        toast.show("Couldn't open this post to edit. Check your connection.", "error");
        sent.current = true;
        return router.back();
      }
      setText(p.content ?? "");
      setBg(p.background ?? null);
      setPlace(p.location ?? "");
      setShowPlace(!!p.location);
      setFriendsOnly(p.audience === "friends");
      setPhotos(
        p.video_url
          ? []
          : p.image_urls.map((url, i) => ({
              uri: url,
              width: 1,
              height: 1,
              key: `was-${i}`,
              url,
              local: url,
              preview: p.image_previews[i] || null,
              progress: 1,
            }))
      );
      const people = (p.tags ?? []).map((t) => ({ id: t.id, full_name: t.name, avatar_url: null }));
      setTagged(people);
      setKept({
        video: !!p.video_url,
        poll: !!p.poll,
        before: JSON.stringify([
          p.content ?? "",
          p.background ?? null,
          p.location ?? "",
          p.audience === "friends",
          p.image_urls,
          people.map((x) => x.id),
        ]),
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (editing) return;
    const pending = takePendingPhotos();
    const shared = typeof sharedWords === "string" && sharedWords;
    if (shared) setText(sharedWords);
    if (pending.length) addPhotos(pending);
    else if (add === "video") addVideo();
    else setTimeout(() => input.current?.focus(), 350);
    // A post you kept for later comes back when you open the composer plainly.
    if (!shared && !pending.length && add !== "video")
      loadDraft(userId).then((d) => {
        if (!d) return;
        setText(d.text);
        setBg(d.bg);
        setPlace(d.place);
        setShowPlace(!!d.place);
        setExpiry(d.expiry);
        setFriendsOnly(d.friendsOnly);
        setPoll(d.poll);
        setTagged(d.tagged);
        setPhotos(d.photos.map((p, i) => ({ ...p, key: `draft-${i}`, local: p.uri, progress: 1 })));
        toast.show("Your draft is back", undefined, {
          action: {
            label: "Start over",
            onPress: () => {
              clearDraft(userId);
              setText("");
              setBg(null);
              setPlace("");
              setShowPlace(false);
              setExpiry(0);
              setFriendsOnly(false);
              setPoll(null);
              setTagged([]);
              setPhotos([]);
            },
          },
        });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const job = useUpload(video?.job ?? null);
  // A video nobody posted is dropped when the composer closes.
  const videoJob = useRef<string | null>(null);
  videoJob.current = video?.job ?? null;
  const sent = useRef(false);
  useEffect(() => () => void (videoJob.current && !sent.current && cancelUpload(videoJob.current)), []);
  // Leaving with something written: keep it as a draft, throw it away, or stay.
  // The stack's own "about to leave" event (typed loosely: expo-router doesn't export the stack's types).
  const navigation = useNavigation() as unknown as {
    addListener: (type: "beforeRemove", cb: (e: { preventDefault: () => void; data: { action: unknown } }) => void) => () => void;
    dispatch: (action: unknown) => void;
  };
  const [leaving, setLeaving] = useState<null | (() => void)>(null);
  const now = JSON.stringify([text, bg, place, friendsOnly, photos.map((p) => p.url ?? p.key), tagged.map((t) => t.id)]);
  const started = editing
    ? !!kept && now !== kept.before
    : text.trim().length > 0 || photos.length > 0 || !!video || !!poll || place.trim().length > 0 || tagged.length > 0;
  const startedRef = useRef(started);
  startedRef.current = started;
  useEffect(
    () =>
      navigation.addListener("beforeRemove", (e) => {
        if (sent.current || !startedRef.current) return;
        e.preventDefault();
        setLeaving(() => () => navigation.dispatch(e.data.action));
      }),
    [navigation]
  );
  const keepDraft = () => {
    saveDraft(userId, {
      text,
      bg,
      place,
      expiry,
      friendsOnly,
      poll,
      tagged,
      photos: photos
        .filter((p) => p.url)
        .map((p) => ({ uri: p.local ?? p.uri, width: p.width, height: p.height, url: p.url!, preview: p.preview ?? null })),
    });
  };

  const uploading = photos.some((p) => !p.url && !p.failed);
  const ready = photos.filter((p) => p.url);
  const pollOptions = poll ? poll.options.map((o) => o.trim()).filter(Boolean) : [];
  const pollReady = !!poll && poll.question.trim().length > 0 && pollOptions.length >= 2;
  const canPost = editing
    ? !posting && !uploading && !!kept && (text.trim().length > 0 || ready.length > 0 || kept.video || kept.poll)
    : !posting && !uploading && (!poll || pollReady) && (text.trim().length > 0 || ready.length > 0 || !!video || pollReady);
  const plain = photos.length === 0 && !video && !poll;
  const onColour = bg && plain && text.length <= BACKGROUND_MAX_LENGTH ? gradientOf(bg) : null;

  const saveEdit = async () => {
    if (!editing || !canPost || !kept) return;
    setPosting(true);
    const urls = ready.map((p) => p.url!);
    const change = {
      content: text.trim(),
      ...(kept.video ? {} : { image_url: urls[0] ?? null, image_urls: urls, image_previews: ready.map((p) => p.preview ?? "") }),
      location: place.trim() || null,
      background: onColour ? bg : null,
      audience: friendsOnly ? "friends" : "public",
    };
    try {
      const { error } = await supabase.from("posts").update(change).eq("id", editing).eq("user_id", userId);
      if (error) throw error;
      // Friends: only the ones added are tagged (and told); the ones taken off are removed.
      const was = new Set((JSON.parse(kept.before)[5] as string[]) ?? []);
      const nowIds = new Set(tagged.map((t) => t.id));
      const gone = [...was].filter((id) => !nowIds.has(id));
      const added = [...nowIds].filter((id) => !was.has(id));
      if (gone.length) await supabase.from("post_tags").delete().eq("post_id", editing).in("user_id", gone);
      if (added.length) await supabase.from("post_tags").insert(added.map((id) => ({ post_id: editing, user_id: id })));
      updatePost(editing, (p) => ({
        ...p,
        content: change.content,
        ...(kept.video ? {} : { image_url: urls[0] ?? null, image_urls: urls, image_previews: change.image_previews ?? [] }),
        location: change.location,
        background: change.background,
        audience: friendsOnly ? "friends" : "public",
        tags: tagged.map((t) => ({ id: t.id, name: t.full_name ?? "a friend" })),
        edited: true,
      }));
      qc.invalidateQueries({ queryKey: ["post", editing] });
      sent.current = true;
      router.back();
      toast.show("Post updated", "success");
    } catch (e) {
      toast.show(friendlyError(e), "error");
      setPosting(false);
    }
  };

  const post = async () => {
    if (editing) return saveEdit();
    if (!canPost) return;
    setPosting(true);
    const urls = ready.map((p) => p.url!);
    const e = EXPIRY[expiry];
    if (video) {
      // A video post goes up in the background: the cover in the corner shows how far it is.
      const words = text.trim();
      const where = place.trim() || null;
      const expires = e.ms ? new Date(Date.now() + e.ms).toISOString() : null;
      const people = tagged.map((t) => t.id);
      const onlyFriends = friendsOnly;
      sent.current = true;
      clearDraft(userId);
      setUploadCover(video.job, await coverOf(videoPlayer));
      postUpload(video.job, async (url) => {
        const { data: rows, error } = await supabase
          .from("posts")
          .insert({
            content: words,
            user_id: userId,
            image_url: null,
            image_urls: [],
            video_url: url,
            location: where,
            expires_at: expires,
            ...(onlyFriends ? { audience: "friends" } : {}),
          })
          .select("id");
        if (error) throw error;
        const data = rows?.[0];
        if (!data) throw new Error(HELD_MESSAGE);
        if (data && people.length) await supabase.from("post_tags").insert(people.map((id) => ({ post_id: data.id, user_id: id })));
        playSound("posted");
        await qc.invalidateQueries({ queryKey: ["feed"] });
        return data ? `/post/${data.id}` : undefined;
      });
      router.back();
      return;
    }
    const words = text.trim() || (pollReady ? `📊 ${poll!.question.trim()}` : "");
    const row = {
      content: words,
      user_id: userId,
      image_url: urls[0] ?? null,
      image_urls: urls,
      video_url: null,
      ...(onColour ? { background: bg } : {}),
      location: place.trim() || null,
      expires_at: e.ms ? new Date(Date.now() + e.ms).toISOString() : null,
      ...(friendsOnly ? { audience: "friends" } : {}),
    };
    // No signal: the post waits on this phone and goes up once you're back online (photos already
    // uploaded go with it; a poll needs a connection).
    const waitForSignal = async () => {
      await queuePost({ me: userId, row, tagged: tagged.map((t) => t.id) });
      sent.current = true;
      clearDraft(userId);
      router.back();
      toast.show("You're offline. Your post will go up as soon as you're back online.");
    };
    if (!pollReady && !(await isOnline())) return waitForSignal();
    try {
      const { data: rows, error } = await supabase.from("posts").insert(row).select("id");
      if (error) throw error;
      const data = rows?.[0];
      if (!data) {
        // Held for review: the draft stays, so nothing typed is lost.
        toast.show(HELD_MESSAGE);
        setPosting(false);
        return;
      }
      const previews = ready.map((p) => p.preview ?? "");
      if (data && previews.some(Boolean)) await supabase.from("posts").update({ image_previews: previews }).eq("id", data.id);
      if (data && tagged.length) await supabase.from("post_tags").insert(tagged.map((t) => ({ post_id: data.id, user_id: t.id })));
      if (data && pollReady) {
        // A post and its poll are one thing: if the poll doesn't save, the post comes back down
        // and your draft stays here to try again (the web's rule).
        const { error: pollError } = await supabase
          .from("polls")
          .insert({ post_id: data.id, question: poll!.question.trim(), options: pollOptions, user_id: userId });
        if (pollError) {
          await supabase.from("posts").delete().eq("id", data.id).eq("user_id", userId);
          throw new Error("Your poll didn't save, so the post wasn't shared. Please try again.");
        }
      }
      playSound("posted");
      sent.current = true;
      clearDraft(userId);
      await qc.invalidateQueries({ queryKey: ["feed"] });
      router.back();
      const id = data?.id;
      toast.show(
        "Posted",
        "success",
        id ? { action: { label: "View", onPress: () => router.push({ pathname: "/post/[id]", params: { id } }) } } : undefined
      );
    } catch (err) {
      if (!pollReady && isNetworkError(err)) return waitForSignal();
      toast.show(friendlyError(err), "error");
      setPosting(false);
    }
  };

  const quoteSize = text.length > 90 ? { fontSize: 22, lineHeight: 29 } : { fontSize: 26, lineHeight: 33 };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View style={[styles.bar, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <IconButton icon="X" label="Close" variant="plain" onPress={() => router.back()} />
        <Text variant="name">{editing ? "Edit post" : "Create post"}</Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ disabled: !canPost }}
          disabled={!canPost}
          onPress={post}
          style={[styles.post, { backgroundColor: canPost ? colors.foreground : colors.secondary }]}
        >
          <Text variant="button" color={canPost ? colors.background : colors.mutedForeground}>
            {posting ? (editing ? "Saving…" : "Posting…") : uploading ? "Uploading…" : editing ? "Save" : "Post"}
          </Text>
        </PressableScale>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.page, paddingBottom: 24 }}>
        <View style={styles.author}>
          <Avatar uri={me?.avatar_url} name={me?.full_name} size={44} />
          <View style={{ gap: 6 }}>
            <Text variant="name" numberOfLines={2}>
              {me?.full_name ?? " "}
              {tagged.length > 0 && (
                <Text variant="body" tone="muted">
                  {" with "}
                  {tagged.length <= 2
                    ? tagged.map((t) => t.full_name ?? "a friend").join(" and ")
                    : `${tagged[0].full_name} and ${tagged.length - 1} others`}
                </Text>
              )}
            </Text>
            <View style={styles.pills}>
              <PressableScale
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityLabel={`Who can see it: ${friendsOnly ? "Friends" : "Public"}. Tap to change.`}
                onPress={() => setFriendsOnly((f) => !f)}
                style={[styles.pill, { borderColor: colors.border }]}
              >
                <Icon name={friendsOnly ? "Users" : "Globe"} size={14} color={colors.mutedForeground} />
                <Text variant="chip" tone="muted">
                  {friendsOnly ? "Friends" : "Public"}
                </Text>
                <Icon name="ChevronDown" size={13} color={colors.mutedForeground} />
              </PressableScale>
              {!editing && (
                <PressableScale
                  scaleTo={0.95}
                  accessibilityRole="button"
                  accessibilityLabel={`How long it stays up: ${EXPIRY[expiry].label}`}
                  onPress={() => {
                    setExpiry((x) => (x + 1) % EXPIRY.length);
                  }}
                  style={[styles.pill, { borderColor: colors.border }]}
                >
                  <Icon name="Timer" size={14} color={colors.mutedForeground} />
                  <Text variant="chip" tone="muted">
                    {EXPIRY[expiry].label}
                  </Text>
                </PressableScale>
              )}
            </View>
          </View>
        </View>

        {onColour ? (
          <Animated.View entering={FadeIn.duration(200)}>
            <LinearGradient
              colors={onColour.colors}
              locations={onColour.locations}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.colour}
            >
              <TextInput
                ref={input}
                value={text}
                onChangeText={setText}
                multiline
                placeholder="What's on your mind?"
                placeholderTextColor="rgba(255,255,255,0.7)"
                selectionColor="#fff"
                style={[styles.quoteInput, quoteSize]}
              />
            </LinearGradient>
          </Animated.View>
        ) : (
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            multiline
            placeholder="What's on your mind?"
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            style={[
              styles.input,
              { color: colors.foreground },
              plain && text.length < 90 ? { fontFamily: fonts.serif, fontSize: 23, lineHeight: 30 } : null,
            ]}
          />
        )}

        {plain && text.length <= BACKGROUND_MAX_LENGTH && (
          <Animated.View entering={FadeInDown.duration(300).easing(ease.out)}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>
              <Swatch selected={!bg} onPress={() => setBg(null)} />
              {POST_BACKGROUNDS.map((b) => (
                <Swatch key={b.key} gradient={gradientOf(b.key)!} label={b.label} selected={bg === b.key} onPress={() => setBg(b.key)} />
              ))}
            </ScrollView>
          </Animated.View>
        )}

        {photos.length > 0 && (
          <Animated.View
            layout={LinearTransition.springify().stiffness(spring.soft.stiffness).damping(spring.soft.damping)}
            style={styles.grid}
          >
            {photos.map((p) => (
              <Animated.View
                key={p.key}
                exiting={ZoomOut.duration(160)}
                style={[styles.thumb, { width: thumbSize, height: thumbSize, backgroundColor: colors.secondary }]}
              >
                <Image
                  source={{ uri: p.local ?? p.uri }}
                  style={[StyleSheet.absoluteFill, { opacity: p.url ? 1 : 0.45 }]}
                  contentFit="cover"
                />
                {!p.url && !p.failed && (
                  <View style={[styles.progress, { width: `${Math.max(6, p.progress * 100)}%`, backgroundColor: colors.primary }]} />
                )}
                {p.failed && (
                  <View style={[StyleSheet.absoluteFill, styles.center]}>
                    <Icon name="AlertCircle" size={22} color="#fff" />
                  </View>
                )}
                <PressableScale
                  accessibilityLabel="Remove photo"
                  hitSlop={8}
                  onPress={() => setPhotos((cur) => cur.filter((x) => x.key !== p.key))}
                  style={styles.remove}
                >
                  <Icon name="X" size={14} color="#fff" />
                </PressableScale>
              </Animated.View>
            ))}
          </Animated.View>
        )}

        {video && (
          <Animated.View
            entering={FadeInDown.springify().stiffness(300).damping(25)}
            exiting={ZoomOut.duration(160)}
            style={styles.videoBox}
          >
            <VideoView
              player={videoPlayer}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              nativeControls={false}
              pointerEvents="none"
            />
            {job && job.state !== "done" && job.state !== "failed" && (
              <View style={[styles.progress, { width: `${Math.max(6, job.progress * 100)}%`, backgroundColor: colors.primary }]} />
            )}
            {job?.state === "failed" && (
              <View style={[StyleSheet.absoluteFill, styles.center]}>
                <Icon name="AlertCircle" size={22} color="#fff" />
              </View>
            )}
            <PressableScale
              accessibilityLabel="Remove video"
              hitSlop={8}
              onPress={() => {
                cancelUpload(video.job);
                setVideo(null);
              }}
              style={styles.remove}
            >
              <Icon name="X" size={14} color="#fff" />
            </PressableScale>
          </Animated.View>
        )}

        {poll && <PollEditor poll={poll} onChange={setPoll} onRemove={() => setPoll(null)} />}

        {editing && kept && (kept.video || kept.poll) && (
          <View style={[styles.placeRow, { backgroundColor: colors.secondary }]}>
            <Icon name={kept.video ? "Film" : "BarChart3"} size={18} color={colors.mutedForeground} />
            <Text variant="second" tone="muted" style={{ flex: 1 }}>
              {kept.video ? "The video stays as it is." : "The poll stays as it is, with its votes."}
            </Text>
          </View>
        )}

        {showPlace && (
          <Animated.View
            entering={FadeInDown.duration(260).easing(ease.out)}
            style={[styles.placeRow, { backgroundColor: colors.secondary }]}
          >
            <Icon name="MapPin" size={18} color={colors.mutedForeground} />
            <TextInput
              value={place}
              onChangeText={setPlace}
              autoFocus
              placeholder="Where are you?"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.placeInput, { color: colors.foreground }]}
            />
          </Animated.View>
        )}
      </ScrollView>

      <View style={[styles.tools, { borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 10) }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.toolRow}
        >
          {!(editing && kept?.video) && (
            <Tool
              icon="Images"
              label="Photos"
              onPress={async () => {
                const picked = await pickPhotos(10 - photos.length);
                if (picked) addPhotos(picked);
              }}
            />
          )}
          {!editing && <Tool icon="Video" label="Video" active={!!video} onPress={addVideo} />}
          {!editing && (
            <Tool
              icon="BarChart3"
              label="Poll"
              active={!!poll}
              onPress={() => {
                setBg(null);
                setPoll((p) => p ?? { question: "", options: ["", ""] });
              }}
            />
          )}
          <Tool
            icon="Users"
            label={tagged.length ? `With ${tagged.length}` : "Tag friends"}
            active={tagged.length > 0}
            onPress={() => setTagging(true)}
          />
          <Tool icon="MapPin" label="Place" active={showPlace} onPress={() => setShowPlace((s) => !s)} />
        </ScrollView>
      </View>
      <Sheet open={!!leaving} onClose={() => setLeaving(null)} height="fit">
        <View style={{ paddingHorizontal: 22, paddingTop: 4, paddingBottom: 8, gap: 4 }}>
          <Text variant="name">{editing ? "Discard your changes?" : "Keep this post for later?"}</Text>
          <Text variant="second" tone="muted">
            {editing
              ? "Your post stays as it was."
              : video
                ? "Drafts keep your words and photos, not the video."
                : "It'll be here next time you open Create post."}
          </Text>
        </View>
        {!editing && (
          <PressableScale
            accessibilityRole="button"
            style={styles.leaveRow}
            onPress={() => {
              const go = leaving;
              keepDraft();
              sent.current = true;
              setLeaving(null);
              go?.();
              toast.show("Saved as a draft");
            }}
          >
            <Icon name="Bookmark" size={21} color={colors.foreground} />
            <Text variant="body">Save draft</Text>
          </PressableScale>
        )}
        <PressableScale
          accessibilityRole="button"
          style={styles.leaveRow}
          onPress={() => {
            const go = leaving;
            if (!editing) clearDraft(userId);
            sent.current = true;
            setLeaving(null);
            go?.();
          }}
        >
          <Icon name="Trash2" size={21} color={colors.destructive} />
          <Text variant="body" color={colors.destructive}>
            {editing ? "Discard changes" : "Discard post"}
          </Text>
        </PressableScale>
        <PressableScale accessibilityRole="button" style={styles.leaveRow} onPress={() => setLeaving(null)}>
          <Icon name="Pencil" size={21} color={colors.foreground} />
          <Text variant="body">Keep editing</Text>
        </PressableScale>
      </Sheet>
      <TagSheet open={tagging} me={userId} value={tagged} onChange={setTagged} onClose={() => setTagging(false)} />
    </KeyboardAvoidingView>
  );
}

function Swatch({
  gradient,
  selected,
  onPress,
  label,
}: {
  gradient?: ReturnType<typeof gradientOf>;
  selected: boolean;
  onPress: () => void;
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label ?? "No colour"}
      scaleTo={0.9}
      onPress={() => {
        onPress();
      }}
      style={[styles.swatchRing, { borderColor: selected ? colors.foreground : "transparent" }]}
    >
      {gradient ? (
        <LinearGradient
          colors={gradient.colors}
          locations={gradient.locations}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.swatch}
        />
      ) : (
        <View style={[styles.swatch, { backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }]} />
      )}
      {selected && <Animated.View entering={ZoomIn.duration(140)} style={StyleSheet.absoluteFill} pointerEvents="none" />}
    </PressableScale>
  );
}

/** A poll in the post: a question and two to six choices. */
function PollEditor({
  poll,
  onChange,
  onRemove,
}: {
  poll: { question: string; options: string[] };
  onChange: (p: { question: string; options: string[] }) => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const field = [styles.pollField, { backgroundColor: colors.secondary, color: colors.foreground }];
  return (
    <Animated.View entering={FadeInDown.duration(260).easing(ease.out)} style={[styles.pollCard, { borderColor: colors.border }]}>
      <View style={styles.pollHead}>
        <Icon name="BarChart3" size={18} color={colors.mutedForeground} />
        <Text variant="name" style={{ flex: 1 }}>
          Poll
        </Text>
        <PressableScale accessibilityLabel="Remove poll" hitSlop={8} onPress={onRemove}>
          <Icon name="X" size={18} color={colors.mutedForeground} />
        </PressableScale>
      </View>
      <TextInput
        value={poll.question}
        onChangeText={(question) => onChange({ ...poll, question })}
        placeholder="Ask a question"
        placeholderTextColor={colors.mutedForeground}
        selectionColor={colors.primary}
        maxLength={200}
        style={[field, { fontFamily: fonts.sansMedium }]}
      />
      {poll.options.map((o, i) => (
        <View key={i} style={styles.pollRow}>
          <TextInput
            value={o}
            onChangeText={(v) => onChange({ ...poll, options: poll.options.map((x, j) => (j === i ? v : x)) })}
            placeholder={`Choice ${i + 1}`}
            placeholderTextColor={colors.mutedForeground}
            selectionColor={colors.primary}
            maxLength={80}
            style={[field, { flex: 1 }]}
          />
          {poll.options.length > 2 && (
            <PressableScale
              accessibilityLabel={`Remove choice ${i + 1}`}
              hitSlop={8}
              onPress={() => onChange({ ...poll, options: poll.options.filter((_, j) => j !== i) })}
            >
              <Icon name="X" size={16} color={colors.mutedForeground} />
            </PressableScale>
          )}
        </View>
      ))}
      {poll.options.length < 6 && (
        <PressableScale
          accessibilityRole="button"
          scaleTo={0.97}
          onPress={() => {
            onChange({ ...poll, options: [...poll.options, ""] });
          }}
          style={styles.pollAdd}
        >
          <Icon name="Plus" size={16} color={colors.primary} />
          <Text variant="chip" color={colors.primary}>
            Add a choice
          </Text>
        </PressableScale>
      )}
    </Animated.View>
  );
}

/** Pick the friends you're with: a searchable list with a tick beside each one picked. */
function TagSheet({
  open,
  me,
  value,
  onChange,
  onClose,
}: {
  open: boolean;
  me: string;
  value: Friend[];
  onChange: (f: Friend[]) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const friends = useFriends(me, open);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (friends.data ?? []).filter((f) => !t || f.full_name?.toLowerCase().includes(t));
  }, [friends.data, q]);
  return (
    <Sheet open={open} onClose={onClose} height={0.7}>
      <View style={{ paddingHorizontal: space.page, gap: 10, flex: 1 }}>
        <View style={styles.pollHead}>
          <Text variant="sectionTitle" style={{ flex: 1 }}>
            Who are you with?
          </Text>
          <PressableScale accessibilityRole="button" onPress={onClose} hitSlop={8}>
            <Text variant="button" color={colors.primary}>
              Done
            </Text>
          </PressableScale>
        </View>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search friends"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.pollField, { backgroundColor: colors.secondary, color: colors.foreground }]}
        />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          {friends.isLoading ? (
            <Text variant="second" tone="muted" style={{ paddingVertical: 16 }}>
              Loading your friends…
            </Text>
          ) : shown.length === 0 ? (
            <Text variant="second" tone="muted" style={{ paddingVertical: 16 }}>
              {q ? "No friends match that name." : "Add friends to tag them in posts."}
            </Text>
          ) : (
            shown.map((f) => {
              const on = value.some((v) => v.id === f.id);
              return (
                <PressableScale
                  key={f.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  scaleTo={0.98}
                  onPress={() => {
                    onChange(on ? value.filter((v) => v.id !== f.id) : [...value, f]);
                  }}
                  style={styles.friendRow}
                >
                  <Avatar uri={f.avatar_url} name={f.full_name} size={38} />
                  <Text variant="name" style={{ flex: 1 }} numberOfLines={1}>
                    {f.full_name ?? "Ember user"}
                  </Text>
                  <View
                    style={[
                      styles.tick,
                      on ? { backgroundColor: colors.primary, borderColor: colors.primary } : { borderColor: colors.border },
                    ]}
                  >
                    {on && <Icon name="Check" size={14} color={colors.primaryForeground} />}
                  </View>
                </PressableScale>
              );
            })
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}

function Tool({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; active?: boolean }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      scaleTo={0.94}
      onPress={() => {
        onPress();
      }}
      style={[styles.tool, { backgroundColor: active ? colors.accent : colors.secondary }]}
    >
      <Icon name={icon} size={20} color={active ? colors.primary : colors.foreground} />
      <Text variant="chip" color={active ? colors.primary : undefined}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  leaveRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
  flex: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  post: { height: 36, paddingHorizontal: 18, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  author: { flexDirection: "row", alignItems: "center", gap: 12 },
  pills: { flexDirection: "row", gap: 6 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, height: 26, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1 },
  input: { marginTop: 16, minHeight: 120, fontFamily: fonts.sans, fontSize: 18, lineHeight: 26, textAlignVertical: "top" },
  colour: {
    marginTop: 16,
    minHeight: 260,
    borderRadius: radius.card,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  quoteInput: { fontFamily: fonts.serif, color: "#fff", textAlign: "center", width: "100%" },
  swatches: { gap: 10, paddingVertical: 14 },
  swatchRing: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  swatch: { width: 30, height: 30, borderRadius: 15 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 16 },
  thumb: { borderRadius: 12, overflow: "hidden" },
  progress: { position: "absolute", left: 0, bottom: 0, height: 3 },
  center: { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
  videoBox: { marginTop: 16, width: "100%", aspectRatio: 4 / 5, borderRadius: 14, overflow: "hidden", backgroundColor: "#000" },
  pollCard: { marginTop: 16, borderWidth: 1, borderRadius: radius.card, padding: 12, gap: 8 },
  pollHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  pollRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pollField: { height: 42, borderRadius: 12, paddingHorizontal: 12, fontFamily: fonts.sans, fontSize: 15 },
  pollAdd: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 },
  toolRow: { gap: 8, paddingHorizontal: space.page },
  friendRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  tick: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  remove: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  placeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
    height: 46,
    borderRadius: radius.field,
    paddingHorizontal: 12,
  },
  placeInput: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  tools: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  tool: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 999 },
});
