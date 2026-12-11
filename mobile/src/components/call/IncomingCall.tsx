import { BlurView } from "expo-blur";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, FadeOutUp, SlideInUp, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { useEffect } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "@/components/Avatar";
import { PressableScale } from "@/components/PressableScale";
import { Text } from "@/components/Text";
import { haptic } from "@/lib/haptics";
import type { Incoming } from "@/lib/calls/CallProvider";
import { Icon } from "@/icons/Icon";
import { ease, radius } from "@/theme/tokens";

const ACCEPT = "hsl(142, 38%, 40%)";
const DECLINE = "hsl(4, 66%, 50%)";

/** A card that slides down from the top, over whatever you're doing. */
export function IncomingCall({ call, onAccept, onDecline }: { call: Incoming; onAccept: () => void; onDecline: () => void }) {
  const insets = useSafeAreaInsets();
  // A slow breathing ring round the caller's photo.
  const pulse = useSharedValue(0);
  useEffect(() => {
    haptic.medium();
    pulse.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false);
  }, [pulse]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 0.45 }] }));

  return (
    <Animated.View
      entering={SlideInUp.duration(420).easing(ease.sheet)}
      exiting={FadeOutUp.duration(200)}
      style={[styles.wrap, { top: insets.top + 8 }]}
      accessibilityLiveRegion="assertive"
    >
      <BlurView intensity={60} tint="dark" style={styles.card}>
        <View style={styles.row}>
          <View>
            <Animated.View style={[styles.pulse, ringStyle]} />
            <Avatar uri={call.avatar} name={call.name} size={48} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="name" color="#F4EFE6" numberOfLines={1}>
              {call.name}
            </Text>
            <Text variant="second" color="hsla(40, 20%, 92%, 0.7)">
              {call.label ?? (call.isVoiceOnly ? "Voice call" : "Video call")}
            </Text>
          </View>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Decline"
            scaleTo={0.9}
            onPress={() => {
              haptic.light();
              onDecline();
            }}
            style={[styles.btn, { backgroundColor: DECLINE }]}
          >
            <Icon name="PhoneOff" size={22} color="#fff" />
          </PressableScale>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Answer"
            scaleTo={0.9}
            onPress={() => {
              haptic.success();
              onAccept();
            }}
            style={[styles.btn, { backgroundColor: ACCEPT }]}
          >
            <Icon name={call.isVoiceOnly ? "Phone" : "Video"} size={22} color="#fff" />
          </PressableScale>
        </View>
      </BlurView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 10, right: 10, zIndex: 100, elevation: 20 },
  card: { borderRadius: radius.sheet, overflow: "hidden", backgroundColor: "hsla(40, 7%, 10%, 0.72)", padding: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  pulse: { position: "absolute", width: 48, height: 48, borderRadius: 24, backgroundColor: ACCEPT },
  btn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
});
