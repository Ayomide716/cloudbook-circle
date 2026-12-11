import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from "react-native-reanimated";
import { haptic } from "@/lib/haptics";
import { Icon, type SolarName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { Text } from "./Text";
import { useToast } from "./Toast";

const ITEMS: { label: string; icon: SolarName }[] = [
  { label: "Post", icon: "Pencil" },
  { label: "Story", icon: "Camera" },
  { label: "Reel", icon: "Film" },
];

/** The small menu above Create: Post, Story and Reel. It grows from the button. */
export function CreateMenu({ open, onClose, bottom }: { open: boolean; onClose: () => void; bottom: number }) {
  const { colors } = useTheme();
  const toast = useToast();
  if (!open) return null;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel="Close menu" style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} onPress={onClose} />
      </Animated.View>
      <Animated.View
        entering={ZoomIn.springify().stiffness(300).damping(25)}
        exiting={ZoomOut.duration(140)}
        style={[styles.menu, { bottom, backgroundColor: colors.popover, borderColor: colors.border, shadowColor: colors.shadow }]}
      >
        {ITEMS.map((it) => (
          <PressableScale
            key={it.label}
            accessibilityRole="menuitem"
            scaleTo={0.98}
            style={styles.item}
            onPress={() => {
              haptic.tick();
              onClose();
              toast.show(`${it.label} composer comes in a later stage`);
            }}
          >
            <Icon name={it.icon} size={20} color={colors.foreground} />
            <Text variant="body">{it.label}</Text>
          </PressableScale>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    alignSelf: "center",
    width: 192,
    padding: 6,
    borderRadius: radius.sheet - 6,
    borderWidth: 1,
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, height: 46, borderRadius: 14 },
});
