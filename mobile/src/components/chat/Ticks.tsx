import { View } from "react-native";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";

/** Sent, delivered and read, as on WhatsApp: the two ticks turn clay when read. */
export function Ticks({ read, delivered, light }: { read: boolean; delivered: boolean; light?: boolean }) {
  const { colors } = useTheme();
  const c = read ? colors.primary : light ? "rgba(255,255,255,0.7)" : colors.mutedForeground;
  return (
    <View style={{ flexDirection: "row", width: read || delivered ? 18 : 12 }}>
      <Icon name="Check" size={14} color={c} />
      {(read || delivered) && (
        <View style={{ position: "absolute", left: 5 }}>
          <Icon name="Check" size={14} color={c} />
        </View>
      )}
    </View>
  );
}
