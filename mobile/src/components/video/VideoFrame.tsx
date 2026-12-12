/**
 * A still from the start of a video, for tiles (story archive, a profile's reels): its saved
 * picture when there is one, otherwise a frame made on this phone and kept between visits.
 * Until then, plain black.
 */
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { StyleSheet } from "react-native";
import { localCover } from "@/lib/watch-covers";

export function VideoFrame({ url, thumb }: { url: string | null | undefined; thumb?: string | null }) {
  const made = useQuery({
    queryKey: ["video-frame", url],
    enabled: !thumb && !!url,
    staleTime: Infinity,
    gcTime: 7 * 24 * 3600_000,
    retry: 1,
    retryDelay: 20_000,
    queryFn: () => localCover(url!),
  });
  const src = thumb ?? made.data ?? null;
  return src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} /> : null;
}
