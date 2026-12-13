import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { BackHandler, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Portal } from "./Portal";
import { GestureDetector, GestureHandlerRootView, usePanGesture } from "react-native-gesture-handler";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, radius, spring } from "@/theme/tokens";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Share of the screen the sheet takes (0 to 1), or "fit" to size it to what it holds (menus). */
  height?: number | "fit";
  /** If set, the sheet can be pulled up to this share of the screen (and rises to it when the keyboard opens). */
  expandTo?: number;
  /** With `expandTo`: rise to full when the keyboard opens (default). Off, it stays its size and sits on the keyboard. */
  riseOnKeyboard?: boolean;
  /**
   * How the sheet meets the keyboard. "lift" (default): the whole sheet sits on top of it.
   * "inset": the sheet keeps its place and height, and its bottom (a text box) rides up on the
   * keyboard while the part above shrinks, as Instagram's comments do.
   */
  keyboard?: "lift" | "inset";
  /** A title row that, with the grabber, can be dragged to move or close the sheet. */
  header?: ReactNode;
  /**
   * "modal" (default): its own window, above everything. "app": drawn in Ember's own window,
   * where the keyboard is reported reliably, for a sheet whose text box must sit on the keyboard.
   */
  window?: "modal" | "app";
  children: ReactNode;
};

/**
 * A sheet that rises from the bottom (ease.sheet) with a soft tick, and a grabber. It stretches a
 * little when pulled past its top, follows the finger down and closes when flung or dragged far
 * enough. With `expandTo` it opens part way and can be pulled up to full, like the big apps.
 */
/** The keyboard's last height, so a sheet can size itself to it before it opens. */
let lastKeyboard = 0;
const OPEN_MS = 240;
const CLOSE_MS = 180;
export const keyboardHeight = () => lastKeyboard;

export function Sheet({
  open,
  onClose,
  height = 0.72,
  expandTo,
  riseOnKeyboard = true,
  keyboard = "lift",
  header,
  window = "modal",
  children,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const fit = height === "fit";
  const fitMax = Math.round(screenH * 0.66);
  const h = fit ? screenH : Math.round(screenH * height);
  // The sheet is drawn at its full height; resting part way means it sits `rest` lower.
  const full = expandTo ? Math.max(h, Math.round(screenH * expandTo)) : h;
  const rest = full - h;
  const [mounted, setMounted] = useState(open);
  // A tall sheet starts moving first and draws what's inside a frame later, so a long list or
  // comments never hold up the slide. (A "fit" sheet needs its content to know its size.)
  const [body, setBody] = useState(open);
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => setBody(true));
    return () => cancelAnimationFrame(id);
  }, [open]);
  const y = useSharedValue(full);
  const start = useSharedValue(0);
  const scrim = useSharedValue(0);
  // The room the sheet has (smaller while the keyboard is up): it never grows past the top,
  // so its grabber and title stay in view.
  const room = useSharedValue(screenH);
  const topGap = insets.top + 8;
  // A fitted sheet measures itself once it's drawn, then rises by exactly its own height.
  const measured = useSharedValue(0);
  const rising = useSharedValue(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      y.value = full;
      // Quick on mid-range phones: about a quarter of a second up, less down.
      if (fit && mounted && measured.value > 0) y.value = withTiming(0, { duration: OPEN_MS, easing: ease.sheet });
      else if (fit) rising.value = true;
      else y.value = withTiming(rest, { duration: OPEN_MS, easing: ease.sheet });
      scrim.value = withTiming(1, { duration: 180 });
    } else if (mounted) {
      scrim.value = withTiming(0, { duration: 160 });
      y.value = withTiming(fit ? measured.value + 60 : full, { duration: CLOSE_MS, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) {
          scheduleOnRN(setMounted, false);
          scheduleOnRN(setBody, false);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The keyboard, tracked here: the sheet is a Modal drawn edge to edge, where Android doesn't
  // resize the window for the keyboard, so a KeyboardAvoidingView left the text box under it.
  const kb = useSharedValue(0);
  const area = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (!open) return;
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => {
      lastKeyboard = e.endCoordinates.height;
      const apply = (overlap: number) => {
        kb.value = withTiming(overlap, { duration: ios ? e.duration || 250 : 160 });
        if (keyboard === "lift") room.value = screenH - overlap;
      };
      // How much of the sheet's area the keyboard covers: all of its height on an edge-to-edge
      // window, none where the phone already made the window smaller.
      const node = area.current;
      if (!node) return apply(e.endCoordinates.height);
      node.measureInWindow((_x, y, _w, h) => apply(Math.max(0, Math.min(e.endCoordinates.height, y + h - e.endCoordinates.screenY))));
    });
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", (e) => {
      kb.value = withTiming(0, { duration: ios ? e?.duration || 250 : 160 });
      room.value = screenH;
    });
    return () => {
      show.remove();
      hide.remove();
      kb.value = 0;
      room.value = screenH;
    };
  }, [open, kb, room, screenH, keyboard]);

  // Typing: rise to full so the field and the latest comments stay in view.
  useEffect(() => {
    if (!open || !rest || !riseOnKeyboard || keyboard === "inset") return;
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      y.value = withSpring(0, spring.soft);
    });
    return () => sub.remove();
  }, [open, rest, riseOnKeyboard, keyboard, y]);

  const pan = usePanGesture({
    runOnJS: false,
    activeOffsetY: [-6, 6],
    onBegin: () => {
      "worklet";
      start.value = y.value;
    },
    onUpdate: (e) => {
      "worklet";
      const next = start.value + e.translationY;
      // Past the top it stretches with resistance; otherwise it follows the finger.
      y.value = next < 0 ? -Math.sqrt(-next) * 3 : next;
    },
    onDeactivate: (e) => {
      "worklet";
      const at = y.value;
      const size = fit ? measured.value : h;
      if (at > rest + size * 0.28 || (e.velocityY > 900 && at > rest - 8)) {
        scheduleOnRN(onClose);
        return;
      }
      const target = rest && (e.velocityY < -500 || at < rest / 2) ? 0 : rest;
      if (rest && e.velocityY > 500 && start.value === 0) {
        y.value = withSpring(rest, spring.soft);
      } else {
        y.value = withSpring(target, spring.soft);
      }
    },
  });

  // Between resting and full, the sheet grows (so its bottom, often a text field, stays on
  // screen); below resting it slides down; above full it stretches.
  const sheet = useAnimatedStyle(() => {
    const v = y.value;
    // A long menu stops at about two thirds of the screen and scrolls inside.
    if (fit) return { maxHeight: Math.min(room.value - topGap, fitMax) + 40, transform: [{ translateY: v }] };
    const grown = full - Math.min(rest, Math.max(0, v));
    return {
      height: Math.min(grown, room.value - topGap) + 40,
      transform: [{ translateY: v > rest ? v - rest : v < 0 ? v : 0 }],
    };
  });
  const back = useAnimatedStyle(() => ({ opacity: scrim.value }));
  // "lift": everything sits on the keyboard. "inset": the sheet stays put and its own bottom
  // padding grows by the keyboard, so the text box rides on top of it.
  const lift = useAnimatedStyle(() => ({ paddingBottom: keyboard === "lift" ? kb.value : 0 }));
  const bottomPad = 40 + insets.bottom + (fit ? 10 : 0);
  const pad = useAnimatedStyle(() => ({
    paddingBottom: keyboard === "inset" ? 40 + Math.max(insets.bottom, kb.value) : bottomPad,
  }));

  // In the app's window, Back closes the sheet (a Modal gets that from onRequestClose).
  useEffect(() => {
    if (!open || window !== "app") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, window, onClose]);

  if (!mounted) return null;
  const Wrap = window === "app" ? AppWindow : ModalWindow;
  return (
    <Wrap onClose={onClose}>
      {/* On Android a Modal is its own window, outside the app's gesture root: without this the
          drag-down never fired and a sheet only closed with a tap outside it. */}
      <GestureHandlerRootView style={styles.flexFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }, back]}>
          <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>
        <Animated.View ref={area} style={[styles.bottom, lift]} pointerEvents="box-none">
          <Animated.View
            style={[
              styles.sheet,
              pad,
              {
                marginBottom: -40,
                backgroundColor: colors.popover,
                borderColor: colors.border,
              },
              sheet,
            ]}
            onLayout={
              fit
                ? (e) => {
                    measured.value = e.nativeEvent.layout.height - 40;
                    if (rising.value) {
                      rising.value = false;
                      y.value = measured.value;
                      y.value = withTiming(0, { duration: OPEN_MS, easing: ease.sheet });
                    }
                  }
                : undefined
            }
          >
            <GestureDetector gesture={pan}>
              <View>
                <View style={styles.grabZone} accessibilityRole="adjustable" accessibilityLabel="Drag to close">
                  <View style={[styles.grabber, { backgroundColor: colors.input }]} />
                </View>
                {header}
              </View>
            </GestureDetector>
            {fit ? (
              <ScrollView
                style={styles.fitScroll}
                bounces={false}
                overScrollMode="never"
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                {children}
              </ScrollView>
            ) : body ? (
              children
            ) : null}
          </Animated.View>
        </Animated.View>
      </GestureHandlerRootView>
    </Wrap>
  );
}

function ModalWindow({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {children}
    </Modal>
  );
}

function AppWindow({ children }: { onClose: () => void; children: ReactNode }) {
  return <Portal>{children}</Portal>;
}

const styles = StyleSheet.create({
  bottom: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  flexFill: { flex: 1 },
  fitScroll: { flexGrow: 0, flexShrink: 1 },
  grabZone: { height: 34, alignItems: "center", justifyContent: "center" },
  grabber: { width: 38, height: 5, borderRadius: 3 },
});
