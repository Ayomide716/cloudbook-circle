/**
 * Your Ember code and a scanner: friends scan your code (in Ember, or with any phone camera,
 * which opens your profile) to add you. Scanning someone's code opens their profile.
 */
import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Share, StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { PressableScale } from "@/components/PressableScale";
import { QrCode } from "@/components/QrCode";
import { Text } from "@/components/Text";
import { useToast } from "@/components/Toast";
import { haptic } from "@/lib/haptics";
import { WEB_URL } from "@/lib/links";
import { useMyProfile } from "@/lib/session";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { fonts } from "@/theme/tokens";

const INK = "#F4EFE6";
const PROFILE = /^https:\/\/ayo-chat-xi\.vercel\.app\/profile\/([0-9a-f-]{36})\/?$/i;

export default function Qr() {
  useSystemBars({ icons: "light" });
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<"mine" | "scan">(params.tab === "scan" ? "scan" : "mine");
  const me = useMyProfile().data;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [perm, ask] = useCameraPermissions();
  const done = useRef(false);
  const toast = useToast();
  const link = me ? `${WEB_URL}/profile/${me.id}` : "";

  const scanned = (data: string) => {
    if (done.current) return;
    const m = data.trim().match(PROFILE);
    if (!m) {
      done.current = true;
      toast.show("That isn't an Ember code.", "error");
      setTimeout(() => (done.current = false), 2000);
      return;
    }
    done.current = true;
    haptic.success();
    router.replace({ pathname: "/profile/[id]", params: { id: m[1] } });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <PressableScale accessibilityLabel="Close" hitSlop={12} onPress={() => router.back()}>
          <Icon name="X" size={24} color={INK} />
        </PressableScale>
        <View style={styles.tabs}>
          {(["mine", "scan"] as const).map((t) => (
            <PressableScale
              key={t}
              onPress={() => {
                haptic.select();
                setTab(t);
              }}
              style={[styles.tab, tab === t && styles.tabOn]}
            >
              <Text style={[styles.tabText, tab === t && { color: "#1B1A17" }]}>{t === "mine" ? "My code" : "Scan"}</Text>
            </PressableScale>
          ))}
        </View>
        <View style={{ width: 24 }} />
      </View>

      {tab === "mine" ? (
        <Animated.View entering={FadeIn.duration(250)} style={styles.center}>
          <View style={styles.card}>
            <View style={styles.avatar}>
              <Avatar uri={me?.avatar_url} name={me?.full_name} size={64} />
            </View>
            <Text style={styles.name} color="#1B1A17" numberOfLines={1}>
              {me?.full_name ?? "You"}
            </Text>
            {!!link && <QrCode value={link} size={Math.min(260, width - 120)} />}
            <Text variant="second" color="#6B645B" style={{ textAlign: "center" }}>
              Friends can scan this in Ember, or with their phone's camera, to add you.
            </Text>
          </View>
          <View style={{ width: 240, marginTop: 20 }}>
            <Button label="Share my profile link" icon="Share2" variant="soft" full onPress={() => link && Share.share({ message: `Add me on Ember: ${link}` }).catch(() => {})} />
          </View>
        </Animated.View>
      ) : !perm?.granted ? (
        <View style={styles.center}>
          <Icon name="Camera" size={40} color={INK} />
          <Text style={[styles.tabText, { fontSize: 16, marginVertical: 12, textAlign: "center" }]}>Ember needs the camera to scan a code.</Text>
          <Button label="Allow camera" onPress={() => ask()} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={(e) => scanned(e.data)}
          />
          <View pointerEvents="none" style={styles.center}>
            <View style={[styles.frame, { width: width * 0.66, height: width * 0.66 }]} />
            <Text style={[styles.tabText, { marginTop: 18, fontSize: 15 }]}>Point at someone's Ember code</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#141210" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 56, zIndex: 2 },
  tabs: { flexDirection: "row", gap: 6, backgroundColor: "rgba(255,255,255,0.12)", padding: 4, borderRadius: 20 },
  tab: { paddingHorizontal: 16, height: 32, borderRadius: 16, justifyContent: "center" },
  tabOn: { backgroundColor: INK },
  tabText: { fontFamily: fonts.sansSemiBold, fontSize: 14, color: INK },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  card: { backgroundColor: "#FBF6EE", borderRadius: 28, padding: 24, paddingTop: 44, alignItems: "center", gap: 14, width: "100%", maxWidth: 340 },
  avatar: { position: "absolute", top: -32, borderRadius: 40, borderWidth: 4, borderColor: "#FBF6EE" },
  name: { fontFamily: fonts.serif, fontSize: 24 },
  frame: { borderWidth: 3, borderColor: INK, borderRadius: 28 },
});
