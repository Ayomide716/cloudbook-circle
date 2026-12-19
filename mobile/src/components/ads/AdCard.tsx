import * as Sentry from "@sentry/react-native";
import { useClosesMini, useMini } from "@/lib/mini-player";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEvent } from "expo";
import { VideoView } from "expo-video";
import { useVideoPlayer } from "@/lib/video-player";
import { useFocusEffect } from "expo-router";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { VideoFocus } from "@/components/post/FeedVideo";
import { useAppActive } from "@/lib/screen-active";
import { ctaLabel, domainOf, logAdEvent, openAd, type ShownAd } from "@/lib/ads";
import { openProfile } from "@/lib/nav";
import { setPlayer } from "@/lib/player-safe";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** Hide, report, or learn why: the ⋯ on every ad. */
function AdMenu({ ad, open, onClose, onGone }: { ad: ShownAd; open: boolean; onClose: () => void; onGone: () => void }) {
  const toast = useToast();
  const { colors } = useTheme();
  const [why, setWhy] = useState(false);
  const row = (icon: Parameters<typeof Icon>[0]["name"], label: string, onPress: () => void, danger = false) => (
    <PressableScale scaleTo={0.98} onPress={onPress} style={styles.menuRow} accessibilityRole="button">
      <Icon name={icon} size={20} color={danger ? colors.destructive : colors.foreground} />
      <Text variant="body" color={danger ? colors.destructive : undefined}>
        {label}
      </Text>
    </PressableScale>
  );
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: space.page, paddingBottom: 12 }}>
        {why ? (
          <View style={{ gap: 8, paddingBottom: 8 }}>
            <Text variant="sectionTitle">Why you're seeing this ad</Text>
            <Text variant="body" tone="muted">
              {ad.owner_name ?? "This advertiser"} chose who sees it: people in certain places, of certain ages, or who write about certain
              things. Ember never shares your messages or who you talk to with advertisers.
            </Text>
          </View>
        ) : (
          <>
            {row("EyeOff", "Hide this ad", () => {
              logAdEvent(ad.id, "hide");
              onClose();
              onGone();
              toast.show("You won't see this ad again");
            })}
            {row("Info", "Why am I seeing this?", () => setWhy(true))}
            {row("Megaphone", "Make your own ad", () => {
              onClose();
              router.push("/ads");
            })}
            {row(
              "Flag",
              "Report this ad",
              () => {
                logAdEvent(ad.id, "report");
                onClose();
                onGone();
                toast.show("Thanks. Ember's team will look at this ad.");
              },
              true
            )}
          </>
        )}
      </View>
    </Sheet>
  );
}

/**
 * An ad's video. It plays muted by itself while it's the thing in view in the feed (or always, in
 * a preview while that screen is open), loops, and a tap turns the sound on or off. It never opens
 * the post video player, because an ad isn't a post.
 */
function AdVideo({
  adId,
  uri,
  cover,
  preview,
  maxHeight,
}: {
  adId: string;
  uri: string;
  cover?: string | null;
  preview: boolean;
  maxHeight?: number;
}) {
  const { width } = useWindowDimensions();
  const focus = useContext(VideoFocus);
  const appActive = useAppActive();
  const [screenOn, setScreenOn] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setScreenOn(true);
      return () => setScreenOn(false);
    }, [])
  );
  const [muted, setMuted] = useState(true);
  const [ratio, setRatio] = useState(1);
  const player = useVideoPlayer({ uri, useCaching: !uri.startsWith("file:") && !uri.startsWith("content:") }, (p) => {
    p.loop = true;
    p.muted = true;
  });
  useClosesMini(player);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  useEffect(() => {
    const sub = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
      const size = availableVideoTracks?.[0]?.size;
      if (size?.width && size?.height) setRatio(Math.min(16 / 9, Math.max(4 / 5, size.width / size.height)));
    });
    return () => sub.remove();
  }, [player]);
  useEffect(() => {
    setPlayer(player, "muted", muted);
  }, [player, muted]);
  // While the small player is up, ads in the feed wait: one video plays at a time.
  const miniUp = useMini() !== null;
  const playing = appActive && screenOn && (preview || ((focus === undefined || focus === adId) && !miniUp));
  useEffect(() => {
    try {
      if (playing) player.play();
      else player.pause();
    } catch {
      // Let go already.
    }
  }, [player, playing]);
  // A video the phone can't play says so (and tells us), instead of sitting on a still.
  const failed = status === "error";
  useEffect(() => {
    if (failed) Sentry.captureMessage("Ad video can't play", { level: "warning", extra: { adId, uri: uri.slice(0, 200) } });
  }, [failed, adId, uri]);
  const h = Math.min(width / ratio, maxHeight ?? Infinity);
  // Shortened to fit (an upright video in Admin's review): shown whole, with black at the sides.
  const fitWhole = h < width / ratio - 1;
  return (
    <PressableScale scaleTo={1} onPress={() => setMuted((m) => !m)} accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}>
      <View style={{ width, height: h, backgroundColor: "#000" }}>
        {!!cover && status !== "readyToPlay" && <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />}
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit={fitWhole ? "contain" : "cover"}
          nativeControls={false}
          surfaceType="textureView"
        />
        {failed && (
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" }]}>
            <Text variant="second" color="#fff">
              This video can't play on this phone
            </Text>
          </View>
        )}
        <View style={styles.sound}>
          <Icon name={muted ? "VolumeX" : "Volume2"} size={16} color="#fff" />
        </View>
      </View>
    </PressableScale>
  );
}

/** An ad in the feed: who it's from with Sponsored, the words, the pictures or video, and its button. */
export function AdCard({ ad, preview = false, maxMediaHeight }: { ad: ShownAd; preview?: boolean; maxMediaHeight?: number }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);
  const [page, setPage] = useState(0);
  const logged = useRef(false);
  useEffect(() => {
    if (preview || logged.current) return;
    logged.current = true;
    logAdEvent(ad.id, "view");
  }, [ad.id, preview]);
  if (gone) return null;
  // In a preview the button works too (so you can check your link), but the tap isn't counted.
  const open = () => openAd(ad, openProfile, !preview);
  const media = ad.media;
  const video = media.find((m) => m.type === "video");
  const images = media.filter((m) => m.type === "image");
  const domain = domainOf(ad.link_url);

  return (
    <View style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.head}>
        <PressableScale scaleTo={0.95} onPress={() => !preview && openProfile(ad.owner_id)}>
          <Avatar uri={ad.owner_avatar} name={ad.owner_name} size={40} />
        </PressableScale>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text variant="name" numberOfLines={1} style={{ flexShrink: 1 }}>
              {ad.owner_name ?? "Ember"}
            </Text>
            {ad.owner_verified && <Icon name="BadgeCheck" size={15} color={colors.primary} solid />}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text variant="second" tone="muted">
              Sponsored
            </Text>
            {!preview && (
              <PressableScale hitSlop={8} onPress={() => router.push("/pro")} accessibilityRole="link" accessibilityLabel="Remove ads with Ember Pro">
                <Text variant="second" color={colors.primary}>
                  {"  ·  Remove ads"}
                </Text>
              </PressableScale>
            )}
          </View>
        </View>
        {!preview && <IconButton icon="MoreHorizontal" label="Ad options" variant="plain" onPress={() => setMenu(true)} />}
      </View>

      {!!ad.body && (
        <Text variant="body" style={{ marginBottom: 10 }} numberOfLines={4}>
          {ad.body}
        </Text>
      )}

      <View style={{ marginHorizontal: -space.page }}>
        {video ? (
          <AdVideo adId={ad.id} uri={video.url} cover={video.cover} preview={preview} maxHeight={maxMediaHeight} />
        ) : images.length > 1 ? (
          <View>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
            >
              {images.map((m) => (
                <PressableScale key={m.url} scaleTo={1} onPress={open}>
                  <Image
                    source={{ uri: m.url }}
                    style={{ width, height: Math.min(width, maxMediaHeight ?? width) }}
                    contentFit="cover"
                    transition={150}
                  />
                </PressableScale>
              ))}
            </ScrollView>
            <View style={styles.dots}>
              {images.map((m, i) => (
                <View key={m.url} style={[styles.dot, { backgroundColor: i === page ? colors.primary : colors.border }]} />
              ))}
            </View>
          </View>
        ) : images[0] ? (
          <PressableScale scaleTo={1} onPress={open}>
            <Image
              source={{ uri: images[0].url }}
              style={{ width, height: Math.min(width, maxMediaHeight ?? width) }}
              contentFit="cover"
              transition={150}
            />
          </PressableScale>
        ) : null}

        <PressableScale
          scaleTo={0.99}
          onPress={open}
          style={[styles.ctaBar, { backgroundColor: colors.secondary }]}
          accessibilityRole="link"
        >
          <View style={{ flex: 1, gap: 1 }}>
            {!!domain && (
              <Text variant="second" tone="muted" numberOfLines={1} style={{ fontSize: 12, letterSpacing: 0.4 }}>
                {domain.toUpperCase()}
              </Text>
            )}
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }} numberOfLines={2}>
              {ad.headline}
            </Text>
          </View>
          <View style={[styles.ctaBtn, { backgroundColor: colors.foreground }]}>
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14 }} color={colors.background}>
              {ctaLabel(ad.cta)}
            </Text>
          </View>
        </PressableScale>
      </View>
      {!preview && <AdMenu ad={ad} open={menu} onClose={() => setMenu(false)} onGone={() => setGone(true)} />}
    </View>
  );
}

/** An ad between reels: the picture or video full screen, Sponsored, the words and a big button. */
export function ReelAd({
  ad,
  height,
  active,
  bottom,
  muted,
  preview = false,
}: {
  ad: ShownAd;
  height: number;
  active: boolean;
  bottom: number;
  muted: boolean;
  preview?: boolean;
}) {
  const { width } = useWindowDimensions();
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);
  const video = ad.media.find((m) => m.type === "video");
  const image = ad.media.find((m) => m.type === "image");
  const player = useVideoPlayer(video ? { uri: video.url } : null, (p) => {
    p.loop = true;
  });
  useClosesMini(player);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  useEffect(() => {
    setPlayer(player, "muted", muted);
  }, [player, muted]);
  useEffect(() => {
    if (!video) return;
    try {
      if (active) player.play();
      else player.pause();
    } catch {
      // Let go already.
    }
  }, [active, player, video]);
  const logged = useRef(false);
  useEffect(() => {
    if (!active || preview || logged.current) return;
    logged.current = true;
    logAdEvent(ad.id, "view");
  }, [active, ad.id, preview]);

  return (
    <View style={{ width, height, backgroundColor: "#000" }}>
      {video ? (
        <>
          {video.cover && status !== "readyToPlay" && (
            <Image source={{ uri: video.cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
          )}
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} surfaceType="textureView" />
        </>
      ) : image ? (
        <Image source={{ uri: image.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
      ) : null}
      <LinearGradient
        pointerEvents="none"
        colors={["transparent", "rgba(0,0,0,0.7)"]}
        style={[styles.reelShade, { height: bottom + 260 }]}
      />
      {gone ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.8)" }]}>
          <Text variant="body" color="#fff">
            Ad hidden. Swipe up for the next reel.
          </Text>
        </View>
      ) : (
        <View style={[styles.reelInfo, { bottom: bottom + 18 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Avatar uri={ad.owner_avatar} name={ad.owner_name} size={34} />
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15, flexShrink: 1 }} color="#fff" numberOfLines={1}>
              {ad.owner_name ?? "Ember"}
            </Text>
            <View style={styles.sponsored}>
              <Text style={{ fontFamily: fonts.sansMedium, fontSize: 12 }} color="#fff">
                Sponsored
              </Text>
            </View>
            {!preview && (
              <PressableScale hitSlop={8} onPress={() => router.push("/pro")} accessibilityRole="link" accessibilityLabel="Remove ads with Ember Pro">
                <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 12 }} color="#fff">
                  Remove ads
                </Text>
              </PressableScale>
            )}
            <View style={{ flex: 1 }} />
            <PressableScale hitSlop={10} onPress={() => !preview && setMenu(true)} accessibilityLabel="Ad options">
              <Icon name="MoreHorizontal" size={22} color="#fff" />
            </PressableScale>
          </View>
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 17 }} color="#fff" numberOfLines={2}>
            {ad.headline}
          </Text>
          {!!ad.body && (
            <Text variant="body" color="rgba(255,255,255,0.88)" numberOfLines={2}>
              {ad.body}
            </Text>
          )}
          <PressableScale scaleTo={0.97} onPress={() => openAd(ad, openProfile, !preview)} style={styles.reelCta} accessibilityRole="link">
            <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }} color="#171512">
              {ctaLabel(ad.cta)}
            </Text>
            <Icon name="ChevronRight" size={18} color="#171512" />
          </PressableScale>
        </View>
      )}
      <AdMenu ad={ad} open={menu} onClose={() => setMenu(false)} onGone={() => setGone(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: space.page, paddingTop: 14, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  ctaBar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 12 },
  ctaBtn: { paddingHorizontal: 16, height: 38, borderRadius: radius.round, alignItems: "center", justifyContent: "center" },
  sound: {
    position: "absolute",
    right: 12,
    bottom: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  dots: { flexDirection: "row", justifyContent: "center", gap: 5, paddingVertical: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  reelShade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  reelInfo: { position: "absolute", left: 16, right: 16, gap: 8 },
  sponsored: {
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  reelCta: {
    marginTop: 6,
    height: 48,
    borderRadius: radius.field + 2,
    backgroundColor: "#fff",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
});
