import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useTheme } from "@/theme/ThemeProvider";
import { space } from "@/theme/tokens";
import { Avatar } from "./Avatar";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";

type Props = {
  name: string;
  second?: string;
  avatar?: string | null;
  online?: boolean;
  /** A button or two on the right (Confirm, Message, Follow). */
  trailing?: ReactNode;
  onPress?: () => void;
  size?: number;
};

/** A person: photo, name, one second line, and an action on the right. */
export function PersonRow({ name, second, avatar, online, trailing, onPress, size = 44 }: Props) {
  const { colors } = useTheme();
  return (
    <PressableScale
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      scaleTo={0.985}
      style={styles.row}
    >
      <Avatar uri={avatar} name={name} size={size} online={online} />
      <View style={styles.text}>
        <Text variant="name" numberOfLines={1}>
          {name}
        </Text>
        {second ? (
          <Text variant="second" tone="muted" numberOfLines={1}>
            {second}
          </Text>
        ) : null}
      </View>
      {trailing}
      <View style={[styles.hair, { backgroundColor: colors.border, left: space.page + size + 12 }]} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.page, paddingVertical: 10, minHeight: 64 },
  text: { flex: 1, minWidth: 0, gap: 1 },
  hair: { position: "absolute", right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});
