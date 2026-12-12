/**
 * Watch videos saved without a cover get one from the very start of the video, as on YouTube.
 * Your own are saved for everyone; anyone else's is made on this phone and kept here. It reads
 * only the first moments of each video, one at a time.
 */
import { createVideoPlayer } from "expo-video";
import { setPlayer } from "./player-safe";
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
  let changed = false;
  for (const v of mine) {
    tried.add(v.id);
    const player = createVideoPlayer(v.video_url);
    setPlayer(player, "muted", true);
    try {
      if (!(await ready(player))) continue;
      const cover = (await coverOf(player, 0.5, 15000)) ?? (await coverOf(player, 0, 8000));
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

// One at a time, so a list of videos doesn't open them all at once.
let chain: Promise<unknown> = Promise.resolve();

/**
 * A cover made on this phone from the start of a video (for videos saved without one).
 * It throws when it can't, so a failed try isn't remembered as "no cover" and is tried again
 * later. (Before update 7 it gave up after 2.5 seconds, too soon for a video on mobile data,
 * and that empty result was kept, so the title card stayed.)
 */
export function localCover(url: string): Promise<string> {
  const run = chain.then(async () => {
    const player = createVideoPlayer(url);
    setPlayer(player, "muted", true);
    try {
      if (!(await ready(player))) throw new Error("video didn't load");
      const cover = (await coverOf(player, 0.5, 15000)) ?? (await coverOf(player, 0, 8000));
      if (!cover) throw new Error("no frame");
      return cover;
    } finally {
      player.release();
    }
  });
  chain = run.catch(() => null);
  return run;
}
