/**
 * Holding a message, as on WhatsApp: the chat dims, the message lifts into view with a row of
 * quick faces above it, and what you can do with it below.
 */
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { storyReplyOf } from "@shared/story-reply";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import type { Message } from "@/lib/chats";
import { MESSAGE_FACES } from "@/lib/message-actions";
import { sharedOf } from "@/lib/shared-links";
import { Icon, type IconName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";

export type HoldAction = { key: string; icon: IconName; label: string; danger?: boolean; onPress: () => void };

export function HoldMenu({
  m,
  mine,
  myFace,
  onFace,
  actions,
  onClose,
}: {
  m: Message | null;
  mine: boolean;
  myFace: string | null;
  onFace: (type: string) => void;
  actions: HoldAction[];
  onClose: () => void;
}) {
  const { colors, scheme } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (!m) return null;
  const story = storyReplyOf(m);
  const shared = sharedOf(m.content);
  const text = story?.text || shared?.note || (m.image_url && !m.content.trim() ? "Photo" : m.content) || "Photo";
  const card = scheme === "dark" ? "hsl(40, 6%, 15%)" : "#fff";
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(140)} style={styles.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[styles.column, { alignItems: mine ? "flex-end" : "flex-start", paddingTop: insets.top + 64, paddingBottom: insets.bottom + 16 }]}
          pointerEvents="box-none"
        >
          <Animated.View entering={ZoomIn.duration(180)} style={[styles.faces, { backgroundColor: card }]}>
            {MESSAGE_FACES.map((f) => (
              <PressableScale
                key={f.type}
                scaleTo={0.8}
                accessibilityRole="button"
                accessibilityLabel={`React ${f.emoji}`}
                onPress={() => onFace(f.type)}
                style={[styles.face, myFace === f.type && { backgroundColor: colors.secondary }]}
              >
                <Text style={styles.faceText}>{f.emoji}</Text>
              </PressableScale>
            ))}
          </Animated.View>
          <Animated.View
            entering={ZoomIn.duration(180)}
            style={[styles.lifted, { backgroundColor: mine ? colors.chatSent : colors.chatSurface, maxHeight: height * 0.3 }]}
          >
            <ScrollView style={{ flexGrow: 0 }}>
              <Text variant="body" color={mine ? "hsl(39, 28%, 94%)" : colors.foreground}>
                {m.deleted_at ? "This message was deleted" : text}
              </Text>
            </ScrollView>
          </Animated.View>
          <Animated.View entering={FadeIn.duration(180).delay(40)} style={[styles.actions, { backgroundColor: card, maxHeight: height * 0.48 }]}>
            <ScrollView bounces={false} style={{ flexGrow: 0 }}>
            {actions.map((a, i) => (
              <PressableScale
                key={a.key}
                scaleTo={0.98}
                accessibilityRole="button"
                onPress={a.onPress}
                style={[styles.action, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }]}
              >
                <Text variant="body" color={a.danger ? colors.destructive : colors.foreground} style={{ flex: 1 }}>
                  {a.label}
                </Text>
                <Icon name={a.icon} size={20} color={a.danger ? colors.destructive : colors.foreground} />
              </PressableScale>
            ))}
            </ScrollView>
          </Animated.View>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(10,9,8,0.55)", justifyContent: "center" },
  column: { paddingHorizontal: 16, gap: 10 },
  faces: { flexDirection: "row", borderRadius: 30, padding: 6, gap: 2, elevation: 6 },
  face: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  faceText: { fontSize: 27, lineHeight: 33 },
  lifted: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, maxWidth: "85%", flexShrink: 1, elevation: 4 },
  actions: { borderRadius: 16, overflow: "hidden", width: 240, elevation: 6 },
  action: { flexDirection: "row", alignItems: "center", height: 46, paddingHorizontal: 16, gap: 12 },
});
