#!/bin/zsh
# Build the iOS app for the phone, run the preflight checks, then install and launch it
# and check it is still running 35 s later.
#
# Run it from a GUI session (Terminal.app), not from tmux/ssh: code signing needs the
# login keychain, and an `xcodebuild -allowProvisioningUpdates` that cannot see the
# keychain asks Apple for a new certificate, which revokes the one already in use and
# makes every app signed with it close on launch (2026-11-24).
#
# Usage: scripts/ios-install-device.sh [--config Release|Debug] [--device <udid>] [--skip-web]
# Works over USB or Wi-Fi (devicectl reaches a paired phone on the same network).
set -euo pipefail

CONFIG=Release
DEVICE=00008120-000A412904C14932
SKIP_WEB=()
while (( $# )); do
  case $1 in
    --config) CONFIG=$2; shift 2 ;;
    --device) DEVICE=$2; shift 2 ;;
    --skip-web) SKIP_WEB=(--skip-web); shift ;;
    *) echo "unknown option $1"; exit 2 ;;
  esac
done

ROOT=${0:A:h:h}
FRONT=$ROOT/frontend
BUNDLE=com.juansuarez.beast.app
WORK=$(mktemp -d "${TMPDIR:-/tmp}/beast-device.XXXXXX")

[[ $(launchctl managername) == Aqua ]] || echo "WARNING: not a GUI session; signing may fail or revoke the certificate"

if (( ! ${#SKIP_WEB} )); then (cd $FRONT && npm run build:mobile >/dev/null); fi

echo "== Device build ($CONFIG)"
# Builds before the preflight so automatic signing can create a certificate when none is valid.
xcodebuild -workspace $FRONT/ios/App/App.xcworkspace -scheme App -configuration $CONFIG \
  -destination 'generic/platform=iOS' -derivedDataPath $WORK/dd -allowProvisioningUpdates build \
  >$WORK/build.log 2>&1 || {
    grep -E "error:" $WORK/build.log | sort -u | head -20
    grep -q "No Accounts" $WORK/build.log && echo "HINT: sign in to Xcode > Settings > Accounts with the Apple ID of the team, then rerun."
    echo "BUILD FAILED ($WORK/build.log)"; exit 1; }
APP=$WORK/dd/Build/Products/$CONFIG-iphoneos/App.app
codesign -dvv $APP 2>&1 | grep -E "^Authority=Apple Development|^Signed Time"

$ROOT/scripts/ios-preflight.sh --config $CONFIG --skip-web

echo "== Install on $DEVICE"
if ! xcrun devicectl list devices 2>/dev/null | grep $DEVICE | grep -qv unavailable; then
  echo "Phone not reachable (connect it by USB, or unlock it on the same Wi-Fi). Built app: $APP"
  exit 3
fi
xcrun devicectl device install app --device $DEVICE $APP
xcrun devicectl device process launch --device $DEVICE --terminate-existing $BUNDLE
sleep 35
if xcrun devicectl device info processes --device $DEVICE 2>/dev/null | grep -q "App.app/App$"; then
  echo "INSTALL OK: running after 35 s"
else
  echo "INSTALL FAIL: app not running 35 s after launch"; exit 1
fi
