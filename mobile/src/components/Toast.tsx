import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { SlideInUp, SlideOutUp, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "@/lib/haptics";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, spring } from "@/theme/tokens";
import { Text } from "./Text";

type Tone = "default" | "success" | "error";
type ToastItem = { id: number; text: string; tone: Tone };
type ToastApi = { show: (text: string, tone?: Tone) => void };

const ToastContext = createContext<ToastApi>({ show: () => {} });

/** One-line toasts that slide down from the top and can be swiped away. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const hide = useCallback(() => setItem(null), []);
  const show = useCallback(
    (text: string, tone: Tone = "default") => {
      if (tone === "error") haptic.error();
      setItem({ id: ++seq.current, text, tone });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(hide, 2800);
    },
    [hide]
  );
  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      {item && <ToastView key={item.id} item={item} onDismiss={hide} />}
    </ToastContext.Provider>
  );
}

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const pan = usePanGesture({
    runOnJS: true,
    onUpdate: (e) => {
      y.value = Math.min(0, e.translationY);
    },
    onDeactivate: (e) => {
      if (e.translationY < -24 || e.velocityY < -400) onDismiss();
      else y.value = withSpring(0, spring.snappy);
    },
  });
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { paddingTop: insets.top + 8 }]}>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessibilityRole="alert"
          entering={SlideInUp.duration(360).easing(ease.out)}
          exiting={SlideOutUp.duration(240)}
          style={[styles.toast, { backgroundColor: colors.foreground, shadowColor: colors.shadow }, anim]}
        >
          {item.tone !== "default" && (
            <Icon
              name={item.tone === "success" ? "CheckCircle" : "AlertCircle"}
              size={18}
              color={item.tone === "error" ? colors.destructive : colors.background}
              solid
            />
          )}
          <Text variant="body" color={colors.background} numberOfLines={1} style={styles.text}>
            {item.text}
          </Text>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  toast: {
    alignSelf: "center",
    maxWidth: "92%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    height: 44,
    borderRadius: radius.round,
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  text: { flexShrink: 1 },
});
