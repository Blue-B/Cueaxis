#!/usr/bin/env bash
# Boots a packaged Linux build and waits for the Cueaxis main window in Xvfb.
# Usage (inside a virtual display, e.g. xvfb-run --auto-servernum -s "-screen 0 1280x800x24"):
#   scripts/smoke-linux-app.sh dist2/linux-unpacked/cueaxis
#   scripts/smoke-linux-app.sh dist2/Cueaxis-<version>-linux-x86_64.AppImage
set -euo pipefail

APP="${1:?usage: smoke-linux-app.sh <executable-or-AppImage> [args...]}"
shift || true

if [[ ! -x "$APP" ]]; then
  echo "not executable: $APP" >&2
  exit 1
fi

PROFILE="$(mktemp -d)"
LOG="$PROFILE/app.log"
PID=""
cleanup() {
  # The whole process group: an AppImage runs the app as a child, which would outlive the AppImage process.
  if [[ -n "$PID" ]]; then
    kill -- "-$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  rm -rf "$PROFILE"
}
trap cleanup EXIT

if [[ "$APP" == *.AppImage ]]; then
  export APPIMAGE_EXTRACT_AND_RUN=1
fi

WHISPER_PORTABLE_DATA="$PROFILE" ELECTRON_DISABLE_SANDBOX=1 setsid "$APP" --no-sandbox "$@" >"$LOG" 2>&1 &
PID=$!

FOUND=0
for _ in $(seq 1 30); do
  if xwininfo -root -tree 2>/dev/null | grep -q '"Cueaxis"'; then
    FOUND=1
    break
  fi
  if ! kill -0 "$PID" 2>/dev/null; then
    break
  fi
  sleep 1
done

if [[ "$FOUND" != 1 ]]; then
  echo "Cueaxis window did not appear within 30s; app log follows:" >&2
  cat "$LOG" >&2 || true
  exit 1
fi

echo "smoke-linux-app: Cueaxis window appeared for $APP"
