#!/bin/zsh
# Checks to run before installing the iOS app on a phone. Exits non-zero if any fails.
#
#   1. Signing: the "Apple Development" certificate in the login keychain is neither
#      expired nor revoked (OCSP), and the app's provisioning profile has not expired.
#      A revoked or expired certificate builds and installs fine, then iOS closes the
#      app on every launch (2026-11-24).
#   2. Smoke test: build the app (Release by default) for the simulator, launch it on a
#      booted iPhone simulator and check the process is still alive after 35 s.
#
# Usage: scripts/ios-preflight.sh [--config Release|Debug] [--sim <udid>] [--skip-web]
#   --skip-web  reuse ios/App/App/public as it is (skip `npm run build:mobile`).
#
# The simulator build drops the ML Kit barcode pod (it ships no arm64 simulator slice,
# so with it the build is x86_64-only and needs Rosetta). Everything else, native code
# and web bundle, is the same as on the phone. It works on a copy in a temp folder;
# the repo is not touched.
set -euo pipefail

CONFIG=Release
SIM=""
SKIP_WEB=0
while (( $# )); do
  case $1 in
    --config) CONFIG=$2; shift 2 ;;
    --sim) SIM=$2; shift 2 ;;
    --skip-web) SKIP_WEB=1; shift ;;
    *) echo "unknown option $1"; exit 2 ;;
  esac
done

ROOT=${0:A:h:h}
FRONT=$ROOT/frontend
BUNDLE=com.juansuarez.beast.app
WAIT=35
WORK=$(mktemp -d "${TMPDIR:-/tmp}/beast-preflight.XXXXXX")
fail() { echo "PREFLIGHT FAIL: $*"; exit 1; }
ERRORS=()
soft() { echo "  FAIL: $*"; ERRORS+=("$*"); }

echo "== 1. Signing certificate"
security find-certificate -a -c "Apple Development" -p ~/Library/Keychains/login.keychain-db > $WORK/certs.pem 2>/dev/null \
  || fail "no Apple Development certificate in the login keychain"
security find-certificate -a -c "Apple Worldwide Developer Relations Certification Authority" -p \
  /Library/Keychains/System.keychain /System/Library/Keychains/SystemRootCertificates.keychain \
  ~/Library/Keychains/login.keychain-db > $WORK/wwdr.pem 2>/dev/null || true
python3 -I - $WORK <<'EOF'
import re, sys, os
d = sys.argv[1]
def split(name):
    t = open(os.path.join(d, name)).read()
    return re.findall(r'-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----', t, re.S)
for i, c in enumerate(split('certs.pem')): open(f'{d}/dev{i}.pem', 'w').write(c + '\n')
for i, c in enumerate(split('wwdr.pem')): open(f'{d}/wwdr{i}.pem', 'w').write(c + '\n')
EOF
GOOD=0
for c in $WORK/dev*.pem; do
  subj=$(openssl x509 -in $c -noout -subject | sed 's/.*CN=//; s/,.*//')
  if ! openssl x509 -in $c -noout -checkend 0 >/dev/null; then echo "  expired: $subj"; continue; fi
  iss=$(openssl x509 -in $c -noout -issuer | sed -n 's/.*OU=\(G[0-9]*\).*/\1/p')
  url=$(openssl x509 -in $c -noout -ocsp_uri)
  ocsp="unknown"
  for w in $WORK/wwdr*.pem; do
    openssl x509 -in $w -noout -subject | grep -q "OU=$iss" || continue
    ocsp=$(openssl ocsp -issuer $w -cert $c -url $url -noverify 2>/dev/null | sed -n 's/^.*\.pem: //p' | head -1)
    [[ -n $ocsp ]] && break
  done
  echo "  $subj: ${ocsp:-unknown}"
  [[ $ocsp == good ]] && GOOD=1
done
(( GOOD )) || soft "no valid (unrevoked, unexpired) Apple Development certificate. Open Xcode > Settings > Accounts > Manage Certificates and create one (in a GUI session, never from tmux)."

echo "== 2. Provisioning profile"
python3 -I - $BUNDLE <<'EOF' || soft "no unexpired provisioning profile for the app"
import plistlib, glob, os, sys, datetime
bundle = sys.argv[1]
best = None
for f in glob.glob(os.path.expanduser('~/Library/Developer/Xcode/UserData/Provisioning Profiles/*.mobileprovision')):
    b = open(f, 'rb').read()
    p = plistlib.loads(b[b.index(b'<?xml'):b.index(b'</plist>') + 8])
    if p['Entitlements']['application-identifier'].split('.', 1)[1] != bundle: continue
    if best is None or p['ExpirationDate'] > best['ExpirationDate']: best = p
if best is None: sys.exit(1)
left = best['ExpirationDate'] - datetime.datetime.now(datetime.UTC).replace(tzinfo=None)
print(f"  {best['Name']}: expires {best['ExpirationDate']} UTC ({left.days} d left)")
if left.total_seconds() <= 0: sys.exit(1)
if left.days < 2: print("  WARNING: free-team profiles last 7 days; the app stops opening when it expires")
EOF

echo "== 3. Web bundle"
if (( ! SKIP_WEB )); then (cd $FRONT && npm run build:mobile >/dev/null) || fail "npm run build:mobile"; fi
grep -rhoE '[0-9]+\.[0-9]+\.[0-9]+\+[0-9a-f]{7,}' $FRONT/ios/App/App/public/assets 2>/dev/null | head -1 | sed 's/^/  version: /' || true

echo "== 4. Simulator build ($CONFIG, arm64, without the ML Kit pod)"
mkdir -p $WORK/frontend
rsync -a --exclude Pods --exclude build $FRONT/ios $WORK/frontend/
ln -s $FRONT/node_modules $WORK/frontend/node_modules
sed -i '' "/CapacitorMlkitBarcodeScanning/d" $WORK/frontend/ios/App/Podfile
(cd $WORK/frontend/ios/App && pod install >$WORK/pod.log 2>&1) || { tail -20 $WORK/pod.log; fail "pod install"; }
xcodebuild -workspace $WORK/frontend/ios/App/App.xcworkspace -scheme App -configuration $CONFIG \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath $WORK/dd \
  CODE_SIGNING_ALLOWED=NO ARCHS=arm64 ONLY_ACTIVE_ARCH=NO build >$WORK/build.log 2>&1 \
  || { grep -E "error:" $WORK/build.log | head -20; fail "simulator build (log: $WORK/build.log)"; }
APP=$WORK/dd/Build/Products/$CONFIG-iphonesimulator/App.app

echo "== 5. Launch on simulator"
if [[ -z $SIM ]]; then
  SIM=$(xcrun simctl list devices booted | sed -n 's/.*iPhone.*(\([0-9A-F-]\{36\}\)) (Booted).*/\1/p' | head -1)
fi
[[ -n $SIM ]] || fail "no booted iPhone simulator (boot one or pass --sim <udid>)"
xcrun simctl terminate $SIM $BUNDLE 2>/dev/null || true
xcrun simctl install $SIM $APP || fail "simctl install"
OUT=$(xcrun simctl launch $SIM $BUNDLE) || fail "simctl launch"
PID=${OUT##* }
echo "  launched pid $PID, waiting ${WAIT}s"
sleep $WAIT
ps -p $PID >/dev/null || fail "app closed within ${WAIT}s of launch"
xcrun simctl io $SIM screenshot $WORK/screen.png >/dev/null 2>&1 || true
echo "  alive after ${WAIT}s; screenshot: $WORK/screen.png"
if (( ${#ERRORS} )); then
  echo "PREFLIGHT FAIL: ${(j:; :)ERRORS}"; exit 1
fi
echo "PREFLIGHT OK"
