import { View } from "react-native";
import { useProPeople } from "@/lib/pro";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";

/** A small crown by the name of someone with Ember Pro (found by their id, or their photo). */
export function ProBadge({ id, photo, size = 15 }: { id?: string | null; photo?: string | null; size?: number }) {
  const { colors } = useTheme();
  const pro = useProPeople().data;
  const has = !!pro && ((!!id && pro.ids.has(id)) || (!!photo && pro.photos.has(photo)));
  if (!has) return null;
  return (
    <View accessible accessibilityLabel="Ember Pro">
      <Icon name="Crown" size={size} color={colors.primary} solid />
    </View>
  );
}
