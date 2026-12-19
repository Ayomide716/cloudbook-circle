/**
 * A Watch video's cover: its saved thumbnail, or a frame from the start of the video made on this
 * phone (kept between visits), or, while that's being made, its title on a warm colour.
 */
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { StyleSheet } from "react-native";
import { localCover } from "@/lib/watch-covers";
import { WatchCover } from "./WatchCover";

export function VideoCover({ id, url, thumb, title, duration }: { id: string; url: string; thumb: string | null; title: string; duration?: string | null }) {
  const made = useQuery({
    // "-2": covers kept before update 7 could be empty results that never retried.
    queryKey: ["watch-cover-2", id],
    enabled: !thumb && !!url,
    staleTime: Infinity,
    retry: 2,
    retryDelay: 20_000,
    gcTime: 7 * 24 * 3600_000,
    queryFn: () => localCover(url),
  });
  const src = thumb ?? made.data ?? null;
  if (!src) return <WatchCover title={title} duration={duration} />;
  return <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />;
}
