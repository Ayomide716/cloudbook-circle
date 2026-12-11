import { BlurView } from "expo-blur";
import { useEffect, useState, type ComponentRef, type RefObject } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { haptic } from "@/lib/haptics";
import { emitTabReselect } from "@/lib/tab-events";
import { Icon, type SolarName } from "@/icons/Icon";
import { useTheme } from "@/theme/ThemeProvider";
import { fonts, palette, spring } from "@/theme/tokens";
import { PressableScale } from "./PressableScale";
import { TAB_BAR_GAP, TAB_BAR_HEIGHT, TAB_BAR_SLIM_HEIGHT } from "./TabBarContext";
import { Text } from "./Text";
import { CreateMenu } from "./CreateMenu";

export type TabName = "home" | "reels" | "chats" | "menu";

/** The five columns: Create sits in the middle and never takes the highlight. */
const COLUMNS: (TabName | "create")[] = ["home", "reels", "create", "chats", "menu"];
const TABS: Record<TabName, { label: string; icon: SolarName }> = {
  home: { label: "Home", icon: "Home" },
  reels: { label: "Reels", icon: "Film" },
  chats: { label: "Chats", icon: "MessageCircle" },
  menu: { label: "Menu", icon: "User" },
};

type Props = {
  active: TabName;
  onSwitch: (tab: TabName) => void;
  slim: SharedValue<number>;
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  badges?: Partial<Record<TabName, number>>;
};

const landing = (at: number) => {
  "worklet";
  const c = Math.round(at);
  return c === 2 ? (at < 2 ? 1 : 3) : c;
};

/**
 * The tab bar: a frosted glass pill floating 12 px above the gesture bar, with a softer pill
 * that glides to the open tab. Drag along the bar to move the highlight, with
 * a tick at each tab passed; tapping the open tab scrolls its page to the top. Scrolling down
 * slims it (labels tuck away). Over Reels it turns dark glass.
 */
const ROW_PAD = 6;
// A soft, settled glide: no wobble, and slow enough to see it travel.
const GLIDE = { stiffness: 260, damping: 30, mass: 1 };

export function GlassTabBar({ active, onSwitch, slim, blurTarget, badges = {} }: Props) {
  const theme = useTheme();
  const dark = active === "reels" || theme.scheme === "dark";
  const colors = dark ? palette.dark : palette.light;
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const fullW = Math.min(screenW - 24, 440);
  const slimW = Math.min(fullW, 300);
  const [menuOpen, setMenuOpen] = useState(false);

  const activeCol = COLUMNS.indexOf(active);
  // The bar's inner row: its width less the 1 px border and the 6 px padding on each side. Every
  // tab is an equal fifth of it, so the highlight is worked out from the same animated width the
  // bar uses, and stays centred on its tab while the bar slims or the screen changes size.
  const inner = useDerivedValue(() => interpolate(slim.value, [0, 1], [fullW, slimW]) - 2 - ROW_PAD * 2, [fullW, slimW]);
  // Where the highlight is, in columns (0 to 4). It lives on the UI thread: a tap starts the glide
  // at once, before the new screen renders, and a drag moves it with the finger frame by frame.
  const x = useSharedValue(activeCol);
  const dragging = useSharedValue(0);
  const startX = useSharedValue(0);
  const over = useSharedValue(activeCol);

  // The tab can also change from elsewhere (a link, the back button): glide there too.
  useEffect(() => {
    if (!dragging.value) x.value = withSpring(activeCol, GLIDE);
    over.value = activeCol;
  }, [activeCol, dragging, x, over]);

  const switchTo = (col: number) => {
    const target = COLUMNS[col] as TabName;
    if (target !== active) onSwitch(target);
  };

  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      cancelAnimation(x);
      startX.value = x.value;
      dragging.value = 1;
    },
    onUpdate: (e) => {
      const cell = inner.value / 5;
      x.value = Math.min(4, Math.max(0, startX.value + e.translationX / cell));
      const land = landing(x.value);
      if (land !== over.value) {
        over.value = land;
        scheduleOnRN(haptic.tick);
      }
    },
    onDeactivate: (e) => {
      const cell = inner.value / 5;
      // A flick carries it a little further, as a thrown thing would.
      const land = landing(Math.min(4, Math.max(0, x.value + (e.velocityX / cell) * 0.12)));
      dragging.value = 0;
      x.value = withSpring(land, { ...GLIDE, velocity: e.velocityX / cell });
      scheduleOnRN(switchTo, land);
    },
  });

  const bar = useAnimatedStyle(() => ({
    width: interpolate(slim.value, [0, 1], [fullW, slimW]),
    height: interpolate(slim.value, [0, 1], [TAB_BAR_HEIGHT, TAB_BAR_SLIM_HEIGHT]),
  }));
  const pill = useAnimatedStyle(() => {
    const cell = inner.value / 5;
    // Clamped, so a spring's overshoot never carries it past the first or last tab.
    const at = Math.min(4, Math.max(0, x.value));
    return {
      width: cell,
      transform: [{ translateX: ROW_PAD + at * cell }, { scale: withSpring(dragging.value ? 1.06 : 1, spring.snappy) }],
    };
  });
  const label = useAnimatedStyle(() => ({
    opacity: 1 - slim.value,
    height: interpolate(slim.value, [0, 1], [12, 0]),
    marginTop: interpolate(slim.value, [0, 1], [3, 0]),
  }));
  const dot = useAnimatedStyle(() => {
    const s = interpolate(slim.value, [0, 1], [34, 30]);
    return { width: s, height: s };
  });

  const press = (tab: TabName) => {
    haptic.tick();
    if (tab === active) return emitTabReselect(tab);
    const col = COLUMNS.indexOf(tab);
    over.value = col;
    x.value = withSpring(col, GLIDE);
    onSwitch(tab);
  };

  return (
    <>
      <CreateMenu open={menuOpen} onClose={() => setMenuOpen(false)} bottom={insets.bottom + TAB_BAR_GAP + TAB_BAR_HEIGHT + 10} />
      <View pointerEvents="box-none" style={[styles.dock, { bottom: insets.bottom + TAB_BAR_GAP }]}>
        <Animated.View
          accessibilityRole="tablist"
          style={[styles.bar, { borderColor: colors.glassBorder, shadowColor: colors.shadow }, bar]}
        >
          <BlurView
            intensity={dark ? 40 : 50}
            tint={dark ? "dark" : "light"}
            blurMethod="dimezisBlurViewSdk31Plus"
            blurTarget={blurTarget}
            style={StyleSheet.absoluteFill}
          />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.glass }]} />
          {/* A soft highlight along the top edge, like light on glass. */}
          <View style={[styles.edge, { backgroundColor: colors.glassPillEdge }]} />
          <GestureDetector gesture={pan}>
            <View style={styles.row}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.pill,
                  {
                    backgroundColor: colors.glassPill,
                    borderColor: colors.glassPillEdge,
                  },
                  pill,
                ]}
              />
              {COLUMNS.map((col) => {
                if (col === "create") {
                  return (
                    <View key={col} style={styles.cell}>
                      <PressableScale
                        accessibilityRole="button"
                        accessibilityLabel="Create"
                        scaleTo={0.9}
                        hitSlop={6}
                        onPress={() => {
                          haptic.tick();
                          setMenuOpen((o) => !o);
                        }}
                      >
                        <Animated.View
                          style={[
                            styles.createDot,
                            {
                              backgroundColor: colors.foreground,
                              shadowColor: colors.shadow,
                            },
                            dot,
                          ]}
                        >
                          <Icon name="Plus" size={18} color={colors.background} />
                        </Animated.View>
                      </PressableScale>
                    </View>
                  );
                }
                const on = col === active;
                const t = TABS[col];
                const tint = on ? colors.foreground : colors.mutedForeground;
                const badge = badges[col] ?? 0;
                return (
                  <PressableScale
                    key={col}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={badge > 0 ? `${t.label}, ${badge} new` : t.label}
                    scaleTo={0.9}
                    onPress={() => press(col)}
                    style={styles.cell}
                  >
                    <View>
                      <Icon name={t.icon} size={22} color={tint} solid={on} />
                      {badge > 0 && (
                        <View
                          style={[
                            styles.badge,
                            {
                              backgroundColor: colors.badge,
                              borderColor: colors.glass,
                            },
                          ]}
                        >
                          <Text style={styles.badgeText} color="#fff">
                            {badge > 9 ? "9+" : badge}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Animated.View style={[styles.labelBox, label]}>
                      <Text
                        style={[
                          styles.label,
                          {
                            fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium,
                          },
                        ]}
                        color={tint}
                      >
                        {t.label}
                      </Text>
                    </Animated.View>
                  </PressableScale>
                );
              })}
            </View>
          </GestureDetector>
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  dock: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bar: {
    borderRadius: 999,
    borderWidth: 1,
    overflow: "hidden",
    ...Platform.select({
      ios: {
        shadowOpacity: 0.22,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 12 },
      },
      default: {},
    }),
  },
  edge: {
    position: "absolute",
    top: 0,
    left: 24,
    right: 24,
    height: StyleSheet.hairlineWidth,
  },
  row: { flex: 1, flexDirection: "row", paddingHorizontal: ROW_PAD },
  pill: {
    position: "absolute",
    top: 5,
    bottom: 5,
    left: 0,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cell: { flex: 1, alignItems: "center", justifyContent: "center" },
  createDot: {
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    ...Platform.select({
      ios: {
        shadowOpacity: 0.35,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
      },
      default: {},
    }),
  },
  labelBox: { overflow: "hidden", justifyContent: "flex-start" },
  label: { fontSize: 10, lineHeight: 12, letterSpacing: 0.1 },
  badge: {
    position: "absolute",
    top: -6,
    left: 13,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontFamily: "Figtree-SemiBold", fontSize: 10, lineHeight: 12 },
});
