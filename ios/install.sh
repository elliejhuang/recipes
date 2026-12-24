#!/bin/bash
# Puts My Table on your iPhone. Run it again every 7 days (free Apple ID).
#
#   bash ~/Developer/recipe-box/ios/install.sh
#
# Only if it asks you to:
#   TEAM_ID=XXXXXXXXXX  which signing team to use
#   DEVICE=<name or id> which iPhone to use
#   BUNDLE_ID=com.you.mytable  a new app id (remembered in ios/.bundle-id)
#
# It never signs in, stores no passwords and changes no settings.

HERE="$(cd "$(dirname "$0")" && pwd)"
PROJECT="$HERE/MyTable.xcodeproj"
INSTALLED=""
DERIVED="${DERIVED:-$HOME/Library/Developer/Xcode/DerivedData/MyTable-install}"
WORK="${TMPDIR:-/tmp}"
WORK="${WORK%/}"
LOG="$WORK/mytable-install.log"
DEVICES="$WORK/mytable-devices.json"
PYTHON=/usr/bin/python3
AGAIN="Then run this again:  bash \"$HERE/install.sh\""

stop() {
  printf '\nSTOPPED: %s\n\n' "$1"
  shift
  for line in "$@"; do printf '  %s\n' "$line"; done
  if [ -n "$INSTALLED" ]; then
    printf '\n  %s\n' "My Table is already installed. Open it from the Home Screen; no need to run this again."
  else
    printf '\n  %s\n' "$AGAIN"
  fi
  if [ -s "$LOG" ]; then printf '  Full details: %s\n' "$LOG"; fi
  exit 1
}

said() { grep -qiE "$1" "$LOG"; }

# ---- Problems, in plain English --------------------------------------------

no_apple_id() {
  stop "Xcode has no Apple ID signed in." \
    "1. Open Xcode." \
    "2. Menu bar: Xcode > Settings > Accounts (or Apple Accounts)." \
    "3. Click +, choose Apple ID, and sign in yourself. A free account is fine."
}

no_phone() {
  stop "I can't find your iPhone." \
    "1. Plug it into this Mac with a cable." \
    "2. Unlock it, and tap Trust if it asks (then type your passcode)." \
    "3. Leave it unlocked."
}

explain() {
  if said "no accounts|no account for team|missing Xcode-Username|session has expired|unable to log in"; then
    no_apple_id
  elif said "program license agreement|PLA update|accept the latest|agreement.*(accept|updated)"; then
    stop "Apple wants you to accept an updated agreement." \
      "Sign in at developer.apple.com/account, read it and accept it yourself."
  elif said "developer mode"; then
    developer_mode_off
  elif said "not been explicitly trusted|untrusted developer|verify that the developer app|invalid code signature|profile has not been"; then
    stop "The app is installed, but your iPhone doesn't trust you as a developer yet." \
      "On the iPhone: Settings > General > VPN & Device Management." \
      "Tap your Apple ID, then Trust. (The phone needs internet for this.)"
  elif said "device (is|was) locked|is locked|could not be.*unlocked|unlock (the|your)? ?(device|iphone)|passcode protected|BSErrorCodeDescription = Locked"; then
    stop "Your iPhone is locked." \
      "Unlock it and keep the screen on until this finishes."
  elif said "maximum number of (installed )?apps|maximum app id|maximum number of app ids"; then
    stop "Your free Apple ID has hit Apple's limit on apps." \
      "A free account allows 3 such apps on a phone and 10 new app ids a week." \
      "Delete another app you installed this way, or wait a week."
  elif said "failed to register bundle identifier|cannot be registered to your development team|bundle identifier.*(not available|unavailable)"; then
    stop "The app id is already taken by someone else." \
      "Pick a new one, for example:" \
      "BUNDLE_ID=com.yourname.mytable2 bash \"$HERE/install.sh\"" \
      "You only do this once. It is remembered."
  elif said "errSecInternalComponent|user interaction is not allowed"; then
    stop "macOS didn't let the signing key be used." \
      "Run this in the Terminal app. When it asks for your Mac password, click Always Allow."
  elif said "is not installed\. |platform.*not installed|download and install the platform"; then
    stop "Xcode is missing the iOS files for your phone." \
      "Open Xcode > Settings > Components and download the iOS platform."
  elif said "unable to find a (device|destination)|device is not connected|not available for development|timed out waiting for all destinations|connection with the device was|unable to locate a device"; then
    no_phone
  elif said "network connection|could not connect to the server|internet connection appears to be offline|communication with apple failed"; then
    stop "Couldn't reach Apple to sign the app." "Check this Mac's internet connection."
  else
    printf '\nThe last lines of what went wrong:\n\n'
    grep -iE "error|failed" "$LOG" | tail -8
    stop "$1 failed for a reason I don't recognise." \
      "Send the file below to Claude, or open the project in Xcode and press Command-R."
  fi
}

developer_mode_off() {
  stop "Developer Mode is off on your iPhone." \
    "On the iPhone: Settings > Privacy & Security > Developer Mode > on." \
    "It restarts. After restarting, unlock it and tap Turn On." \
    "No Developer Mode there? Keep the phone plugged in, open Xcode once, and look again."
}

# ---- 1. Xcode and your Apple ID ---------------------------------------------

xcodebuild -version >/dev/null 2>&1 ||
  stop "Xcode isn't ready." "Open Xcode once and let it finish installing."
[ -d "$PROJECT" ] || stop "Can't find MyTable.xcodeproj next to this script."
: >"$LOG"

# Prints "account" if an Apple ID is signed in, and "team <id> <name>" per team.
XCODE_INFO="$(defaults export com.apple.dt.Xcode - 2>/dev/null | "$PYTHON" -I -c '
import plistlib, sys
try:
    prefs = plistlib.loads(sys.stdin.buffer.read())
except Exception:
    sys.exit()
accounts = prefs.get("DVTDeveloperAccountManagerAppleIDLists", {})
if any(accounts.values()):
    print("account")
teams = {}
def walk(node):
    if isinstance(node, dict):
        if node.get("teamID"):
            teams[node["teamID"]] = node.get("teamName", "")
        node = list(node.values())
    if isinstance(node, list):
        for child in node:
            walk(child)
for key, value in prefs.items():
    if key.startswith("IDEProvisioningTeam"):
        walk(value)
for team, name in sorted(teams.items()):
    print("team", team, name)
')"

TEAM="$TEAM_ID"
SIGNED_IN=""
printf '%s\n' "$XCODE_INFO" | grep -qx "account" && SIGNED_IN=yes

if [ -z "$TEAM" ]; then
  # A team you picked in Xcode wins.
  TEAM="$(sed -n 's/.*DEVELOPMENT_TEAM = "\{0,1\}\([A-Z0-9]\{10\}\)"\{0,1\};.*/\1/p' "$PROJECT/project.pbxproj" | head -1)"
fi
if [ -z "$TEAM" ]; then
  COUNT="$(printf '%s\n' "$XCODE_INFO" | grep -c '^team ')"
  if [ "$COUNT" -gt 1 ]; then
    printf '\nYou have more than one team:\n\n'
    printf '%s\n' "$XCODE_INFO" | sed -n 's/^team /  /p'
    stop "Tell me which team to use." "TEAM_ID=<the 10 letters> bash \"$HERE/install.sh\""
  fi
  TEAM="$(printf '%s\n' "$XCODE_INFO" | awk '$1 == "team" { print $2 }')"
fi
if [ -z "$TEAM" ]; then
  TEAM="$(security find-certificate -c "Apple Development" -p 2>/dev/null |
    openssl x509 -noout -subject 2>/dev/null |
    sed -n 's/.*OU *= *\([A-Z0-9]\{10\}\).*/\1/p')"
fi
if [ -z "$TEAM" ]; then
  [ -n "$SIGNED_IN" ] || no_apple_id
  stop "You're signed in to Xcode, but I can't tell which team to use." \
    "Open ios/MyTable.xcodeproj. Click MyTable (left), the MyTable target," \
    "Signing & Capabilities, and set Team to your name (Personal Team)."
fi
echo "Signing team: $TEAM"

# ---- 2. Your iPhone ---------------------------------------------------------

# One line per usable iPhone: id|udid|developer mode|cable or not|name
list_phones() {
  rm -f "$DEVICES"
  xcrun devicectl list devices --json-output "$DEVICES" >>"$LOG" 2>&1
  "$PYTHON" -I -c '
import json, sys
try:
    devices = json.load(open(sys.argv[1]))["result"]["devices"]
except Exception:
    sys.exit()
wanted = sys.argv[2]
found = []
for d in devices:
    hw = d.get("hardwareProperties", {})
    link = d.get("connectionProperties", {})
    info = d.get("deviceProperties", {})
    if (hw.get("reality"), hw.get("platform"), hw.get("deviceType")) != ("physical", "iOS", "iPhone"):
        continue
    if link.get("tunnelState") == "unavailable":
        continue
    row = [d.get("identifier", ""), hw.get("udid", ""), info.get("developerModeStatus", ""),
           "cable" if link.get("transportType") == "wired" else "wifi", info.get("name", "iPhone")]
    if wanted and wanted not in (row[0], row[1], row[4]):
        continue
    found.append(row)
cabled = [r for r in found if r[3] == "cable"]
for r in cabled or found:
    print("|".join(x.replace("|", " ") for x in r))
' "$DEVICES" "$DEVICE"
}

PHONES="$(list_phones)"
[ -n "$PHONES" ] || no_phone
if [ "$(printf '%s\n' "$PHONES" | wc -l)" -gt 1 ]; then
  printf '\nI can see more than one iPhone:\n\n'
  printf '%s\n' "$PHONES" | awk -F'|' '{ print "  " $5 "   id: " $1 }'
  stop "Tell me which one." "Plug in just that one, or: DEVICE=<its id> bash \"$HERE/install.sh\""
fi

IFS='|' read -r ID UDID DEVMODE LINK NAME <<EOF
$PHONES
EOF

# The listed Developer Mode value can be old: ask the phone itself first.
xcrun devicectl device info details --device "$ID" --timeout 30 >>"$LOG" 2>&1
PHONES="$(DEVICE="$ID" list_phones)"
if [ -n "$PHONES" ]; then
  IFS='|' read -r ID UDID DEVMODE LINK NAME <<EOF
$PHONES
EOF
fi
echo "iPhone: $NAME ($LINK)"
[ "$DEVMODE" = "disabled" ] && developer_mode_off

# ---- 3. Build, install, open ------------------------------------------------

SAVED="$HERE/.bundle-id"
if [ -z "$BUNDLE_ID" ] && [ -f "$SAVED" ]; then BUNDLE_ID="$(head -1 "$SAVED")"; fi

echo "Building (a few minutes the first time). If macOS asks for your Mac password, click Always Allow."
: >"$LOG"
build_app() {
  xcodebuild -project "$PROJECT" -scheme MyTable -configuration Release \
    -destination "id=$UDID" -derivedDataPath "$DERIVED" \
    -allowProvisioningUpdates -allowProvisioningDeviceRegistration \
    DEVELOPMENT_TEAM="$TEAM" ${BUNDLE_ID:+PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID"} \
    "$@" build >"$LOG" 2>&1
}
NO_HEALTH=""
if ! build_app; then
  # If Apple won't give this account Health access, everything else should still install.
  if said "support the HealthKit capability|doesn't (support|include) the (HealthKit|com\.apple\.developer\.healthkit)"; then
    echo "Apple didn't allow Health access for this account. Building without it..."
    NO_HEALTH=yes
    build_app CODE_SIGN_ENTITLEMENTS= || explain "Building"
  else
    explain "Building"
  fi
fi

APP="$DERIVED/Build/Products/Release-iphoneos/MyTable.app"
BUILT_ID="$(plutil -extract CFBundleIdentifier raw "$APP/Info.plist" 2>/dev/null)"
[ -n "$BUILT_ID" ] || explain "Building"
# Remember a new app id now, so a later problem doesn't lose it.
[ -n "$BUNDLE_ID" ] && printf '%s\n' "$BUNDLE_ID" >"$SAVED"

echo "Installing..."
: >"$LOG"
xcrun devicectl device install app --device "$ID" "$APP" >"$LOG" 2>&1 || explain "Installing"
INSTALLED=yes

echo "Opening..."
: >"$LOG"
xcrun devicectl device process launch --terminate-existing --device "$ID" "$BUILT_ID" >"$LOG" 2>&1 ||
  explain "The app is installed, but opening it"

[ -n "$NO_HEALTH" ] && printf '\nApple Health is not included: Apple refused it for this account. Everything else works.\n'
printf '\nDone. My Table is on your iPhone.\nRun this again in 7 days.\n'
