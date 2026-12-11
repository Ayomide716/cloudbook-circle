import { StyleSheet, View } from "react-native";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Screen } from "@/components/Screen";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { radius, space } from "@/theme/tokens";

/** Chats. Conversations arrive in stage 3; this is the page they'll live on. */
export default function Chats() {
  const { colors } = useTheme();
  const toast = useToast();
  return (
    <Screen
      title="Chats"
      tab="chats"
      actions={<IconButton icon="PenLine" label="New chat" onPress={() => toast.show("New chats come in stage 3")} />}
    >
      <PressableScale
        scaleTo={0.99}
        style={[styles.search, { backgroundColor: colors.secondary }]}
        onPress={() => toast.show("Search comes in stage 3")}
      >
        <Icon name="Search" size={17} color={colors.mutedForeground} />
        <Text variant="body" tone="muted">
          Search chats
        </Text>
      </PressableScale>
      <View style={{ height: 24 }} />
      <EmptyState
        icon="MessageCircle"
        title="No chats yet"
        body="When you message someone, the conversation shows up here."
        action={{ label: "Start a chat", onPress: () => toast.show("New chats come in stage 3") }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: {
    marginHorizontal: space.page,
    height: 44,
    borderRadius: radius.field,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
});
