import { useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInDown, LinearTransition, ZoomIn, ZoomOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BACKGROUND_MAX_LENGTH, POST_BACKGROUNDS } from "@shared/post-backgrounds";
import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { takePendingPhotos, type PickedPhoto } from "@/lib/compose-store";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { preparePhoto, uploadMedia } from "@/lib/media";
import { pickPhotos } from "@/lib/pick";
import { useMyProfile, useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, radius, space, spring } from "@/theme/tokens";

type Photo = PickedPhoto & { key: string; url?: string; preview?: string | null; progress: number; failed?: boolean };
const EXPIRY = [
  { key: "never", label: "Stays up", ms: 0 },
  { key: "24h", label: "24 hours", ms: 864e5 },
  { key: "7d", label: "7 days", ms: 6048e5 },
  { key: "30d", label: "30 days", ms: 2592e6 },
] as const;

function gradientOf(key: string | null) {
  const css = POST_BACKGROUNDS.find((b) => b.key === key)?.css;
  if (!css) return null;
  const stops = [...css.matchAll(/(#[0-9a-fA-F]{6})\s+(\d+)%/g)];
  return {
    colors: stops.map((s) => s[1]) as [string, string, ...string[]],
    locations: stops.map((s) => Number(s[2]) / 100) as [number, number, ...number[]],
  };
}

/** The post composer: words, a colour, photos (up to 10), a place and how long it stays up. */
export default function Compose() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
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
  const [posting, setPosting] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const addPhotos = (picked: PickedPhoto[]) => {
    const room = 10 - photos.length;
    if (picked.length > room) toast.show("You can add up to 10 photos.");
    const fresh: Photo[] = picked.slice(0, room).map((p, i) => ({ ...p, key: `${Date.now()}-${i}`, progress: 0 }));
    setPhotos((cur) => [...cur, ...fresh]);
    setBg(null);
    // Each photo is shrunk and uploaded straight away; it stays dimmed until it's up.
    fresh.forEach(async (p) => {
      try {
        const prepared = await preparePhoto(p.uri, p.width, p.height);
        const url = await uploadMedia("post-images", prepared.uri, "image/webp", (progress) =>
          setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, progress } : x)))
        );
        setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, url, preview: prepared.preview, progress: 1 } : x)));
      } catch (e) {
        setPhotos((cur) => cur.map((x) => (x.key === p.key ? { ...x, failed: true } : x)));
        toast.show(friendlyError(e), "error");
      }
    });
  };

  useEffect(() => {
    const pending = takePendingPhotos();
    if (pending.length) addPhotos(pending);
    else setTimeout(() => input.current?.focus(), 350);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploading = photos.some((p) => !p.url && !p.failed);
  const ready = photos.filter((p) => p.url);
  const canPost = !posting && !uploading && (text.trim().length > 0 || ready.length > 0);
  const onColour = bg && photos.length === 0 && text.length <= BACKGROUND_MAX_LENGTH ? gradientOf(bg) : null;

  const post = async () => {
    if (!canPost) return;
    setPosting(true);
    haptic.light();
    const urls = ready.map((p) => p.url!);
    const e = EXPIRY[expiry];
    try {
      const { data, error } = await supabase
        .from("posts")
        .insert({
          content: text.trim(),
          user_id: userId,
          image_url: urls[0] ?? null,
          image_urls: urls,
          ...(onColour ? { background: bg } : {}),
          location: place.trim() || null,
          expires_at: e.ms ? new Date(Date.now() + e.ms).toISOString() : null,
        })
        .select("id")
        .single();
      if (error) throw error;
      const previews = ready.map((p) => p.preview ?? "");
      if (data && previews.some(Boolean)) await supabase.from("posts").update({ image_previews: previews }).eq("id", data.id);
      haptic.success();
      playSound("posted");
      await qc.invalidateQueries({ queryKey: ["feed"] });
      router.back();
    } catch (err) {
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
        <Text variant="name">Create post</Text>
        <PressableScale
          accessibilityRole="button"
          accessibilityState={{ disabled: !canPost }}
          disabled={!canPost}
          onPress={post}
          style={[styles.post, { backgroundColor: canPost ? colors.foreground : colors.secondary }]}
        >
          <Text variant="button" color={canPost ? colors.background : colors.mutedForeground}>
            {posting ? "Posting…" : uploading ? "Uploading…" : "Post"}
          </Text>
        </PressableScale>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.page, paddingBottom: 24 }}>
        <View style={styles.author}>
          <Avatar uri={me?.avatar_url} name={me?.full_name} size={44} />
          <View style={{ gap: 6 }}>
            <Text variant="name">{me?.full_name ?? " "}</Text>
            <View style={styles.pills}>
              <View style={[styles.pill, { borderColor: colors.border }]}>
                <Icon name="Globe" size={14} color={colors.mutedForeground} />
                <Text variant="chip" tone="muted">
                  Public
                </Text>
              </View>
              <PressableScale
                scaleTo={0.95}
                accessibilityRole="button"
                accessibilityLabel={`How long it stays up: ${EXPIRY[expiry].label}`}
                onPress={() => {
                  haptic.tick();
                  setExpiry((x) => (x + 1) % EXPIRY.length);
                }}
                style={[styles.pill, { borderColor: colors.border }]}
              >
                <Icon name="Timer" size={14} color={colors.mutedForeground} />
                <Text variant="chip" tone="muted">
                  {EXPIRY[expiry].label}
                </Text>
              </PressableScale>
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
              photos.length === 0 && text.length < 90 ? { fontFamily: fonts.serif, fontSize: 23, lineHeight: 30 } : null,
            ]}
          />
        )}

        {photos.length === 0 && text.length <= BACKGROUND_MAX_LENGTH && (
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
                entering={FadeInDown.springify().stiffness(300).damping(25)}
                exiting={ZoomOut.duration(160)}
                style={styles.thumb}
              >
                <Image source={{ uri: p.uri }} style={[StyleSheet.absoluteFill, { opacity: p.url ? 1 : 0.45 }]} contentFit="cover" />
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
        <Tool
          icon="Images"
          label="Photos"
          onPress={async () => {
            const picked = await pickPhotos(10 - photos.length);
            if (picked) addPhotos(picked);
          }}
        />
        <Tool icon="MapPin" label="Place" onPress={() => setShowPlace((s) => !s)} />
      </View>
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
        haptic.tick();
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

function Tool({ icon, label, onPress }: { icon: "Images" | "MapPin"; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      scaleTo={0.94}
      onPress={() => {
        haptic.tick();
        onPress();
      }}
      style={[styles.tool, { backgroundColor: colors.secondary }]}
    >
      <Icon name={icon} size={20} color={colors.foreground} />
      <Text variant="chip">{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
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
  thumb: { width: "31.8%", aspectRatio: 1, borderRadius: 12, overflow: "hidden" },
  progress: { position: "absolute", left: 0, bottom: 0, height: 3 },
  center: { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.35)" },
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
  tools: { flexDirection: "row", gap: 8, paddingHorizontal: space.page, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  tool: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 999 },
});
