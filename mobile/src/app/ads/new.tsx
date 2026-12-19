import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { createVideoPlayer } from "expo-video";
import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AdCard } from "@/components/ads/AdCard";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { useIsAdmin } from "@/lib/admin";
import {
  AD_WINDOWS,
  createAd,
  hoursOf,
  windowsOf,
  CTAS,
  naira,
  PACK_DAYS,
  priceFor,
  reachLabel,
  updateAd,
  useAd,
  useAdSettings,
  useReachEstimate,
  type AdMedia,
  type Cta,
  type ShownAd,
} from "@/lib/ads";
import { friendlyError } from "@/lib/errors";
import { preparePhoto, uploadMedia, uploadPhoto } from "@/lib/media";
import { useMyProfile } from "@/lib/session";
import { usePro } from "@/lib/pro";
import { supabase } from "@/lib/supabase";
import { coverOf } from "@/lib/uploads";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

type Picked = {
  uri: string;
  type: "image" | "video";
  width: number;
  height: number;
  mime: string;
  remote?: boolean;
  cover?: string | null;
};
type Step = 0 | 1 | 2 | 3;
const STEPS = ["Your ad", "Who sees it", "When it runs", "Check and submit"];
const PLACES = ["Lagos", "Abuja", "Port Harcourt", "Ibadan", "Kano", "Benin City", "Enugu", "Accra", "London"];
const INTERESTS = ["Food", "Fashion", "Music", "Football", "Tech", "Beauty", "Business", "Travel", "Events", "Fitness"];
const VIDEO_MAX = 60;

/** Make an ad, or change one of yours, in four short steps with a live preview. */
export default function NewAd() {
  const { id, post, reel } = useLocalSearchParams<{ id?: string; post?: string; reel?: string }>();
  const editing = useAd(id).data;
  // Boosting one of your posts or reels: its words and pictures become the ad.
  const boostId = editing ? (editing.boost_post_id ?? null) : (post ?? null);
  const boostReelId = editing ? (editing.boost_reel_id ?? null) : boostId ? null : (reel ?? null);
  const boosting = !!boostId || !!boostReelId;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const admin = useIsAdmin();
  const me = useMyProfile().data;
  const isPro = !!usePro(me?.id ?? null).data;
  const settings = useAdSettings().data;
  const [step, setStep] = useState<Step>(0);
  const [media, setMedia] = useState<Picked[]>([]);
  const [headline, setHeadline] = useState("");
  const [body, setBody] = useState("");
  const [cta, setCta] = useState<Cta>("learn_more");
  const [link, setLink] = useState("");
  const [places, setPlaces] = useState<string[]>([]);
  const [placeInput, setPlaceInput] = useState("");
  const [ageMin, setAgeMin] = useState<number | null>(null);
  const [ageMax, setAgeMax] = useState<number | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [interestInput, setInterestInput] = useState("");
  const [onFeed, setOnFeed] = useState(true);
  const [onReels, setOnReels] = useState(true);
  const [startDay, setStartDay] = useState(0);
  const [days, setDays] = useState<number | null>(7);
  // Times of day it shows (Lagos time); none picked means all day.
  const [windows, setWindows] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Changing an ad: start from what it says now.
  useEffect(() => {
    if (!editing) return;
    setMedia(editing.media.map((m) => ({ uri: m.url, type: m.type, width: 1080, height: 1080, mime: "", remote: true, cover: m.cover })));
    setHeadline(editing.headline);
    setBody(editing.body ?? "");
    setCta(editing.cta);
    setLink(editing.link_url ?? "");
    setPlaces(editing.audience.locations ?? []);
    setAgeMin(editing.audience.age_min ?? null);
    setAgeMax(editing.audience.age_max ?? null);
    setInterests(editing.audience.interests ?? []);
    setOnFeed(editing.placements.includes("feed"));
    setOnReels(editing.placements.includes("reels"));
    setWindows(windowsOf(editing.show_hours ?? null));
    if (editing.ends_at) setDays(Math.max(1, Math.round((Date.parse(editing.ends_at) - Date.parse(editing.starts_at)) / 86_400_000)));
    else setDays(null);
  }, [editing]);

  useEffect(() => {
    if (editing || !post) return;
    let live = true;
    (async () => {
      const { data } = await supabase.from("posts").select("id, content, image_url, image_urls, video_url").eq("id", post).maybeSingle();
      if (!live || !data) return;
      const row = data as { content: string | null; image_url: string | null; image_urls: string[] | null; video_url: string | null };
      const pics = row.image_urls?.length ? row.image_urls : row.image_url ? [row.image_url] : [];
      const picked: Picked[] = row.video_url
        ? [{ uri: row.video_url, type: "video", width: 1080, height: 1080, mime: "", remote: true, cover: pics[0] ?? null }]
        : pics.slice(0, 5).map((u) => ({ uri: u, type: "image" as const, width: 1080, height: 1080, mime: "", remote: true }));
      setMedia(picked);
      const words = (row.content ?? "").trim();
      setBody(words.slice(0, 500));
      const first = words.split("\n")[0].trim();
      setHeadline(first.length >= 2 ? first.slice(0, 80) : "See my post");
      setDays(3);
    })();
    return () => {
      live = false;
    };
  }, [editing, post]);

  useEffect(() => {
    if (editing || post || !reel) return;
    let live = true;
    (async () => {
      const { data } = await supabase.from("reels").select("id, video_url, thumbnail_url, caption").eq("id", reel).maybeSingle();
      if (!live || !data) return;
      const row = data as { video_url: string; thumbnail_url: string | null; caption: string | null };
      // A reel is upright, so the ad keeps it that shape.
      setMedia([{ uri: row.video_url, type: "video", width: 1080, height: 1920, mime: "", remote: true, cover: row.thumbnail_url }]);
      const words = (row.caption ?? "").trim();
      setBody(words.slice(0, 500));
      const first = words.split("\n")[0].trim();
      setHeadline(first.length >= 2 ? first.slice(0, 80) : "Watch my reel");
      setDays(3);
    })();
    return () => {
      live = false;
    };
  }, [editing, post, reel]);
  const locked = !!editing?.paid_at && !editing.admin_free;

  const start = useMemo(() => {
    const d = new Date();
    if (startDay > 0) {
      d.setDate(d.getDate() + startDay);
      d.setHours(8, 0, 0, 0);
    }
    return d;
  }, [startDay]);
  const end = days ? new Date(start.getTime() + days * 86_400_000) : null;
  const price = settings && end ? priceFor(settings, start, end, boosting, isPro) : null;
  const audience = { locations: places, age_min: ageMin, age_max: ageMax, interests };
  const reach = useReachEstimate(audience, days, step >= 1);

  const preview: ShownAd = {
    id: "preview",
    owner_id: me?.id ?? "",
    owner_name: me?.full_name ?? "You",
    owner_avatar: me?.avatar_url ?? null,
    owner_verified: !!me?.is_verified,
    headline: headline.trim() || "Your headline",
    body: body.trim() || null,
    cta,
    link_url: link.trim() || null,
    media: media.map((m) => ({ url: m.uri, type: m.type, cover: m.cover })),
    boost_post_id: boostId,
    boost_reel_id: boostReelId,
  };

  const pickPhotos = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 5,
      quality: 1,
    });
    if (res.canceled) return;
    const photos = res.assets.map((a) => ({
      uri: a.uri,
      type: "image" as const,
      width: a.width,
      height: a.height,
      mime: a.mimeType ?? "image/jpeg",
    }));
    setMedia((m) => [...m.filter((x) => x.type === "image"), ...photos].slice(0, 5));
  };
  const pickVideo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoMaxDuration: VIDEO_MAX, quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    if (a.duration && a.duration / 1000 > VIDEO_MAX + 1) return toast.show("Ad videos can be up to a minute", "error");
    if (a.fileSize && a.fileSize > 60 * 1024 * 1024) return toast.show("Ad videos can be up to 60 MB", "error");
    setMedia([{ uri: a.uri, type: "video", width: a.width, height: a.height, mime: a.mimeType ?? "video/mp4" }]);
  };

  const addTo = (list: string[], set: (v: string[]) => void, value: string, clear: () => void) => {
    const v = value.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!v) return;
    if (!list.some((x) => x.toLowerCase() === v.toLowerCase()) && list.length < 10) set([...list, v]);
    clear();
  };

  const problem = (s: Step): string | null => {
    if (s === 0) {
      if (!media.length) return "Add a picture or a video";
      if (headline.trim().length < 2) return "Add a headline";
      if (link.trim() && !/^https:\/\/[^\s]+\.[^\s]+/i.test(link.trim())) return "Use a full link that starts with https://";
    }
    if (s === 1 && !onFeed && !onReels) return "Pick the feed, Reels or both";
    if (s === 1 && ageMin != null && ageMax != null && ageMin > ageMax) return "The youngest age is above the oldest";
    if (s === 2 && !admin && !days) return "Pick how long it runs";
    return null;
  };
  const next = () => {
    const p = problem(step);
    if (p) return toast.show(p, "error");
    setStep((s) => Math.min(3, s + 1) as Step);
  };

  const submit = async () => {
    for (const s of [0, 1, 2] as Step[]) {
      const p = problem(s);
      if (p) {
        setStep(s);
        return toast.show(p, "error");
      }
    }
    try {
      // Pictures and video go up first.
      const out: AdMedia[] = [];
      for (let i = 0; i < media.length; i++) {
        const m = media[i];
        if (m.remote) {
          out.push({ url: m.uri, type: m.type, cover: m.cover ?? null });
          continue;
        }
        setBusy(media.length > 1 ? `Uploading ${i + 1} of ${media.length}…` : "Uploading…");
        if (m.type === "image") {
          const p = await preparePhoto(m.uri, m.width, m.height, 1600);
          out.push({ url: await uploadPhoto("post-images", p), type: "image" });
        } else {
          let cover: string | null = null;
          try {
            const player = createVideoPlayer({ uri: m.uri });
            const still = await coverOf(player, 0.5, 3000);
            player.release();
            if (still) cover = await uploadMedia("post-images", still, "image/webp", undefined, "webp");
          } catch {
            cover = null;
          }
          const url = await uploadMedia(
            "post-videos",
            m.uri,
            m.mime || "video/mp4",
            (p) => setBusy(`Uploading video… ${Math.round(p * 100)}%`),
            "mp4"
          );
          out.push({ url, type: "video", cover });
        }
      }
      setBusy("Saving…");
      const input = {
        headline: headline.trim(),
        body: body.trim() || null,
        cta,
        link_url: link.trim() || null,
        media: out,
        placements: [...(onFeed ? ["feed"] : []), ...(onReels ? ["reels"] : [])] as ("feed" | "reels")[],
        audience: {
          locations: places,
          age_min: ageMin,
          age_max: ageMax,
          interests,
        },
        starts_at: start.toISOString(),
        ends_at: end ? end.toISOString() : null,
        // Sent only when set, or when an ad that had hours goes back to all day.
        ...(windows.length ? { show_hours: hoursOf(windows) } : editing?.show_hours?.length ? { show_hours: null } : {}),
        ...(boostId && !editing ? { boost_post_id: boostId } : {}),
        ...(boostReelId && !editing ? { boost_reel_id: boostReelId } : {}),
      };
      if (editing) {
        await updateAd(editing.id, locked ? { ...input, starts_at: undefined, ends_at: undefined } : input);
        qc.invalidateQueries({ queryKey: ["ad", editing.id] });
        qc.invalidateQueries({ queryKey: ["my-ads"] });
        router.back();
        toast.show(editing.admin_free ? "Ad updated" : "Ad updated. It's checked again before it shows.");
      } else {
        const ad = await createAd(input);
        qc.invalidateQueries({ queryKey: ["my-ads"] });
        router.replace({ pathname: "/ads/[id]", params: { id: ad.id } });
        toast.show(ad.admin_free ? "Your ad is live" : "Ad saved. Pay to send it for review.");
      }
    } catch (e) {
      toast.show(friendlyError(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const chip = (label: string, on: boolean, onPress: () => void, key?: string) => (
    <PressableScale
      key={key ?? label}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: on ? colors.foreground : colors.secondary }]}
    >
      <Text variant="chip" color={on ? colors.background : colors.foreground}>
        {label}
      </Text>
    </PressableScale>
  );
  const ageLabel = (n: number | null, any: string) => (n == null ? any : n >= 65 ? "65+" : String(n));
  const stepAge = (v: number | null, d: number) => {
    if (v == null) return d > 0 ? 18 : null;
    const n = v + d;
    return n < 13 ? null : Math.min(65, n);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.bar, { paddingTop: insets.top + 6, borderColor: colors.border }]}>
        <IconButton
          icon={step ? "ChevronLeft" : "X"}
          label={step ? "Back" : "Close"}
          variant="plain"
          onPress={() => (step ? setStep((s) => (s - 1) as Step) : router.back())}
        />
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text variant="name">
            {editing ? "Change your ad" : boostReelId ? "Boost your reel" : boosting ? "Boost your post" : "Create an ad"}
          </Text>
          <Text variant="second" tone="muted">
            Step {step + 1} of 4 · {STEPS[step]}
          </Text>
        </View>
        <View style={{ width: 40 }} />
      </View>
      <View style={[styles.progress, { backgroundColor: colors.secondary }]}>
        <View style={{ width: `${((step + 1) / 4) * 100}%`, height: "100%", backgroundColor: colors.primary, borderRadius: 2 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: space.page, gap: 16, paddingBottom: insets.bottom + 120 }}
        keyboardShouldPersistTaps="handled"
      >
        {step === 0 && (
          <Animated.View entering={FadeIn.duration(200)} style={{ gap: 16 }}>
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Pictures or video</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {media.map((m, i) => (
                  <View key={m.uri} style={[styles.thumb, { backgroundColor: colors.secondary }]}>
                    {m.type === "image" || m.cover ? (
                      <Image source={{ uri: m.type === "image" ? m.uri : m.cover! }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <Icon name="Video" size={26} color={colors.mutedForeground} />
                    )}
                    <PressableScale
                      hitSlop={6}
                      onPress={() => setMedia((all) => all.filter((_, j) => j !== i))}
                      style={styles.remove}
                      accessibilityLabel="Remove"
                    >
                      <Icon name="X" size={14} color="#fff" />
                    </PressableScale>
                  </View>
                ))}
                {!media.some((m) => m.type === "video") && media.length < 5 && (
                  <PressableScale onPress={pickPhotos} style={[styles.thumb, styles.add, { borderColor: colors.border }]}>
                    <Icon name="Images" size={22} color={colors.foreground} />
                    <Text variant="second">Photos</Text>
                  </PressableScale>
                )}
                {media.length === 0 && (
                  <PressableScale onPress={pickVideo} style={[styles.thumb, styles.add, { borderColor: colors.border }]}>
                    <Icon name="Video" size={22} color={colors.foreground} />
                    <Text variant="second">Video</Text>
                  </PressableScale>
                )}
              </ScrollView>
              <Text variant="second" tone="muted">
                Up to 5 photos (square looks best), or one video up to a minute.
              </Text>
            </View>
            <Field
              label="Headline"
              placeholder="Fresh cakes, delivered in Lekki"
              value={headline}
              onChangeText={(t) => setHeadline(t.slice(0, 80))}
              maxLength={80}
            />
            <Field
              label="Words"
              placeholder="What's on offer, and why it's worth a look"
              value={body}
              onChangeText={(t) => setBody(t.slice(0, 500))}
              multiline
              maxLength={500}
            />
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Button</Text>
              <View style={styles.wrap}>{CTAS.map((c) => chip(c.label, cta === c.value, () => setCta(c.value), c.value))}</View>
            </View>
            <Field
              label="Link (optional)"
              icon="Link"
              placeholder="https://yourshop.com"
              autoCapitalize="none"
              keyboardType="url"
              value={link}
              onChangeText={setLink}
            />
            <Text variant="second" tone="muted">
              With no link, the button opens your Ember profile.
            </Text>
          </Animated.View>
        )}

        {step === 1 && (
          <Animated.View entering={FadeIn.duration(200)} style={{ gap: 18 }}>
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Where</Text>
              <Text variant="second" tone="muted">
                {places.length ? "People whose profile says they live in:" : "Everywhere. Add places to narrow it down."}
              </Text>
              <View style={styles.wrap}>
                {places.map((p) => chip(`${p}  ×`, true, () => setPlaces(places.filter((x) => x !== p)), `p-${p}`))}
              </View>
              <View style={[styles.inputRow, { backgroundColor: colors.secondary }]}>
                <TextInput
                  value={placeInput}
                  onChangeText={setPlaceInput}
                  placeholder="Add a city or country"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.input, { color: colors.foreground }]}
                  onSubmitEditing={() => addTo(places, setPlaces, placeInput, () => setPlaceInput(""))}
                  returnKeyType="done"
                />
                <IconButton
                  icon="Plus"
                  label="Add place"
                  variant="plain"
                  onPress={() => addTo(places, setPlaces, placeInput, () => setPlaceInput(""))}
                />
              </View>
              <View style={styles.wrap}>
                {PLACES.filter((p) => !places.includes(p)).map((p) => chip(`+ ${p}`, false, () => setPlaces([...places, p]), `s-${p}`))}
              </View>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Age</Text>
              <View style={{ flexDirection: "row", gap: 12 }}>
                {(
                  [
                    ["From", ageMin, setAgeMin, "Any"],
                    ["To", ageMax, setAgeMax, "Any"],
                  ] as const
                ).map(([label, value, set, any]) => (
                  <View key={label} style={[styles.ageBox, { backgroundColor: colors.secondary }]}>
                    <Text variant="second" tone="muted">
                      {label}
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <IconButton
                        icon="ChevronLeft"
                        label={`${label} younger`}
                        variant="plain"
                        size={32}
                        onPress={() => set(stepAge(value, -1))}
                      />
                      <Text style={{ fontFamily: fonts.sansBold, fontSize: 20, minWidth: 44, textAlign: "center" }}>
                        {ageLabel(value, any)}
                      </Text>
                      <IconButton
                        icon="ChevronRight"
                        label={`${label} older`}
                        variant="plain"
                        size={32}
                        onPress={() => set(stepAge(value, 1))}
                      />
                    </View>
                  </View>
                ))}
              </View>
              <Text variant="second" tone="muted">
                People who haven't shared their birthday can still see it.
              </Text>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Interests</Text>
              <Text variant="second" tone="muted">
                {interests.length
                  ? "People who post or write about any of these:"
                  : "Anyone. Add interests to reach people who post about them."}
              </Text>
              <View style={styles.wrap}>
                {interests.map((p) => chip(`${p}  ×`, true, () => setInterests(interests.filter((x) => x !== p)), `i-${p}`))}
              </View>
              <View style={[styles.inputRow, { backgroundColor: colors.secondary }]}>
                <TextInput
                  value={interestInput}
                  onChangeText={setInterestInput}
                  placeholder="Add an interest"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.input, { color: colors.foreground }]}
                  onSubmitEditing={() => addTo(interests, setInterests, interestInput, () => setInterestInput(""))}
                  returnKeyType="done"
                />
                <IconButton
                  icon="Plus"
                  label="Add interest"
                  variant="plain"
                  onPress={() => addTo(interests, setInterests, interestInput, () => setInterestInput(""))}
                />
              </View>
              <View style={styles.wrap}>
                {INTERESTS.filter((p) => !interests.includes(p)).map((p) =>
                  chip(`+ ${p}`, false, () => setInterests([...interests, p]), `si-${p}`)
                )}
              </View>
            </View>

            <ReachBox label={reachLabel(reach.data)} days={days} loading={reach.isLoading} />

            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Where it shows</Text>
              <View style={styles.wrap}>
                {chip(onFeed ? "✓ Feed" : "Feed", onFeed, () => setOnFeed(!onFeed))}
                {chip(onReels ? "✓ Reels" : "Reels", onReels, () => setOnReels(!onReels))}
              </View>
            </View>
          </Animated.View>
        )}

        {step === 2 && (
          <Animated.View entering={FadeIn.duration(200)} style={{ gap: 18 }}>
            {locked ? (
              <Text variant="body" tone="muted">
                This ad is paid for, so its dates stay as they are.
              </Text>
            ) : (
              <>
                <View style={{ gap: 8 }}>
                  <Text style={styles.label}>Starts</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {Array.from({ length: 14 }, (_, i) => {
                      const d = new Date();
                      d.setDate(d.getDate() + i);
                      const label =
                        i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
                      return chip(label, startDay === i, () => setStartDay(i), `d${i}`);
                    })}
                  </ScrollView>
                </View>
                <View style={{ gap: 8 }}>
                  <Text style={styles.label}>Runs for</Text>
                  <View style={styles.wrap}>
                    {PACK_DAYS.map((n) => {
                      const cost =
                        settings && !admin
                          ? naira(priceFor(settings, start, new Date(start.getTime() + n * 86_400_000), boosting, isPro).total)
                          : null;
                      return chip(`${n === 1 ? "1 day" : `${n} days`}${cost ? ` · ${cost}` : ""}`, days === n, () => setDays(n), `l${n}`);
                    })}
                    {admin && chip("No end", days === null, () => setDays(null), "noend")}
                  </View>
                  {!admin && !boosting && settings && (
                    <Text variant="second" tone="muted">
                      Longer packs cost less a day: {naira(priceFor(settings, start, new Date(start.getTime() + 7 * 86_400_000)).perDay)} a
                      day on 7 days.
                    </Text>
                  )}
                </View>
                <View style={{ gap: 8 }}>
                  <Text style={styles.label}>Shows at</Text>
                  <View style={styles.wrap}>
                    {chip("All day", windows.length === 0, () => setWindows([]), "w-all")}
                    {AD_WINDOWS.map((w) =>
                      chip(
                        w.label,
                        windows.includes(w.key),
                        () => setWindows((cur) => (cur.includes(w.key) ? cur.filter((k) => k !== w.key) : [...cur, w.key])),
                        `w-${w.key}`
                      )
                    )}
                  </View>
                  <Text variant="second" tone="muted">
                    Nigeria time. Pick the parts of the day your customers are most likely to buy. The price stays the same.
                  </Text>
                </View>
              </>
            )}
            <View style={[styles.priceBox, { backgroundColor: colors.secondary }]}>
              {admin ? (
                <>
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 24 }}>Free</Text>
                  <Text variant="second" tone="muted">
                    You're an admin, so your ads cost nothing, have no limit and go live straight away.
                  </Text>
                </>
              ) : (
                <>
                  <Text variant="second" tone="muted">
                    You'll pay
                  </Text>
                  <Text style={{ fontFamily: fonts.sansBold, fontSize: 28 }}>{price ? naira(price.total) : "…"}</Text>
                  <Text variant="second" tone="muted">
                    {price ? `${naira(price.perDay)} a day for ${price.days === 1 ? "1 day" : `${price.days} days`}. ` : ""}By bank transfer
                    {settings?.card_payments ? " or card" : ""}. It shows once it's paid and approved.
                  </Text>
                </>
              )}
            </View>
            <ReachBox label={reachLabel(reach.data)} days={days} loading={reach.isLoading} />
          </Animated.View>
        )}

        {step === 3 && (
          <Animated.View entering={FadeIn.duration(200)} style={{ gap: 14 }}>
            <Text style={styles.label}>How it looks in the feed</Text>
            <View style={{ marginHorizontal: -space.page, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
              <AdCard ad={preview} preview />
            </View>
            <View style={[styles.summary, { borderColor: colors.border }]}>
              <Summary label="Shows in" value={[onFeed && "Feed", onReels && "Reels"].filter(Boolean).join(" and ")} />
              <Summary label="Where" value={places.length ? places.join(", ") : "Everywhere"} />
              <Summary
                label="Age"
                value={ageMin == null && ageMax == null ? "Any age" : `${ageLabel(ageMin, "Any")} to ${ageLabel(ageMax, "any")}`}
              />
              <Summary label="Interests" value={interests.length ? interests.join(", ") : "Anyone"} />
              <Summary label="Shows at" value={windows.length ? AD_WINDOWS.filter((w) => windows.includes(w.key)).map((w) => w.label).join(", ") : "All day"} />
              <Summary
                label="Runs"
                value={
                  end
                    ? `${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} to ${end.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
                    : "Until you stop it"
                }
              />
              <Summary label="Reach" value={reachLabel(reach.data) ? `${reachLabel(reach.data)} (an estimate)` : "…"} />
              <Summary label="Price" value={admin ? "Free (admin)" : price ? naira(price.total) : "…"} />
            </View>
            <Text variant="second" tone="muted">
              By submitting you agree that your ad follows Ember's ad rules in the Terms. Ember's team checks every ad before it shows.
            </Text>
          </Animated.View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12, borderColor: colors.border, backgroundColor: colors.background }]}>
        {step < 3 ? (
          <Button label="Next" size="lg" full onPress={next} />
        ) : (
          <Button
            label={busy ?? (editing ? "Save changes" : admin ? "Publish ad" : "Submit ad")}
            size="lg"
            full
            loading={!!busy}
            onPress={submit}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

/** The estimated reach, updated as you change who sees the ad. */
function ReachBox({ label, days, loading }: { label: string | null; days: number | null; loading: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.priceBox, { backgroundColor: colors.secondary, flexDirection: "row", alignItems: "center", gap: 12 }]}>
      <Icon name="Users" size={22} color={colors.primary} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="second" tone="muted">
          Estimated reach{days ? ` over ${days === 1 ? "1 day" : `${days} days`}` : ""}
        </Text>
        <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 16 }}>{label ?? (loading ? "Working it out…" : "Not available yet")}</Text>
        <Text variant="second" tone="muted" style={{ fontSize: 12 }}>
          An estimate from people who used Ember this week. You'll see real views and taps once it runs.
        </Text>
      </View>
    </View>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, paddingVertical: 6 }}>
      <Text variant="second" tone="muted" style={{ width: 84 }}>
        {label}
      </Text>
      <Text variant="body" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  progress: { height: 3, marginHorizontal: space.page, marginTop: 8, borderRadius: 2, overflow: "hidden" },
  label: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  thumb: { width: 92, height: 92, borderRadius: radius.field, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  add: { borderWidth: 1, borderStyle: "dashed", gap: 4 },
  remove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  inputRow: { flexDirection: "row", alignItems: "center", borderRadius: radius.field, paddingLeft: 12, height: 46 },
  input: { flex: 1, fontFamily: fonts.sans, fontSize: 15 },
  ageBox: { flex: 1, borderRadius: radius.field, padding: 10, alignItems: "center", gap: 2 },
  priceBox: { borderRadius: radius.card, padding: 16, gap: 4 },
  summary: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 8 },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space.page,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
