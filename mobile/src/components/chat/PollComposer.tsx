/** Making a poll for a chat: a question, two to twelve options, and one choice or several. */
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import type { ChatPoll } from "@/lib/message-votes";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, space } from "@/theme/tokens";

export function PollComposer({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (poll: ChatPoll) => void }) {
  const { colors } = useTheme();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  useEffect(() => {
    if (open) return;
    setQuestion("");
    setOptions(["", ""]);
    setMultiple(false);
  }, [open]);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim().length > 0 && filled.length >= 2;
  const field = [styles.field, { backgroundColor: colors.secondary, color: colors.foreground }];
  return (
    <Sheet open={open} onClose={onClose} height={0.8} header={<Text variant="name" style={styles.title}>New poll</Text>}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text variant="second" tone="muted">
          Question
        </Text>
        <TextInput
          value={question}
          onChangeText={setQuestion}
          placeholder="Ask something"
          placeholderTextColor={colors.mutedForeground}
          maxLength={300}
          style={field}
        />
        <Text variant="second" tone="muted" style={{ marginTop: 8 }}>
          Options
        </Text>
        {options.map((o, i) => (
          <View key={i} style={styles.optionRow}>
            <TextInput
              value={o}
              onChangeText={(t) => {
                setOptions((cur) => {
                  const next = cur.map((x, j) => (j === i ? t : x));
                  // A new empty box appears once the last one is used, up to twelve.
                  if (i === next.length - 1 && t.trim() && next.length < 12) next.push("");
                  return next;
                });
              }}
              placeholder={`Option ${i + 1}`}
              placeholderTextColor={colors.mutedForeground}
              maxLength={100}
              style={[field, { flex: 1 }]}
            />
            {options.length > 2 && (
              <PressableScale
                scaleTo={0.9}
                accessibilityLabel={`Remove option ${i + 1}`}
                onPress={() => setOptions((cur) => cur.filter((_, j) => j !== i))}
                style={styles.remove}
              >
                <Icon name="X" size={18} color={colors.mutedForeground} />
              </PressableScale>
            )}
          </View>
        ))}
        <View style={styles.multi}>
          <Text variant="body" style={{ flex: 1 }}>
            Allow more than one answer
          </Text>
          <Switch value={multiple} onChange={setMultiple} label="Allow more than one answer" />
        </View>
        <Button
          label="Send poll"
          disabled={!ready}
          onPress={() => {
            onSend({ question: question.trim(), options: filled.slice(0, 12), multiple });
            onClose();
          }}
        />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.page, paddingBottom: 6 },
  body: { paddingHorizontal: space.page, paddingBottom: 40, gap: 8 },
  field: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontFamily: fonts.sans, fontSize: 16 },
  optionRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  remove: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  multi: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
});
