/**
 * Your own Watch videos saved without a cover get one, made on your phone from the video and
 * saved for everyone. Only on Wi-Fi (it reads the start of each video), a few at a time.
 */
import * as Network from "expo-network";
import { createVideoPlayer } from "expo-video";
import { uploadMedia } from "./media";
import { queryClient } from "./query";
import { supabase } from "./supabase";
import { coverOf } from "./uploads";

const tried = new Set<string>();

function ready(player: ReturnType<typeof createVideoPlayer>) {
  return new Promise<boolean>((resolve) => {
    if (player.status === "readyToPlay") return resolve(true);
    const t = setTimeout(() => (sub.remove(), resolve(false)), 15000);
    const sub = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay" || status === "error") {
        clearTimeout(t);
        sub.remove();
        resolve(status === "readyToPlay");
      }
    });
  });
}

export async function fillWatchCovers(
  me: string,
  videos: { id: string; user_id: string; video_url: string; thumbnail_url: string | null; duration: number | null }[]
) {
  const mine = videos.filter((v) => v.user_id === me && !v.thumbnail_url && !tried.has(v.id)).slice(0, 3);
  if (!mine.length) return;
  const net = await Network.getNetworkStateAsync().catch(() => null);
  if (net?.type !== Network.NetworkStateType.WIFI) return;
  let changed = false;
  for (const v of mine) {
    tried.add(v.id);
    const player = createVideoPlayer(v.video_url);
    player.muted = true;
    try {
      if (!(await ready(player))) continue;
      const cover = await coverOf(player, Math.min(2, (v.duration ?? 4) / 2));
      if (!cover) continue;
      const url = await uploadMedia("post-images", cover, "image/webp");
      const { error } = await supabase.from("watch_videos").update({ thumbnail_url: url }).eq("id", v.id).eq("user_id", me);
      if (!error) changed = true;
    } catch {
      // Try again another time.
    } finally {
      player.release();
    }
  }
  if (changed) queryClient.invalidateQueries({ queryKey: ["watch"] });
}
