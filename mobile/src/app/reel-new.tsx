import { useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, StyleSheet, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackButton } from "@/components/BackButton";
import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { friendlyError } from "@/lib/errors";
import { haptic } from "@/lib/haptics";
import { uploadMedia } from "@/lib/media";
import { useUserId } from "@/lib/session";
import { playSound } from "@/lib/sounds";
import { supabase } from "@/lib/supabase";
import { useSystemBars } from "@/lib/system-bars";
import { fonts, radius } from "@/theme/tokens";

const MAX_SECONDS = 90;

/** Make a reel: the phone's video picker opens at once; then a preview, a caption and Post. */
export default function NewReel() {
  const me = useUserId()!;
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  useSystemBars({ icons: "light" });
  const [video, setVideo] = useState<{ uri: string; mime: string } | null>(null);
  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  const progress = useSharedValue(0);
  const player = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = true;
    p.muted = false;
  });

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoMaxDuration: MAX_SECONDS, quality: 1 });
    if (res.canceled || !res.assets[0]) {
      if (!video) router.back();
      return;
    }
    const a = res.assets[0];
    if (a.duration && a.duration / 1000 > MAX_SECONDS + 1) {
      toast.show(`Reels can be up to ${MAX_SECONDS} seconds`, "error");
      if (!video) router.back();
      return;
    }
    setVideo({ uri: a.uri, mime: a.mimeType ?? "video/mp4" });
  };

  useEffect(() => {
    pick();
    // Opens the picker once, straight away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (video) player.play();
  }, [video, player]);

  const post = async () => {
    if (!video || posting) return;
    setPosting(true);
    haptic.light();
    player.pause();
    try {
      const url = await uploadMedia("post-videos", video.uri, video.mime, (p) => {
        progress.value = withTiming(p, { duration: 200 });
      });
      const { error } = await supabase.from("reels").insert({ user_id: me, video_url: url, caption: caption.trim() || null });
      if (error) throw error;
      haptic.success();
      playSound("posted");
      qc.invalidateQueries({ queryKey: ["reels"] });
      toast.show("Your reel is up");
      router.back();
    } catch (e) {
      setPosting(false);
      progress.value = 0;
      toast.show(friendlyError(e), "error");
    }
  };

  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      {video && <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <BackButton glass />
        <Text variant="name" color="#fff">
          New reel
        </Text>
        <View style={{ width: 36 }} />
      </View>
      {video && (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]}>
          <TextInput
            value={caption}
            onChangeText={(t) => setCaption(t.slice(0, 300))}
            placeholder="Add a caption"
            placeholderTextColor="rgba(255,255,255,0.7)"
            selectionColor="#fff"
            multiline
            style={styles.caption}
          />
          <View style={styles.row}>
            <Button label="Change video" variant="soft" onPress={pick} disabled={posting} />
            <View style={{ flex: 1 }}>
              <Button label={posting ? "Posting…" : "Post"} full loading={posting} onPress={post} />
            </View>
          </View>
          {posting && (
            <View style={styles.track}>
              <Animated.View style={[styles.fill, bar]} />
            </View>
          )}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    gap: 12,
    backgroundColor: "rgba(0,0,0,0.35)",
    paddingTop: 14,
  },
  caption: {
    minHeight: 44,
    maxHeight: 120,
    color: "#fff",
    fontFamily: fonts.sans,
    fontSize: 16,
    borderRadius: radius.field,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  track: { height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.25)" },
  fill: { flex: 1, backgroundColor: "#fff", transformOrigin: "left" },
});
