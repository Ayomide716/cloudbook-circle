import { View, type StyleProp, type ViewStyle } from "react-native";

export function Video({ style }: { stream: unknown; mirror?: boolean; style?: StyleProp<ViewStyle>; zOrder?: number }) {
  return <View style={style} />;
}
