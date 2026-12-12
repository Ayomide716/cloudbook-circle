/**
 * "Report a problem", in Ember's own sheet: what happened, an optional screenshot of the screen
 * you were on (with × to take it off), and Send. Shaking the phone opens it with a screenshot;
 * Settings opens it without one (you can add a picture).
 */
import * as FS from "expo-file-system/legacy";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { captureScreen } from "react-native-view-shot";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { Sheet } from "@/components/Sheet";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { usePrefs } from "@/lib/prefs";
import { listenForShake, sendReport, setReportOpener, stopShakeListening } from "@/lib/sentry";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, radius } from "@/theme/tokens";

function bytes(b64: string) {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function ReportSheet() {
  const { colors } = useTheme();
  const toast = useToast();
  const shake = usePrefs().shakeToReport;
  const [open, setOpen] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setReportOpener((s) => {
      setShot(s);
      setOpen(true);
    });
    return () => setReportOpener(null);
  }, []);
  useEffect(() => {
    if (!shake) return stopShakeListening();
    listenForShake(async () => {
      if (open) return;
      haptic.hold();
      // The screen as it was, before the sheet covers it.
      const uri = await captureScreen({ format: "jpg", quality: 0.7 }).catch(() => null);
      setShot(uri);
      setOpen(true);
    });
    return () => stopShakeListening();
  }, [shake, open]);

  const close = () => {
    setOpen(false);
    setText("");
    setShot(null);
  };
  const addPicture = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!res.canceled && res.assets[0]) setShot(res.assets[0].uri);
  };
  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const pic = shot ? bytes(await FS.readAsStringAsync(shot, { encoding: FS.EncodingType.Base64 })) : null;
      await sendReport(text.trim(), pic);
      close();
      toast.show("Thanks. Your report was sent.");
    } catch {
      toast.show("Couldn't send the report. Please try again.", "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet open={open} onClose={close} height="fit">
      <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 12 }}>
        <Text variant="sectionTitle">Report a problem</Text>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
          placeholder="What happened, and what did you expect?"
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.primary}
          style={[styles.input, { backgroundColor: colors.secondary, color: colors.foreground }]}
        />
        {shot ? (
          <View style={styles.shotRow}>
            <View style={[styles.shot, { borderColor: colors.border }]}>
              <Image source={{ uri: shot }} style={StyleSheet.absoluteFill} contentFit="cover" />
              <PressableScale
                scaleTo={0.9}
                accessibilityRole="button"
                accessibilityLabel="Remove the screenshot"
                onPress={() => setShot(null)}
                style={styles.remove}
              >
                <Icon name="X" size={14} color="#fff" />
              </PressableScale>
            </View>
            <Text variant="second" tone="muted" style={{ flex: 1 }}>
              A screenshot of the screen you were on goes with your report. Tap × to leave it out.
            </Text>
          </View>
        ) : (
          <PressableScale scaleTo={0.98} onPress={addPicture} style={[styles.add, { borderColor: colors.border }]} accessibilityRole="button">
            <Icon name="ImagePlus" size={18} color={colors.mutedForeground} />
            <Text variant="second" tone="muted" style={{ fontFamily: fonts.sansMedium }}>
              Add a picture
            </Text>
          </PressableScale>
        )}
        <Button label="Send" full loading={sending} disabled={!text.trim()} onPress={send} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 110, maxHeight: 200, borderRadius: radius.field, padding: 14, fontFamily: fonts.sans, fontSize: 16, textAlignVertical: "top" },
  shotRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  shot: { width: 64, height: 120, borderRadius: 10, overflow: "hidden", borderWidth: 1 },
  remove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  add: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderStyle: "dashed", borderRadius: radius.field, padding: 12 },
});
