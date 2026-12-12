import { Image } from "expo-image";
import { router } from "expo-router";
import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Avatar } from "@/components/Avatar";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { FeedVideo } from "@/components/post/FeedVideo";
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
              {ad.owner_name ?? "This advertiser"} chose who sees it: people in certain places, of certain ages, or who
              write about certain things. Ember never shares your messages or who you talk to with advertisers.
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

/** An ad in the feed: who it's from with Sponsored, the words, the pictures or video, and its button. */
export function AdCard({ ad, preview = false }: { ad: ShownAd; preview?: boolean }) {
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
  const open = () => (preview ? undefined : openAd(ad, openProfile));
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
          <Text variant="second" tone="muted">
            Sponsored
          </Text>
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
          <FeedVideo postId={ad.id} uri={video.url} />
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
                  <Image source={{ uri: m.url }} style={{ width, height: width }} contentFit="cover" transition={150} />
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
            <Image source={{ uri: images[0].url }} style={{ width, height: width }} contentFit="cover" transition={150} />
          </PressableScale>
        ) : null}

        <PressableScale scaleTo={0.99} onPress={open} style={[styles.ctaBar, { backgroundColor: colors.secondary }]} accessibilityRole="link">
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
export function ReelAd({ ad, height, active, bottom, muted }: { ad: ShownAd; height: number; active: boolean; bottom: number; muted: boolean }) {
  const { width } = useWindowDimensions();
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);
  const video = ad.media.find((m) => m.type === "video");
  const image = ad.media.find((m) => m.type === "image");
  const player = useVideoPlayer(video ? { uri: video.url } : null, (p) => {
    p.loop = true;
  });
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
    if (!active || logged.current) return;
    logged.current = true;
    logAdEvent(ad.id, "view");
  }, [active, ad.id]);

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
      <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.7)"]} style={[styles.reelShade, { height: bottom + 260 }]} />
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
            <View style={{ flex: 1 }} />
            <PressableScale hitSlop={10} onPress={() => setMenu(true)} accessibilityLabel="Ad options">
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
          <PressableScale scaleTo={0.97} onPress={() => openAd(ad, openProfile)} style={styles.reelCta} accessibilityRole="link">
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
  dots: { flexDirection: "row", justifyContent: "center", gap: 5, paddingVertical: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 },
  reelShade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  reelInfo: { position: "absolute", left: 16, right: 16, gap: 8 },
  sponsored: { paddingHorizontal: 8, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.22)" },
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
