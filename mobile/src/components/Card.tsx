import { Image } from "expo-image";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { radius } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";

/** The bordered card used by the places behind Menu: an optional picture on top, then content. */
export function Card({
  image,
  imageHeight = 140,
  placeholder,
  onPress,
  onPressIn,
  children,
  style,
}: {
  image?: string | null;
  imageHeight?: number;
  placeholder?: ReactNode;
  onPress?: () => void;
  /** As a finger touches it: start loading what it opens. */
  onPressIn?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <PressableScale
      scaleTo={0.985}
      disabled={!onPress}
      onPress={onPress}
      onPressIn={onPressIn}
      style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }, style]}
    >
      {(image !== undefined || placeholder) && (
        <View style={{ height: imageHeight, backgroundColor: colors.secondary, alignItems: "center", justifyContent: "center" }}>
          {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit="cover" transition={160} cachePolicy="memory-disk" /> : placeholder}
        </View>
      )}
      <View style={styles.body}>{children}</View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, overflow: "hidden" },
  body: { padding: 14, gap: 4 },
});
