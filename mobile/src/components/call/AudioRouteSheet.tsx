import { Pressable, StyleSheet, View } from "react-native";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { ROUTE_LABEL, type AudioRoute } from "@/lib/calls/audio-route";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";

const ICON: Record<AudioRoute, IconName> = {
  EARPIECE: "Phone",
  SPEAKER_PHONE: "Volume2",
  WIRED_HEADSET: "Mic",
  BLUETOOTH: "Radio",
};

/** Where the call's sound goes: phone, speaker, earphones or Bluetooth, with a tick on the one in use. */
export function AudioRouteSheet({
  open,
  routes,
  route,
  onPick,
  onClose,
}: {
  open: boolean;
  routes: AudioRoute[];
  route: AudioRoute;
  onPick: (r: AudioRoute) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingBottom: 8 }}>
        <Text variant="name" style={{ paddingHorizontal: 22, paddingBottom: 6 }}>
          Play the call through
        </Text>
        {routes.map((r) => (
          <Pressable
            key={r}
            accessibilityRole="button"
            accessibilityState={{ selected: r === route }}
            style={styles.row}
            onPress={() => {
              onPick(r);
              onClose();
            }}
          >
            <Icon name={ICON[r]} size={21} color={colors.foreground} />
            <Text variant="body" style={{ flex: 1 }}>
              {ROUTE_LABEL[r]}
            </Text>
            {r === route && <Icon name="Check" size={20} color={colors.primary} />}
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 52, paddingHorizontal: 22 },
});
