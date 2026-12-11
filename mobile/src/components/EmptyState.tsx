import { StyleSheet, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius } from "@/theme/tokens";
import { Button } from "./Button";
import { Text } from "./Text";

type Props = { icon: IconName; title: string; body: string; action?: { label: string; onPress: () => void } };

/** The shared empty part: an icon tile, a serif line, one sentence and one action. */
export function EmptyState({ icon, title, body, action }: Props) {
  const { colors } = useTheme();
  return (
    <Animated.View entering={FadeInDown.duration(420).easing(ease.out)} style={styles.wrap}>
      <View style={[styles.tile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <Icon name={icon} size={28} color={colors.foreground} />
      </View>
      <Text variant="sectionTitle" style={styles.center}>
        {title}
      </Text>
      <Text variant="body" tone="muted" style={[styles.center, styles.body]}>
        {body}
      </Text>
      {action && (
        <View style={styles.action}>
          <Button label={action.label} onPress={action.onPress} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 40 },
  tile: {
    width: 64,
    height: 64,
    borderRadius: radius.tile,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  center: { textAlign: "center" },
  body: { marginTop: 6, maxWidth: 300 },
  action: { marginTop: 18 },
});
