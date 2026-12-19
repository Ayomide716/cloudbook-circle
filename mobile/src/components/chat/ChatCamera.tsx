/**
 * Ember's own camera for chats, as on WhatsApp: tap the button for a photo, or switch to Video
 * and tap to start and stop. What you take opens straight in the preview (MediaEditor), with no
 * Retry or OK step from the phone's camera app.
 */
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType, type FlashMode } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, Modal, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";
import type { AttachItem } from "./AttachPicker";

const MAX_SECONDS = 180;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function ChatCamera({ open, onClose, onTaken }: { open: boolean; onClose: () => void; onTaken: (item: AttachItem) => void }) {
  return (
    <Modal visible={open} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {open && <Camera onClose={onClose} onTaken={onTaken} />}
    </Modal>
  );
}

function Camera({ onClose, onTaken }: { onClose: () => void; onTaken: (item: AttachItem) => void }) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const cam = useRef<CameraView>(null);
  const [camPerm, askCam] = useCameraPermissions();
  const [micPerm, askMic] = useMicrophonePermissions();
  const [mode, setMode] = useState<"picture" | "video">("picture");
  const [facing, setFacing] = useState<CameraType>("back");
  const [flash, setFlash] = useState<FlashMode>("off");
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (camPerm && !camPerm.granted && camPerm.canAskAgain) askCam();
  }, [camPerm, askCam]);
  useEffect(() => {
    if (!recording) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  const photo = async () => {
    if (!cam.current || busy) return;
    setBusy(true);
    try {
      const p = await cam.current.takePictureAsync({ quality: 0.9, skipProcessing: false });
      if (p?.uri) onTaken({ key: `cam-${Date.now()}`, uri: p.uri, width: p.width, height: p.height, video: false, duration: 0, mime: "image/jpeg" });
    } catch {
      toast.show("Couldn't take the photo. Try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  const video = async () => {
    if (!cam.current) return;
    if (recording) {
      cam.current.stopRecording();
      return;
    }
    if (!micPerm?.granted) {
      const r = await askMic();
      if (!r.granted) return toast.show("Ember needs the microphone to record video with sound.");
    }
    setRecording(true);
    try {
      const v = await cam.current.recordAsync({ maxDuration: MAX_SECONDS });
      if (v?.uri) onTaken({ key: `cam-${Date.now()}`, uri: v.uri, width: 0, height: 0, video: true, duration: 0, mime: "video/mp4" });
    } catch {
      toast.show("Couldn't record the video. Try again.", "error");
    } finally {
      setRecording(false);
    }
  };

  if (camPerm && !camPerm.granted) {
    return (
      <View style={[styles.root, styles.center, { paddingTop: insets.top }]}>
        <Text color="#fff" style={{ textAlign: "center", marginBottom: 16 }}>
          Ember needs the camera to take photos and videos for your chats.
        </Text>
        {camPerm.canAskAgain ? (
          <Button label="Allow the camera" onPress={() => askCam()} />
        ) : (
          <Button label="Open settings" onPress={() => Linking.openSettings()} />
        )}
        <View style={{ height: 12 }} />
        <Button label="Not now" variant="outline" onPress={onClose} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <CameraView
        ref={cam}
        style={StyleSheet.absoluteFill}
        facing={facing}
        flash={flash}
        mode={mode}
        videoQuality="720p"
        onCameraReady={() => setReady(true)}
      />
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <IconButton icon="X" label="Close the camera" variant="glass" onPress={onClose} />
        {recording ? (
          <View style={styles.timer}>
            <View style={styles.dot} />
            <Text color="#fff" style={styles.timerText}>
              {clock(seconds)}
            </Text>
          </View>
        ) : (
          <IconButton
            icon={flash === "on" ? "Flame" : "Sun"}
            label={flash === "on" ? "Flash on" : "Flash off"}
            variant="glass"
            onPress={() => setFlash((f) => (f === "on" ? "off" : "on"))}
          />
        )}
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 18 }]}>
        <View style={styles.controls}>
          <View style={{ width: 48 }} />
          <PressableScale
            scaleTo={0.9}
            accessibilityRole="button"
            accessibilityLabel={mode === "picture" ? "Take a photo" : recording ? "Stop recording" : "Start recording"}
            disabled={!ready}
            onPress={mode === "picture" ? photo : video}
            style={[styles.shutter, mode === "video" && { borderColor: "#fff" }]}
          >
            <View style={[styles.shutterInner, mode === "video" && styles.shutterVideo, recording && styles.shutterStop]} />
          </PressableScale>
          <IconButton
            icon="SwitchCamera"
            label="Switch camera"
            variant="glass"
            onPress={() => !recording && setFacing((f) => (f === "back" ? "front" : "back"))}
          />
        </View>
        {!recording && (
          <View style={styles.modes}>
            {(["video", "picture"] as const).map((m) => (
              <Text
                key={m}
                onPress={() => setMode(m)}
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === m }}
                style={[styles.mode, mode === m && styles.modeOn]}
                color="#fff"
              >
                {m === "video" ? "Video" : "Photo"}
              </Text>
            ))}
          </View>
        )}
        {!ready && <Icon name="Camera" size={1} color="transparent" />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { alignItems: "center", justifyContent: "center", padding: 28 },
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14 },
  timer: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 16, paddingHorizontal: 12, height: 32 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: "#F0524A" },
  timerText: { fontFamily: fonts.sansSemiBold, fontSize: 15 },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", gap: 16 },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", paddingHorizontal: 32 },
  shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: "rgba(255,255,255,0.9)", alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: "#fff" },
  shutterVideo: { backgroundColor: "#F0524A" },
  shutterStop: { width: 30, height: 30, borderRadius: 7 },
  modes: { flexDirection: "row", gap: 22 },
  mode: { fontFamily: fonts.sansSemiBold, fontSize: 15, opacity: 0.6, paddingVertical: 6, paddingHorizontal: 10 },
  modeOn: { opacity: 1, backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 14, overflow: "hidden" },
});
