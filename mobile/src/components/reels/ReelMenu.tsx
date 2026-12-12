import { router } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { PressableScale } from "@/components/PressableScale";
import { ReportForm } from "@/components/post/PostOptions";
import { Sheet } from "@/components/Sheet";
import { Switch } from "@/components/Switch";
import { Text } from "@/components/Text";
import { useSaveOffline } from "@/components/useSaveOffline";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { saveReelToPhone } from "@/lib/save-media";
import { Icon, type IconName } from "@/icons/Icon";
import { useStaff } from "@/lib/admin";
import type { Reel } from "@/lib/reels";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius, space } from "@/theme/tokens";

export const SPEEDS = [0.5, 1, 1.5, 2] as const;

type Props = {
  reel: Reel | null;
  userId: string | null;
  speed: number;
  autoScroll: boolean;
  muted: boolean;
  onClose: () => void;
  onSpeed: (speed: number) => void;
  onAutoScroll: (on: boolean) => void;
  onClear: () => void;
  onToggleMute: () => void;
  onNotInterested: (reel: Reel) => void;
  /** Don't recommend this creator's reels. */
  onNotCreator: (reel: Reel) => void;
  onDelete?: (reel: Reel) => void;
};

/**
 * A reel's ⋯ sheet, after TikTok's: Not interested and Report in one card; speed, clear
 * display, auto scroll, sound and the offline copy in the next; Delete for your own.
 */
export function ReelMenu(props: Props) {
  const { reel, onClose } = props;
  const [mode, setMode] = useState<"menu" | "report">("menu");
  // The sheet keeps the last reel while it slides away.
  const [shown, setShown] = useState<Reel | null>(reel);
  useEffect(() => {
    if (reel) {
      setShown(reel);
      setMode("menu");
    }
  }, [reel]);
  return (
    <Sheet open={!!reel} onClose={onClose} height={mode === "menu" ? "fit" : 0.62} expandTo={mode === "menu" ? undefined : 0.92}>
      {shown && mode === "menu" && <Menu {...props} reel={shown} onReport={() => setMode("report")} />}
      {shown && mode === "report" && props.userId && <ReportForm type="reel" targetId={shown.id} userId={props.userId} onDone={onClose} />}
    </Sheet>
  );
}

function Menu({
  reel,
  userId,
  speed,
  autoScroll,
  muted,
  onClose,
  onSpeed,
  onAutoScroll,
  onClear,
  onToggleMute,
  onNotInterested,
  onNotCreator,
  onDelete,
  onReport,
}: Props & { reel: Reel; onReport: () => void }) {
  const { colors } = useTheme();
  const mine = reel.author.id === userId;
  const isAdmin = useStaff().staff;
  const offline = useSaveOffline({
    url: reel.video,
    title: reel.caption || `${reel.author.name}'s reel`,
    thumb: reel.thumbnail,
    kind: "reel",
    id: reel.id,
  });
  const toast = useToast();
  const [saving, setSaving] = useState<number | null>(null);
  // Saved with Ember's mark and the poster's name, as TikTok does.
  const saveToGallery = async () => {
    if (saving !== null) return;
    setSaving(0);
    try {
      const r = await saveReelToPhone(reel.video, reel.author.name, setSaving);
      if (r === "denied") toast.show("Ember needs permission to save to your gallery.", "error");
      else {
        haptic.success();
        toast.show("Saved to your gallery");
      }
    } catch {
      toast.show("Couldn't save this reel. Try again.", "error");
    } finally {
      setSaving(null);
    }
  };
  const card = [styles.card, { backgroundColor: colors.secondary }];
  return (
    <View style={styles.wrap}>
      {!mine && (
        <View style={card}>
          <Row
            icon="EyeOff"
            label="Not interested"
            onPress={() => {
              onClose();
              onNotInterested(reel);
            }}
          />
          <Row
            icon="UserMinus"
            label={`Don't recommend ${reel.author.name.split(" ")[0]}`}
            onPress={() => {
              onClose();
              onNotCreator(reel);
            }}
          />
          <Row icon="Flag" label="Report" onPress={onReport} />
        </View>
      )}
      <View style={card}>
        <View style={styles.row}>
          <Icon name="Gauge" size={20} color={colors.foreground} />
          <Text variant="body" style={{ flex: 1 }}>
            Speed
          </Text>
          <View style={[styles.speeds, { backgroundColor: colors.background }]}>
            {SPEEDS.map((s) => {
              const on = s === speed;
              return (
                <PressableScale
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${s} times speed`}
                  scaleTo={0.94}
                  onPress={() => onSpeed(s)}
                  style={[styles.speed, on && { backgroundColor: colors.secondary }]}
                >
                  <Text
                    style={{ fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 13 }}
                    color={on ? colors.foreground : colors.mutedForeground}
                  >
                    {s.toFixed(1)}×
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        <Row
          icon="Maximize"
          label="Clear display"
          onPress={() => {
            onClose();
            onClear();
          }}
        />
        <View style={styles.row}>
          <Icon name="ChevronDown" size={20} color={colors.foreground} />
          <Text variant="body" style={{ flex: 1 }}>
            Auto scroll
          </Text>
          <Switch value={autoScroll} onChange={onAutoScroll} label="Auto scroll" />
        </View>
        <View style={styles.row}>
          <Icon name={muted ? "VolumeX" : "Volume2"} size={20} color={colors.foreground} />
          <Text variant="body" style={{ flex: 1 }}>
            Sound
          </Text>
          <Switch value={!muted} onChange={onToggleMute} label="Sound" />
        </View>
        <Row
          icon="ImagePlus"
          label={saving !== null ? `Saving to your phone… ${Math.round(saving * 100)}%` : "Save to phone"}
          onPress={saveToGallery}
        />
        <Row
          icon={offline.saved ? "CheckCircle" : "Download"}
          label={
            offline.pct !== null ? `Saving… ${Math.round(offline.pct * 100)}%` : offline.saved ? "Remove offline copy" : "Save for offline"
          }
          onPress={offline.toggle}
        />
      </View>
      {mine && (
        <View style={card}>
          <Row
            icon="Megaphone"
            label="Boost reel"
            onPress={() => {
              onClose();
              router.push({ pathname: "/ads/new", params: { reel: reel.id } });
            }}
          />
        </View>
      )}
      {(mine || isAdmin) && onDelete && (
        <View style={card}>
          <Row
            icon={mine ? "Trash2" : "Shield"}
            label={mine ? "Delete reel" : "Remove as admin"}
            danger
            onPress={() => {
              onClose();
              onDelete(reel);
            }}
          />
        </View>
      )}
    </View>
  );
}

function Row({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  const { colors } = useTheme();
  const tint = danger ? colors.destructive : colors.foreground;
  return (
    <PressableScale accessibilityRole="button" scaleTo={0.98} onPress={onPress} style={styles.row}>
      <Icon name={icon} size={20} color={tint} />
      <Text variant="body" color={tint}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.page, gap: 10, paddingBottom: 6 },
  card: { borderRadius: radius.card, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 14, minHeight: 50 },
  speeds: { flexDirection: "row", borderRadius: 10, padding: 3 },
  speed: { paddingHorizontal: 9, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center" },
});
