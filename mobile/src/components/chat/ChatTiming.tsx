import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { Icon } from "@/icons/Icon";
import { TIMER_CHOICES, whenLabel, type Scheduled } from "@/lib/chat-timing";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

/** Disappearing messages: Off, 24 hours, 7 days or 90 days, for both of you. */
export function TimerSheet({
  open,
  value,
  name,
  onPick,
  onClose,
}: {
  open: boolean;
  value: number | null;
  name: string;
  onPick: (minutes: number | null) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: space.page, gap: 8, paddingBottom: 12 }}>
        <Text variant="sectionTitle">Disappearing messages</Text>
        <Text variant="body" tone="muted">
          New messages in this chat disappear for you and {name} after the time you pick. Messages already sent stay.
        </Text>
        {TIMER_CHOICES.map((c) => {
          const on = c.minutes === value;
          return (
            <PressableScale
              key={c.label}
              scaleTo={0.98}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => onPick(c.minutes)}
              style={[styles.option, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.accent : colors.card }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 15 }}>{c.label}</Text>
                <Text variant="second" tone="muted">
                  {c.hint}
                </Text>
              </View>
              <View style={[styles.radio, { borderColor: on ? colors.primary : colors.border }]}>
                {on && <View style={[styles.dot, { backgroundColor: colors.primary }]} />}
              </View>
            </PressableScale>
          );
        })}
      </View>
    </Sheet>
  );
}

const DAYS = 14;

/** Pick when a message goes: a few quick choices, or a day and a time. */
export function ScheduleSheet({
  open,
  preview,
  onPick,
  onClose,
}: {
  open: boolean;
  preview: string;
  onPick: (at: Date) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [day, setDay] = useState(0);
  const [hour, setHour] = useState(() => (new Date().getHours() + 1) % 24);
  const [minute, setMinute] = useState(0);
  const quick = useMemo(() => {
    const now = new Date();
    const inHour = new Date(Date.now() + 60 * 60_000);
    const tonight = new Date(now);
    tonight.setHours(20, 0, 0, 0);
    const morning = new Date(now);
    morning.setDate(morning.getDate() + 1);
    morning.setHours(9, 0, 0, 0);
    const out: { label: string; at: Date }[] = [{ label: "In 1 hour", at: inHour }];
    if (tonight.getTime() > Date.now() + 15 * 60_000) out.push({ label: "Tonight at 8 PM", at: tonight });
    out.push({ label: "Tomorrow at 9 AM", at: morning });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const days = useMemo(
    () =>
      Array.from({ length: DAYS }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i);
        return {
          i,
          label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" }),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open]
  );
  const picked = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + day);
    d.setHours(hour, minute, 0, 0);
    return d;
  }, [day, hour, minute]);
  const tooSoon = picked.getTime() < Date.now() + 60_000;
  const time = picked.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: space.page, gap: 12, paddingBottom: 12 }}>
        <Text variant="sectionTitle">Schedule message</Text>
        <Text variant="second" tone="muted" numberOfLines={2}>
          “{preview}”
        </Text>
        <View style={{ gap: 6 }}>
          {quick.map((o) => (
            <PressableScale
              key={o.label}
              scaleTo={0.98}
              onPress={() => onPick(o.at)}
              style={[styles.quick, { backgroundColor: colors.secondary }]}
              accessibilityRole="button"
            >
              <Icon name="Clock" size={18} color={colors.foreground} />
              <Text variant="body" style={{ flex: 1 }}>
                {o.label}
              </Text>
              <Text variant="second" tone="muted">
                {whenLabel(o.at)}
              </Text>
            </PressableScale>
          ))}
        </View>
        <Text variant="chip" tone="muted">
          Or pick a day and time
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {days.map((d) => (
            <PressableScale
              key={d.i}
              onPress={() => setDay(d.i)}
              style={[styles.chip, { backgroundColor: day === d.i ? colors.foreground : colors.secondary }]}
            >
              <Text variant="chip" color={day === d.i ? colors.background : colors.foreground}>
                {d.label}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>
        <View style={styles.timeRow}>
          <Stepper label="Hour" onMinus={() => setHour((h) => (h + 23) % 24)} onPlus={() => setHour((h) => (h + 1) % 24)} />
          <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 28, minWidth: 120, textAlign: "center" }}>{time}</Text>
          <Stepper label="Minutes" onMinus={() => setMinute((m) => (m + 55) % 60)} onPlus={() => setMinute((m) => (m + 5) % 60)} />
        </View>
        <Button
          label={tooSoon ? "Pick a later time" : `Send ${whenLabel(picked)}`}
          icon="Clock"
          full
          disabled={tooSoon}
          onPress={() => onPick(picked)}
        />
      </View>
    </Sheet>
  );
}

function Stepper({ label, onMinus, onPlus }: { label: string; onMinus: () => void; onPlus: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      <PressableScale onPress={onPlus} accessibilityLabel={`${label} up`} style={[styles.step, { backgroundColor: colors.secondary }]}>
        <Icon name="ChevronUp" size={18} color={colors.foreground} />
      </PressableScale>
      <PressableScale onPress={onMinus} accessibilityLabel={`${label} down`} style={[styles.step, { backgroundColor: colors.secondary }]}>
        <Icon name="ChevronDown" size={18} color={colors.foreground} />
      </PressableScale>
    </View>
  );
}

/** Messages waiting to go: send one now, or delete it. */
export function ScheduledSheet({
  open,
  items,
  onSendNow,
  onDelete,
  onClose,
}: {
  open: boolean;
  items: Scheduled[];
  onSendNow: (s: Scheduled) => void;
  onDelete: (s: Scheduled) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Sheet open={open} onClose={onClose} height="fit">
      <View style={{ paddingHorizontal: space.page, gap: 10, paddingBottom: 12 }}>
        <Text variant="sectionTitle">Scheduled messages</Text>
        {items.length === 0 ? (
          <Text variant="body" tone="muted">
            Nothing waiting to send.
          </Text>
        ) : (
          items.map((s) => (
            <View key={s.id} style={[styles.item, { borderColor: colors.border }]}>
              <Text variant="chip" tone="primary">
                {whenLabel(new Date(s.send_at))}
              </Text>
              <Text variant="body" numberOfLines={4}>
                {s.content}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                <Button label="Send now" variant="soft" icon="Send" onPress={() => onSendNow(s)} />
                <Button label="Delete" variant="soft" icon="Trash2" onPress={() => onDelete(s)} />
              </View>
            </View>
          ))
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1, borderRadius: radius.field },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  dot: { width: 10, height: 10, borderRadius: 5 },
  quick: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, height: 48, borderRadius: radius.field },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  timeRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  step: { width: 40, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  item: { borderWidth: 1, borderRadius: radius.field, padding: 12, gap: 4 },
});
