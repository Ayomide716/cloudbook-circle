import { BlurTargetView } from "expo-blur";
import { usePathname } from "expo-router";
import { TabList, TabSlot, TabTrigger, Tabs, useTabTrigger, type TabsSlotRenderOptions } from "expo-router/ui";
import { useEffect, useRef, type ComponentRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, useSharedValue } from "react-native-reanimated";
import { GlassTabBar, type TabName } from "@/components/GlassTabBar";
import { TabBarContext } from "@/components/TabBarContext";
import { useMyProfile, useUserId } from "@/lib/session";
import { useUnreadChats } from "@/lib/app-badge";
import { useGroupChatsData } from "@/lib/group-chats";
import { usePipMode } from "@/lib/pip";
import { usePro } from "@/lib/pro";
import { useTheme } from "@/theme/ThemeProvider";
import { duration } from "@/theme/tokens";

/**
 * Five places in a floating glass tab bar (Home, Reels, Create, Chats, Menu); everything else is
 * pushed on top of them. Tab to tab is a quick cross-fade, no slide.
 */
export default function TabsLayout() {
  const slim = useSharedValue(0);
  const target = useRef<ComponentRef<typeof View>>(null);
  return (
    <TabBarContext.Provider value={{ slim }}>
      <Tabs style={styles.flex}>
        <BlurTargetView ref={target} style={styles.flex}>
          <TabSlot renderFn={renderFade} detachInactiveScreens={false} />
        </BlurTargetView>
        <Bar slim={slim} target={target} />
        <TabList style={styles.hidden}>
          <TabTrigger name="home" href="/" />
          <TabTrigger name="reels" href="/reels" />
          <TabTrigger name="chats" href="/chats" />
          <TabTrigger name="menu" href="/menu" />
        </TabList>
      </Tabs>
    </TabBarContext.Provider>
  );
}

function Bar({
  slim,
  target,
}: {
  slim: ReturnType<typeof useSharedValue<number>>;
  target: React.RefObject<ComponentRef<typeof View> | null>;
}) {
  const { switchTab, getTrigger } = useTabTrigger({ name: "home" });
  const names: TabName[] = ["home", "reels", "chats", "menu"];
  const active = names.find((n) => getTrigger(n)?.isFocused) ?? "home";
  usePathname(); // re-render when the tab changes
  const me = useMyProfile().data;
  // A Pro colour goes back to clay once Pro has ended.
  const { accent, setAccent } = useTheme();
  const pro = usePro(me?.id ?? null);
  useEffect(() => {
    if (accent !== "clay" && pro.isSuccess && !pro.data) setAccent("clay");
  }, [accent, pro.isSuccess, pro.data, setAccent]);
  const uid = useUserId() ?? null;
  const unreadGroups = (useGroupChatsData(uid).data?.chats ?? []).filter((g) => g.unread > 0 && !g.muted).length;
  const unreadChats = (useUnreadChats(uid).data ?? 0) + unreadGroups;
  // In the small floating window only the video shows.
  if (usePipMode()) return null;
  return (
    <GlassTabBar
      active={active}
      slim={slim}
      blurTarget={target}
      badges={{ chats: unreadChats }}
      me={me ? { avatar: me.avatar_url, name: me.full_name } : undefined}
      onSwitch={(t) => {
        slim.value = withTiming(0, { duration: 200 });
        switchTab(t, { resetOnFocus: false });
      }}
    />
  );
}

/** Each tab stays mounted once opened, and fades in over 180 ms when chosen. */
function renderFade(descriptor: { route: { key?: string }; render: () => React.ReactNode }, { isFocused, loaded }: TabsSlotRenderOptions) {
  if (!loaded && !isFocused) return null;
  return (
    <FadeScreen key={descriptor.route.key} focused={isFocused}>
      {descriptor.render()}
    </FadeScreen>
  );
}

function FadeScreen({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: withTiming(focused ? 1 : 0, { duration: duration.fade }) }), [focused]);
  return (
    <Animated.View
      pointerEvents={focused ? "auto" : "none"}
      importantForAccessibility={focused ? "auto" : "no-hide-descendants"}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, zIndex: focused ? 1 : 0 }, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hidden: { display: "none" },
});
