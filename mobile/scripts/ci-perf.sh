#!/usr/bin/env bash
# Speed checks on the CI emulator: cold start time (three runs) and how smooth the launch
# animation is (janky frames), then, when a test account is set up (EMBER_TEST_EMAIL and
# EMBER_TEST_PASSWORD secrets), Maestro taps through the main screens signed in.
# Results go to the run's summary. The emulator is far slower than a phone: compare runs with
# each other, not with a phone.
set -uo pipefail
PKG="app.ember.social.next"
SUMMARY="$(mktemp)"
# Print the results in the job log too (the run summary is not always easy to reach).
trap 'cat "$SUMMARY"; if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$SUMMARY" >> "$GITHUB_STEP_SUMMARY"; fi' EXIT
{
  echo "## Ember speed checks (CI emulator)"
  echo
  echo "| Check | Result |"
  echo "|---|---|"
} >> "$SUMMARY"

starts=()
for i in 1 2 3; do
  adb shell am force-stop "$PKG"; sleep 2
  t=$(adb shell am start -W -n "$PKG/.MainActivity" | tr -d '\r' | awk '/TotalTime/ {print $2}')
  starts+=("${t:-?}")
  sleep 4
done
echo "| Cold start (ms, 3 runs) | ${starts[*]} |" >> "$SUMMARY"

adb shell am force-stop "$PKG"; sleep 2
adb shell dumpsys gfxinfo "$PKG" reset >/dev/null 2>&1 || true
adb shell am start -W -n "$PKG/.MainActivity" >/dev/null
sleep 6
stats=$(adb shell dumpsys gfxinfo "$PKG" | tr -d '\r')
total=$(echo "$stats" | awk -F': ' '/Total frames rendered/ {print $2; exit}')
janky=$(echo "$stats" | awk -F': ' '/Janky frames:/ {print $2; exit}')
p90=$(echo "$stats" | awk -F': ' '/90th percentile/ {print $2; exit}')
echo "| Launch frames | ${total:-?} drawn, ${janky:-?} janky, 90th percentile ${p90:-?} |" >> "$SUMMARY"

if [ -n "${EMBER_TEST_EMAIL:-}" ] && [ -n "${EMBER_TEST_PASSWORD:-}" ]; then
  export PATH="$PATH:$HOME/.maestro/bin"
  if ! command -v maestro >/dev/null; then curl -Ls "https://get.maestro.mobile.dev" | bash >/dev/null 2>&1; fi
  ok=0
  maestro test --format junit --output maestro.xml \
    -e EMAIL="$EMBER_TEST_EMAIL" -e PASSWORD="$EMBER_TEST_PASSWORD" mobile/.maestro/ > maestro.log 2>&1 || ok=$?
  if [ "$ok" = 0 ]; then echo "| Signed-in tap tests | all passed |" >> "$SUMMARY"
  else
    echo "| Signed-in tap tests | FAILED (see the maestro log artifact) |" >> "$SUMMARY"
    tail -40 maestro.log
  fi
  grep -oE 'name="[^"]+" time="[0-9.]+"' maestro.xml 2>/dev/null | sed 's/name="\([^"]*\)" time="\([0-9.]*\)"/| \1 | \2 s |/' >> "$SUMMARY" || true
  exit "$ok"
else
  echo "| Signed-in tap tests | skipped: no test account secrets yet |" >> "$SUMMARY"
fi
