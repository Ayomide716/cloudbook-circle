import { BlurView } from "expo-blur";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import { useSystemBars } from "@/lib/system-bars";
import { Icon } from "@/icons/Icon";
import { fonts, spring } from "@/theme/tokens";

type Feed = "foryou" | "friends";

/**
 * Reels draws under the status bar on black and hides it, so the video owns the whole screen.
 * The videos themselves come in stage 4; the frosted For you / Friends pill is here already.
 */
export default function Reels() {
  const insets = useSafeAreaInsets();
  const [feed, setFeed] = useState<Feed>("foryou");
  useSystemBars({ icons: "light", hideStatusBar: true });
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(feed === "foryou" ? 0 : 84, spring.snappy) }] }), [feed]);
  return (
    <View style={styles.root}>
      <View style={styles.center}>
        <Icon name="Film" size={30} color="rgba(255,255,255,0.55)" />
        <Text variant="second" color="rgba(255,255,255,0.6)" style={{ marginTop: 10 }}>
          Reels play here from stage 4
        </Text>
      </View>
      <View style={[styles.switchWrap, { top: insets.top + 10 }]}>
        <View style={styles.switch}>
          <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(20,18,15,0.35)" }]} />
          <Animated.View style={[styles.pill, pill]} />
          {(["foryou", "friends"] as Feed[]).map((f) => (
            <PressableScale
              key={f}
              accessibilityRole="tab"
              accessibilityState={{ selected: feed === f }}
              scaleTo={0.95}
              style={styles.seg}
              onPress={() => {
                if (feed === f) return;
                haptic.tick();
                setFeed(f);
              }}
            >
              <Text
                style={{ fontFamily: feed === f ? fonts.sansSemiBold : fonts.sansMedium, fontSize: 14 }}
                color={feed === f ? "#fff" : "rgba(255,255,255,0.7)"}
              >
                {f === "foryou" ? "For you" : "Friends"}
              </Text>
            </PressableScale>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  switchWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  switch: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 999,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  pill: { position: "absolute", top: 4, left: 4, width: 84, bottom: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)" },
  seg: { width: 84, height: 32, alignItems: "center", justifyContent: "center" },
});
