import { useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { Field } from "@/components/Field";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { cancelUpload, coverOf, postUpload, setUploadCover, startUpload, useUpload } from "@/lib/uploads";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** The web's upload categories, in its order. */
const CATEGORIES = [
  { value: "general", label: "General" },
  { value: "gaming", label: "Gaming" },
  { value: "music", label: "Music" },
  { value: "sports", label: "Sports" },
  { value: "education", label: "Education" },
  { value: "entertainment", label: "Entertainment" },
  { value: "news", label: "News" },
  { value: "tech", label: "Tech" },
];

type Picked = { uri: string; mime: string; duration: number; job: string };

/**
 * Posting a longer video to Watch, as on the web: the video, a title, a few words about it and
 * a category. It's shrunk to 720p and uploads while you write; Post carries on in the background.
 */
export default function NewWatchVideo() {
  const me = useUserId()!;
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [video, setVideo] = useState<Picked | null>(null);
  const [title, setTitle] = useState("");
  const [about, setAbout] = useState("");
  const [category, setCategory] = useState("general");
  const job = useUpload(video?.job ?? null);
  const player = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = true;
    p.muted = true;
  });
  const sent = useRef(false);
  const current = useRef<string | null>(null);
  current.current = video?.job ?? null;
  useEffect(() => () => void (current.current && !sent.current && cancelUpload(current.current)), []);
  useEffect(() => {
    if (video) player.play();
  }, [video, player]);

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], quality: 1 });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    haptic.light();
    if (video) cancelUpload(video.job);
    const mime = a.mimeType ?? "video/mp4";
    setVideo({
      uri: a.uri,
      mime,
      duration: (a.duration ?? 0) / 1000,
      job: startUpload({ uri: a.uri, mime, folder: "watch-videos", uploadCover: true }),
    });
    if (!title.trim() && a.fileName)
      setTitle(
        a.fileName
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .slice(0, 100)
      );
  };

  useEffect(() => {
    pick();
    // The phone's videos open straight away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const post = async () => {
    if (!video) return;
    if (!title.trim()) return toast.show("Give your video a title.");
    haptic.light();
    sent.current = true;
    setUploadCover(video.job, await coverOf(player, Math.min(1, video.duration / 2)));
    const row = {
      user_id: me,
      title: title.trim(),
      description: about.trim() || null,
      category,
      duration: Math.round(video.duration) || null,
    };
    postUpload(video.job, async (url, thumbnail) => {
      const { data, error } = await supabase
        .from("watch_videos")
        .insert({ ...row, video_url: url, thumbnail_url: thumbnail })
        .select("id")
        .single();
      if (error) throw error;
      playSound("posted");
      qc.invalidateQueries({ queryKey: ["watch"] });
      return data ? `/watch/${data.id}` : "/watch";
    });
    router.back();
  };

  return (
    <Screen title="New video" back padded>
      <View style={{ gap: 18, paddingBottom: 40 }}>
        {video ? (
          <Animated.View entering={FadeInDown.duration(260)} style={[styles.preview, { backgroundColor: colors.secondary }]}>
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} pointerEvents="none" />
            {job && job.state !== "failed" && job.progress < 1 && (
              <View style={[styles.bar, { width: `${Math.max(4, job.progress * 100)}%`, backgroundColor: colors.primary }]} />
            )}
            <PressableScale accessibilityRole="button" onPress={pick} style={styles.change} scaleTo={0.95}>
              <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 13 }} color="#fff">
                Change
              </Text>
            </PressableScale>
          </Animated.View>
        ) : (
          <PressableScale
            accessibilityRole="button"
            onPress={pick}
            style={[styles.empty, { backgroundColor: colors.secondary }]}
            scaleTo={0.98}
          >
            <Icon name="Video" size={30} color={colors.mutedForeground} />
            <Text variant="body" tone="muted">
              Choose a video
            </Text>
          </PressableScale>
        )}
        <Field label="Title" value={title} onChangeText={setTitle} maxLength={100} placeholder="What's it about?" />
        <Field label="Description" value={about} onChangeText={setAbout} maxLength={2000} multiline placeholder="A few words (optional)" />
        <View style={{ gap: 8 }}>
          <Text variant="second" style={{ fontFamily: fonts.sansSemiBold }}>
            Category
          </Text>
          <View style={{ marginHorizontal: -space.page }}>
            <Chips options={CATEGORIES} value={category} onChange={setCategory} />
          </View>
        </View>
        <Button label="Post video" full onPress={post} disabled={!video} />
        <Text variant="second" tone="muted" style={{ textAlign: "center", fontSize: 12, marginTop: -8 }}>
          It keeps uploading after you post, so you can carry on.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { aspectRatio: 16 / 9, borderRadius: radius.card, overflow: "hidden" },
  empty: { aspectRatio: 16 / 9, borderRadius: radius.card, alignItems: "center", justifyContent: "center", gap: 8 },
  bar: { position: "absolute", left: 0, bottom: 0, height: 3 },
  change: {
    position: "absolute",
    right: 10,
    top: 10,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
  },
});
