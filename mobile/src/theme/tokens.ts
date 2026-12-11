/**
 * Ember's design tokens, taken from the live web app (src/index.css) and the Ember blueprint.
 * Screens never hard-code a colour, size or timing: they read these.
 */
import { Easing } from "react-native-reanimated";

export type Scheme = "light" | "dark";

const light = {
  background: "hsl(40, 34%, 95%)", // warm paper
  foreground: "hsl(40, 10%, 12%)", // ink
  card: "hsl(40, 34%, 95%)",
  popover: "hsl(40, 43%, 98%)",
  primary: "hsl(15, 52%, 43%)", // clay #B5593A
  primaryForeground: "hsl(40, 43%, 98%)",
  brand: "hsl(15, 55%, 50%)",
  secondary: "hsl(38, 25%, 91%)",
  accent: "hsl(39, 28%, 89%)",
  mutedForeground: "hsl(38, 8%, 39%)",
  border: "hsl(40, 24%, 85%)",
  input: "hsl(39, 19%, 80%)",
  destructive: "hsl(4, 66%, 46%)",
  badge: "hsl(0, 72%, 50%)",
  chatSurface: "hsl(39, 28%, 90%)",
  chatSent: "hsl(40, 10%, 17%)",
  online: "hsl(142, 40%, 36%)",
  skeleton: "hsla(40, 10%, 12%, 0.07)",
  scrim: "hsla(40, 10%, 8%, 0.32)",
  // The floating tab bar's glass.
  glass: "hsla(40, 34%, 95%, 0.62)",
  glassBorder: "hsla(0, 0%, 100%, 0.55)",
  glassPill: "hsla(28, 24%, 28%, 0.08)", // a warm smoke, never cool
  glassPillEdge: "hsla(0, 0%, 100%, 0.5)",
  shadow: "hsl(25, 30%, 20%)",
};

export type Colors = typeof light;

const dark: Colors = {
  background: "hsl(40, 7%, 10%)",
  foreground: "hsl(39, 28%, 90%)",
  card: "hsl(40, 7%, 10%)",
  popover: "hsl(40, 6%, 13%)",
  primary: "hsl(16, 55%, 62%)",
  primaryForeground: "hsl(40, 10%, 10%)",
  brand: "hsl(16, 55%, 62%)",
  secondary: "hsl(40, 6%, 15%)",
  accent: "hsl(40, 6%, 18%)",
  mutedForeground: "hsl(38, 9%, 64%)",
  border: "hsl(40, 6%, 20%)",
  input: "hsl(40, 6%, 26%)",
  destructive: "hsl(4, 70%, 60%)",
  badge: "hsl(0, 72%, 50%)",
  chatSurface: "hsl(40, 6%, 16%)",
  chatSent: "hsl(39, 12%, 26%)",
  online: "hsl(142, 40%, 52%)",
  skeleton: "hsla(0, 0%, 100%, 0.07)",
  scrim: "hsla(0, 0%, 0%, 0.5)",
  glass: "hsla(40, 7%, 10%, 0.58)",
  glassBorder: "hsla(0, 0%, 100%, 0.10)",
  glassPill: "hsla(38, 30%, 92%, 0.13)",
  glassPillEdge: "hsla(38, 30%, 92%, 0.14)",
  shadow: "hsl(0, 0%, 0%)",
};

export const palette: Record<Scheme, Colors> = { light, dark };

/** The launch screen's colours (also in app.json's splash config). */
export const launch = {
  light: "#F6F3ED",
  dark: "#1B1A17",
  ink: { light: "#22201C", dark: "#EDE8DF" },
  dot: { light: "#B5593A", dark: "#D4866A" },
};

/** Figtree for the interface, Newsreader for titles, quotes and big numbers. One file per weight. */
export const fonts = {
  sans: "Figtree-Regular",
  sansMedium: "Figtree-Medium",
  sansSemiBold: "Figtree-SemiBold",
  sansBold: "Figtree-Bold",
  serif: "Newsreader-Medium",
  serifItalic: "Newsreader-MediumItalic",
};

export const type = {
  pageTitle: {
    fontFamily: fonts.serif,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.3,
  },
  sectionTitle: {
    fontFamily: fonts.serif,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.1,
  },
  quote: { fontFamily: fonts.serif, fontSize: 26, lineHeight: 32 },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22 },
  name: { fontFamily: fonts.sansSemiBold, fontSize: 15, lineHeight: 20 },
  button: { fontFamily: fonts.sansSemiBold, fontSize: 15, lineHeight: 20 },
  second: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 18 },
  chip: { fontFamily: fonts.sansSemiBold, fontSize: 13, lineHeight: 17 },
  label: {
    fontFamily: fonts.sansMedium,
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.1,
  },
} as const;

export type TypeVariant = keyof typeof type;

/** A 4 px grid. */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  page: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  cardGap: 10,
  cardPad: 16,
};

export const radius = { field: 12, card: 16, sheet: 22, tile: 22, round: 999 };

/** Touch targets are at least this big. */
export const hit = 44;

/** Springs run on the UI thread (Reanimated); every one in the app is one of these. */
export const spring = {
  soft: { stiffness: 300, damping: 25, mass: 1 },
  snappy: { stiffness: 500, damping: 40, mass: 1 },
  bouncy: { stiffness: 400, damping: 17, mass: 1 },
};

export const ease = {
  out: Easing.bezier(0.22, 1, 0.36, 1),
  sheet: Easing.bezier(0.32, 0.72, 0, 1),
  rise: Easing.bezier(0.23, 1, 0.32, 1),
  pop: Easing.bezier(0.34, 1.56, 0.64, 1),
};

export const duration = { press: 120, fade: 180, out: 400, sheet: 420 };

/** Rows ease in one by one: 35 ms apart, never more than 250 ms in total. */
export const stagger = (index: number) => Math.min(index * 35, 250);

export const pressScale = 0.97;
