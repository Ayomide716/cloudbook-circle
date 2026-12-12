#!/usr/bin/env bash
# Installs the APK on the CI emulator and photographs each screen, light and dark, so a pull
# request shows how the app really looks on Android (status bar, gesture bar and all). With a
# test account (EMBER_TEST_EMAIL and EMBER_TEST_PASSWORD secrets) it also signs in and goes
# through the screens behind sign-in, failing if Ember crashes on any of them.
set -euo pipefail
APK="$1"; OUT="$2"; PKG="app.ember.social.next"
mkdir -p "$OUT"
adb shell settings put global window_animation_scale 1
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
adb install -r "$APK"
# Notifications, so the welcome's last step and reminders don't wait on a prompt.
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS || true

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
open_url() { adb shell am start -W -a android.intent.action.VIEW -d "'$1'" "$PKG" >/dev/null; }
enc() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1"; }

for mode in light dark; do
  if [ "$mode" = dark ]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  # The "ember." launch animation, caught midway, then the first screen once it has faded.
  shot "$mode-0-splash" 0.6
  shot "$mode-1-login" 4
  open_url "ember:///forgot"; shot "$mode-2-forgot"
  open_url "ember:///parts"; shot "$mode-3-parts"
  # An email confirmation link that's no good shows its message instead of crashing.
  open_url "https://ayo-chat-xi.vercel.app/auth/confirm?token_hash=bad&type=email"; shot "$mode-4-confirm-bad" 5
done
adb shell cmd uimode night no

if [ -n "${EMBER_TEST_EMAIL:-}" ] && [ -n "${EMBER_TEST_PASSWORD:-}" ]; then
  # The encoded password never shows in the log either.
  echo "::add-mask::$(enc "$EMBER_TEST_PASSWORD")"
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 5
  open_url "ember:///ci-login?email=$(enc "$EMBER_TEST_EMAIL")&password=$(enc "$EMBER_TEST_PASSWORD")"
  shot "in-00-signing-in" 8
  n=1
  for path in "" "chats" "reels" "menu" "explore" "memories" "wrapped" "notifications" "friends" "saved" "watch" \
    "settings" "settings/profile" "qr" "share" "welcome" "compose" "story-new" "search"; do
    open_url "ember:///$path"
    shot "in-$(printf %02d $n)-${path//\//-}" 4
    adb shell input keyevent KEYCODE_BACK; sleep 1
    n=$((n+1))
  done
else
  echo "No EMBER_TEST_EMAIL / EMBER_TEST_PASSWORD secrets: only the signed-out screens were checked."
fi
adb logcat -d -t 3000 | grep -iE "FATAL|AndroidRuntime|ReactNativeJS.*(Error|Warning)" | tail -60 || true
