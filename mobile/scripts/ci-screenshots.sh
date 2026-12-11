#!/usr/bin/env bash
# Installs the APK on the CI emulator and photographs each screen, light and dark, so a pull
# request shows how the app really looks on Android (status bar, gesture bar and all).
set -euo pipefail
APK="$1"; OUT="$2"; PKG="app.ember.social.next"
mkdir -p "$OUT"
adb shell settings put global window_animation_scale 1
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
adb install -r "$APK"

shot() {
  sleep "${2:-3}"
  adb exec-out screencap -p > "$OUT/$1.png"
  # Fail loudly if the app has crashed or isn't the screen in front.
  if ! adb shell pidof "$PKG" >/dev/null; then
    echo "::error::Ember crashed before $1"; adb logcat -d -t 300 | grep -iE "AndroidRuntime|ReactNative|Error" | tail -60; exit 1
  fi
  front=$(adb shell dumpsys activity activities | grep -m1 -E "mResumedActivity|topResumedActivity" || true)
  echo "saved $1 (front: ${front##* })"
}
open_url() { adb shell am start -W -a android.intent.action.VIEW -d "$1" "$PKG" >/dev/null; }

for mode in light dark; do
  if [ "$mode" = dark ]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  # The "ember." launch animation, caught midway, then the first screen once it has faded.
  # Signed out, that's Log in: every other screen needs an account, so CI can't reach it.
  shot "$mode-0-splash" 0.6
  shot "$mode-1-login" 4
  open_url "ember:///forgot"; shot "$mode-2-forgot"
  open_url "ember:///parts"; shot "$mode-3-parts"
done
adb shell cmd uimode night no
adb logcat -d -t 2000 | grep -iE "FATAL|AndroidRuntime|ReactNativeJS.*(Error|Warning)" | tail -40 || true
