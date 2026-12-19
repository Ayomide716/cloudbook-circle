/**
 * Where a call's sound goes: the earpiece, the loudspeaker, wired earphones or Bluetooth earbuds.
 * Android tells us which are connected; a call starts on earbuds when they're in, otherwise on the
 * loudspeaker for video and the earpiece for voice, and you can pick any of them during the call.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { DeviceEventEmitter } from "react-native";
import InCallManager from "react-native-incall-manager";

export type AudioRoute = "EARPIECE" | "SPEAKER_PHONE" | "WIRED_HEADSET" | "BLUETOOTH";
export const ROUTE_LABEL: Record<AudioRoute, string> = {
  EARPIECE: "Phone",
  SPEAKER_PHONE: "Speaker",
  WIRED_HEADSET: "Earphones",
  BLUETOOTH: "Bluetooth",
};
const ROUTES: AudioRoute[] = ["BLUETOOTH", "WIRED_HEADSET", "EARPIECE", "SPEAKER_PHONE"];

const parse = (json: unknown): AudioRoute[] => {
  try {
    const list = JSON.parse(String(json ?? "[]")) as string[];
    return ROUTES.filter((r) => list.includes(r));
  } catch {
    return [];
  }
};

/** `video`: the call shows video, so it starts on the loudspeaker when nothing is plugged in. */
export function useAudioRoute(active: boolean, video: boolean) {
  const [routes, setRoutes] = useState<AudioRoute[]>(["EARPIECE", "SPEAKER_PHONE"]);
  const [route, setRoute] = useState<AudioRoute>(video ? "SPEAKER_PHONE" : "EARPIECE");
  // You picked one yourself: Ember stops choosing for you (until earbuds connect or go).
  const picked = useRef(false);
  const videoRef = useRef(video);
  videoRef.current = video;

  const choose = useCallback((r: AudioRoute, byYou = true) => {
    if (byYou) picked.current = true;
    setRoute(r);
    try {
      InCallManager.chooseAudioRoute(r)?.catch?.(() => {});
    } catch {
      /* fine */
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const sub = DeviceEventEmitter.addListener(
      "onAudioDeviceChanged",
      (e: { availableAudioDeviceList?: string; selectedAudioDevice?: string }) => {
        const list = parse(e.availableAudioDeviceList);
        if (!list.length) return;
        setRoutes((before) => {
          const plugged = list.find((r) => (r === "BLUETOOTH" || r === "WIRED_HEADSET") && !before.includes(r));
          const unplugged = before.some((r) => (r === "BLUETOOTH" || r === "WIRED_HEADSET") && !list.includes(r));
          if (plugged) {
            picked.current = false;
            choose(plugged, false);
          } else if (unplugged) {
            picked.current = false;
            choose(videoRef.current ? "SPEAKER_PHONE" : "EARPIECE", false);
          } else if (e.selectedAudioDevice && (ROUTES as string[]).includes(e.selectedAudioDevice)) {
            setRoute(e.selectedAudioDevice as AudioRoute);
          }
          return list;
        });
      }
    );
    return () => sub.remove();
  }, [active, choose]);

  // A voice call turning into a video call moves to the loudspeaker, unless you chose.
  useEffect(() => {
    if (!active || picked.current) return;
    if (routes.includes("BLUETOOTH")) return choose("BLUETOOTH", false);
    if (routes.includes("WIRED_HEADSET")) return choose("WIRED_HEADSET", false);
    choose(video ? "SPEAKER_PHONE" : "EARPIECE", false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, video]);

  /** The speaker button: on and off when there's nothing else, otherwise the next choice. */
  const toggle = useCallback(
    () => choose(route === "SPEAKER_PHONE" ? (routes.includes("EARPIECE") ? "EARPIECE" : routes[0]) : "SPEAKER_PHONE"),
    [choose, route, routes]
  );

  return { routes, route, choose, toggle, extra: routes.some((r) => r === "BLUETOOTH" || r === "WIRED_HEADSET") };
}
