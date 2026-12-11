import type { StyleProp, ViewStyle } from "react-native";
import { RTCView, type MediaStream } from "react-native-webrtc";

export function Video({
  stream,
  mirror,
  style,
  zOrder,
}: {
  stream: MediaStream;
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
  zOrder?: number;
}) {
  return <RTCView streamURL={stream.toURL()} objectFit="cover" mirror={mirror} zOrder={zOrder} style={style} />;
}
