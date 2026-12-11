import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeOutUp, SlideInUp } from "react-native-reanimated";
import { haptic } from "@/lib/haptics";
import { supabase } from "@/lib/supabase";
import { Icon } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { ease } from "@/theme/tokens";
import { PressableScale } from "../PressableScale";
import { Text } from "../Text";

/** "New posts": appears when someone else posts while you're reading; tap to go up and see them. */
export function NewPostsPill({ userId, top, onShow }: { userId: string; top: number; onShow: () => void }) {
  const { colors } = useTheme();
  const [count, setCount] = useState(0);
  useEffect(() => {
    const ch = supabase
      .channel("native-new-posts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, (payload) => {
        if ((payload.new as { user_id?: string }).user_id !== userId) setCount((c) => c + 1);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [userId]);
  if (!count) return null;
  return (
    <Animated.View
      entering={SlideInUp.duration(360).easing(ease.out)}
      exiting={FadeOutUp.duration(200)}
      style={[styles.wrap, { top }]}
      pointerEvents="box-none"
    >
      <PressableScale
        accessibilityRole="button"
        onPress={() => {
          haptic.tick();
          setCount(0);
          onShow();
        }}
        style={[styles.pill, { backgroundColor: colors.foreground, shadowColor: colors.shadow }]}
      >
        <Icon name="ChevronUp" size={16} color={colors.background} />
        <Text variant="chip" color={colors.background}>
          New posts
        </Text>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 3 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    transform: [{ rotate: "0deg" }],
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
