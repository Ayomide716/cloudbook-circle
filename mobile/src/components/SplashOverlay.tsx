import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useTheme } from "@/theme/ThemeProvider";
import { ease, fonts, launch } from "@/theme/tokens";

const LETTERS = "ember".split("");
const SIZE = 60;

/**
 * The launch: the system splash is plain paper (no big "e"), and the moment the app is up,
 * "ember." rises in letter by letter and the clay full stop settles, as in the web app. It stays
 * for the animation (about 0.85 s) and then fades into the app.
 */
export function SplashOverlay() {
  const { scheme } = useTheme();
  const reduce = useReducedMotion();
  const [gone, setGone] = useState(false);
  const out = useSharedValue(0);

  useEffect(() => {
    // Lift the plain system launch screen now (same colour), so the animation is seen from the start.
    SplashScreen.hide();
    const t = setTimeout(() => {
      out.value = withTiming(1, { duration: 280, easing: ease.rise }, (done) => {
        if (done) scheduleOnRN(setGone, true);
      });
    }, 850);
    return () => clearTimeout(t);
  }, [out]);

  const wrap = useAnimatedStyle(() => ({
    opacity: 1 - out.value,
    transform: [{ scale: reduce ? 1 : 1 + out.value * 0.03 }],
  }));

  if (gone) return null;
  const ink = launch.ink[scheme];
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: launch[scheme] }, wrap]}>
      <View style={styles.word}>
        {LETTERS.map((c, i) => (
          <Letter key={i} char={c} delay={60 + i * 45} color={ink} still={reduce} />
        ))}
        <Dot color={launch.dot[scheme]} still={reduce} />
      </View>
    </Animated.View>
  );
}

function Letter({ char, delay, color, still }: { char: string; delay: number; color: string; still: boolean }) {
  const p = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) p.value = withDelay(delay, withTiming(1, { duration: 500, easing: ease.rise }));
  }, [delay, still, p]);
  const s = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * SIZE * 1.15 }] }));
  return <Animated.Text style={[styles.letter, { color }, s]}>{char}</Animated.Text>;
}

function Dot({ color, still }: { color: string; still: boolean }) {
  const p = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) p.value = withDelay(380, withTiming(1, { duration: 420, easing: ease.pop }));
  }, [still, p]);
  const s = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 1.5), transform: [{ scale: 0.3 + p.value * 0.7 }] }));
  return <Animated.Text style={[styles.letter, { color }, s]}>.</Animated.Text>;
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", zIndex: 1000 },
  word: { flexDirection: "row", overflow: "hidden", paddingBottom: SIZE * 0.08 },
  letter: { fontFamily: fonts.serif, fontSize: SIZE, lineHeight: SIZE * 1.15, letterSpacing: -0.02 * SIZE },
});
