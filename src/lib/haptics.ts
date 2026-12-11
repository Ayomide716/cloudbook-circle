import { isNative } from "@/lib/native/platform";

type HapticsPlugin = typeof import("@capacitor/haptics");
let plugin: Promise<HapticsPlugin | null> | null = null;
// Android only plays selection ticks between selectionStart and selectionEnd: start once.
const loadPlugin = () =>
  (plugin ??= import("@capacitor/haptics")
    .then((mod) => { mod.Haptics.selectionStart().catch(() => {}); return mod; })
    .catch(() => null));

/**
 * A light tap you feel, like the ones Android's own apps give. In the app this is the phone's
 * real haptic engine (crisp ticks, not a buzz); in a browser it falls back to a short vibration
 * (iPhones ignore it). `ms` is the strength: 8 or less a tick, up to 12 light, above that medium.
 */
export function haptic(ms = 10) {
  if (isNative) {
    void loadPlugin().then((mod) => {
      if (!mod) return vibrate(ms);
      const { Haptics, ImpactStyle } = mod;
      const done = ms <= 8 ? Haptics.selectionChanged() : Haptics.impact({ style: ms <= 12 ? ImpactStyle.Light : ImpactStyle.Medium });
      // An APK from before the haptics plugin, updated over the air: vibrate instead.
      done.catch(() => vibrate(ms));
    });
    return;
  }
  vibrate(ms);
}

function vibrate(ms: number) {
  try {
    navigator.vibrate?.(ms);
  } catch { /* not supported */ }
}

/**
 * Selection controls tick under your finger without each screen wiring it up: tabs, chips and
 * segmented pickers (role=tab), radios, checkboxes and menu items. Anything with its own
 * haptic, or marked data-no-haptic, is left alone. Touch only, so a mouse click stays silent.
 */
const TICKS = '[role="tab"], [role="radio"], [role="checkbox"], [role="menuitem"], [role="menuitemradio"], [role="option"], [data-haptic]';
export function installTapTicks() {
  let lastTouch = 0;
  document.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") lastTouch = Date.now(); }, true);
  document.addEventListener(
    "click",
    (e) => {
      if (Date.now() - lastTouch > 800) return;
      const el = (e.target as Element | null)?.closest?.(TICKS);
      if (!el || el.closest("[data-no-haptic]")) return;
      if (el.getAttribute("aria-disabled") === "true" || (el as HTMLButtonElement).disabled) return;
      // A tab that is already chosen gives nothing, like Android.
      if (el.getAttribute("role") === "tab" && el.getAttribute("aria-selected") === "true" && !el.hasAttribute("data-haptic")) return;
      haptic(8);
    },
    true,
  );
}
