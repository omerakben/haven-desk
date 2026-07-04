#!/usr/bin/env bash
# release/macos/build-dmg.sh
#
# Builds a signed + notarized macOS installer DMG for Haven Desk's
# early-access setup flow: release/macos/dist/HavenDeskSetup.dmg.
#
# The dmg needs nothing but itself. Its "Haven Desk Setup.app" serves two
# personas with one branch:
#   - download-only: the app arrived alone (mounted dmg, ~/Downloads,
#     /Applications). It runs the same bootstrap as the hosted one-liner
#     (site/install.sh, embedded verbatim at build time): installs git if
#     needed, downloads Haven Desk into ~/HavenDesk (or updates it), then
#     runs ./haven setup + ./haven up and opens the app.
#   - contributor: the app sits inside a repo checkout (release/early-access/,
#     next to "Haven Desk Setup.command"). It runs the .command's exact flow
#     against that checkout, same as today.
# Either way, everything runs in a visible Terminal window.
#
# Pipeline (two-pass notarization, so BOTH the app and the dmg carry a
# stapled ticket — a Mac that never saw the dmg online can still verify the
# app offline after it is dragged out of the dmg):
#   1. App wrapper   — osacompile an AppleScript applet that opens Terminal
#                      and runs the embedded payload script.
#   2. Sign app      — codesign with a Developer ID Application identity,
#                      hardened runtime + secure timestamp.
#   3. Notarize app  — zip the .app, submit, wait, staple the .app itself.
#   4. DMG           — hdiutil create (UDZO) from the STAPLED app, then
#                      codesign the dmg.
#   5. Notarize dmg  — submit, wait, staple the dmg.
#   6. Verify        — spctl + stapler on the dmg AND on the mounted app,
#                      mirroring what a fresh Mac's Gatekeeper will do.
#
# Environment variables:
#   SKIP_SIGNING=1     build an UNSIGNED dmg (for contributors without a
#                      Developer ID certificate) and skip signing, both
#                      notarizations, stapling, and spctl. Loudly noted below.
#   SIGN_IDENTITY      override the codesign identity (defaults to the
#                      Haven Desk maintainer's Developer ID Application cert).
#   NOTARY_PROFILE     override the notarytool keychain profile name
#                      (default: haven-notary). Create one with:
#                        xcrun notarytool store-credentials haven-notary \
#                          --apple-id <email> --team-id <TEAMID> --password <app-specific-password>
#   BUNDLE_ID          override the app's CFBundleIdentifier (default:
#                      com.havendesk.setup).
#
# First-run note: because the applet sends Apple events to Terminal ("do
# script"), macOS shows a one-time "Haven Desk Setup wants access to control
# Terminal" permission prompt on the user's first launch. This is expected —
# the same automation permission any AppleScript-driven .app needs — and is
# not a sign of a broken build.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
SOURCE_COMMAND="$REPO_ROOT/release/early-access/Haven Desk Setup.command"
SOURCE_INSTALL="$REPO_ROOT/site/install.sh"
ENTITLEMENTS="$SCRIPT_DIR/entitlements.plist"

APP_NAME="Haven Desk Setup"
DIST_DIR="$SCRIPT_DIR/dist"
APP_PATH="$DIST_DIR/$APP_NAME.app"
DMG_NAME="HavenDeskSetup.dmg"
DMG_PATH="$DIST_DIR/$DMG_NAME"
STAGING_DIR="$DIST_DIR/.staging"

SIGN_IDENTITY="${SIGN_IDENTITY:-Developer ID Application: OMER FARUK AKBEN (4X8U3NCLQ8)}"
NOTARY_PROFILE="${NOTARY_PROFILE:-haven-notary}"
BUNDLE_ID="${BUNDLE_ID:-com.havendesk.setup}"
SKIP_SIGNING="${SKIP_SIGNING:-0}"

say()  { printf "\033[1m%s\033[0m\n" "$1"; }
ok()   { printf "  \033[32m✓\033[0m %s\n" "$1"; }
bad()  { printf "  \033[31m✗\033[0m %s\n" "$1"; }
note() { printf "  \033[33m!\033[0m %s\n" "$1"; }

# Reads one string field out of a notarytool --output-format json response.
# python3 ships with the Xcode command-line tools, which this script already
# requires (xcrun, notarytool) — a JSON-safe parse, not a text scrape.
json_field() { # $1=json string  $2=field name
  printf '%s' "$1" | /usr/bin/python3 -c 'import json,sys; print(json.load(sys.stdin).get(sys.argv[1], ""))' "$2"
}

# Submits a file for notarization, waits, and staples the given target on
# Accepted. Used twice: once for the .app (submitted as a zip, stapled as
# the bundle) and once for the dmg (submitted and stapled directly).
notarize_and_staple() { # $1=file to submit  $2=path to staple  $3=label
  say "Submitting $3 for notarization (usually 1-5 minutes)…"
  local json id status
  if ! json="$(xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json)"; then
    bad "notarytool submit failed for $3 — see output above"
    [ -n "$json" ] && printf '%s\n' "$json"
    exit 1
  fi
  printf '%s\n' "$json"
  id="$(json_field "$json" id)"
  status="$(json_field "$json" status)"
  if [ "$status" != "Accepted" ]; then
    bad "$3 notarization not accepted (status: ${status:-unknown})"
    if [ -n "$id" ]; then
      say "Notary log for submission $id (common causes: missing hardened"
      say "runtime, unsigned nested content, missing secure timestamp):"
      xcrun notarytool log "$id" --keychain-profile "$NOTARY_PROFILE"
    fi
    exit 1
  fi
  ok "$3 notarization accepted (id: $id)"
  xcrun stapler staple "$2"
  ok "$3 stapled"
}

if [ ! -f "$SOURCE_COMMAND" ]; then
  bad "source script not found: $SOURCE_COMMAND"
  exit 1
fi
if [ ! -f "$SOURCE_INSTALL" ]; then
  bad "bootstrap script not found: $SOURCE_INSTALL"
  exit 1
fi
if [ ! -f "$ENTITLEMENTS" ]; then
  bad "entitlements file not found: $ENTITLEMENTS"
  exit 1
fi

say "▶ Haven Desk — building macOS installer dmg"
if [ "$SKIP_SIGNING" = "1" ]; then
  note "SKIP_SIGNING=1 — building an UNSIGNED dmg. This is for contributors"
  note "without a Developer ID certificate. It will trigger Gatekeeper's"
  note "right-click-to-open dance and is NOT suitable for distribution."
fi

# ---------------------------------------------------------------------------
# 1. App wrapper
# ---------------------------------------------------------------------------
rm -rf "$DIST_DIR"
mkdir -p "$STAGING_DIR"

# The embedded payload (setup.sh) is assembled mechanically, not hand-forked,
# so it can never drift silently from its two sources:
#   - the contributor flow is the .command's body, extracted verbatim from
#     its "REPO_ROOT=" line onward;
#   - the download-only bootstrap is site/install.sh, copied byte-identical
#     into Contents/Resources/install.sh and exec'd.
# The only hand-written part is the small branch prelude below. Its delta
# from the .command: the .command computes SCRIPT_DIR from its own file path,
# but inside an .app bundle "$0" resolves to Contents/Resources — the wrong
# anchor — so the AppleScript applet passes the running app bundle's own
# POSIX path as $1 and the prelude anchors SCRIPT_DIR on that instead.
PAYLOAD="$STAGING_DIR/setup.sh"
cat > "$PAYLOAD" <<'HDR'
#!/usr/bin/env bash
set -euo pipefail

# --- app-bundle adaptation (see release/macos/build-dmg.sh) ---
# $1 is the running .app's own POSIX path, passed in by the AppleScript
# applet (its dirname is the folder the app sits in). Falls back to
# dirname "$0" so this still runs standalone. RES_DIR is the app's
# Contents/Resources, where this script and install.sh live.
if [ -n "${1:-}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$1")" && pwd)"
else
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
fi
RES_DIR="$(cd "$(dirname "$0")" && pwd)"

# Two personas, one branch:
#   contributor — the app sits inside a repo checkout (release/early-access/,
#     next to "Haven Desk Setup.command"): run the .command's exact flow
#     against that checkout, below.
#   download-only — the app arrived alone (mounted dmg, ~/Downloads,
#     /Applications), so nothing two levels up is a checkout: run the same
#     bootstrap as the hosted one-liner (site/install.sh, embedded verbatim
#     at build time). It installs git if needed, downloads Haven Desk into
#     ~/HavenDesk (or updates an existing one), runs ./haven setup and
#     ./haven up, and opens the app.
# The contributor check requires a regular executable FILE named haven —
# a mere -x would also match a directory (e.g. /Users/haven when the app
# runs from ~/Downloads) and mis-route to the contributor branch.
CANDIDATE_ROOT="$(cd "$SCRIPT_DIR/../.." 2>/dev/null && pwd || true)"
if [ -z "$CANDIDATE_ROOT" ] || [ ! -f "$CANDIDATE_ROOT/haven" ] || [ ! -x "$CANDIDATE_ROOT/haven" ]; then
  exec /bin/bash "$RES_DIR/install.sh"
fi
# --- end adaptation; everything below is copied from the .command ---

HDR
sed -n '/^REPO_ROOT=/,$p' "$SOURCE_COMMAND" >> "$PAYLOAD"
chmod +x "$PAYLOAD"

if ! grep -q '^REPO_ROOT=' "$PAYLOAD"; then
  bad "failed to extract the .command body — does it still start its logic at REPO_ROOT=?"
  exit 1
fi
# Drift guard on the bootstrap too: the embedded install.sh must still be
# the ~/HavenDesk-targeting installer this app promises.
if ! grep -q '^INSTALL_DIR=' "$SOURCE_INSTALL"; then
  bad "site/install.sh no longer defines INSTALL_DIR — the bootstrap flow changed; update this script"
  exit 1
fi

APPLESCRIPT_SRC="$STAGING_DIR/applet.applescript"
cat > "$APPLESCRIPT_SRC" <<'EOF'
on run
    -- Locate our own bundle and the embedded payload script, then run the
    -- payload in a visible Terminal window so the user sees setup progress
    -- exactly like double-clicking "Haven Desk Setup.command" does today.
    set appPosix to POSIX path of (path to me)
    set scriptPosix to appPosix & "Contents/Resources/setup.sh"
    tell application "Terminal"
        activate
        do script "/bin/bash " & quoted form of scriptPosix & " " & quoted form of appPosix
    end tell
end run
EOF

rm -rf "$APP_PATH"
osacompile -o "$APP_PATH" "$APPLESCRIPT_SRC"
cp "$PAYLOAD" "$APP_PATH/Contents/Resources/setup.sh"
cp "$SOURCE_INSTALL" "$APP_PATH/Contents/Resources/install.sh"
chmod +x "$APP_PATH/Contents/Resources/setup.sh" "$APP_PATH/Contents/Resources/install.sh"

# osacompile leaves no CFBundleIdentifier (it derives an ad hoc one from
# CFBundleName); give the bundle a real reverse-DNS id + version.
/usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string $BUNDLE_ID" "$APP_PATH/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $BUNDLE_ID" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string 1.0" "$APP_PATH/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleVersion string 1" "$APP_PATH/Contents/Info.plist" 2>/dev/null || true

ok "app wrapper built: $APP_PATH"

# ---------------------------------------------------------------------------
# 2. Sign app
# ---------------------------------------------------------------------------
if [ "$SKIP_SIGNING" != "1" ]; then
  say "Signing app bundle"
  # The hardened runtime blocks Apple-event sends unless the binary carries
  # the com.apple.security.automation.apple-events entitlement — without it,
  # the applet's "tell application Terminal" is denied with
  # errAEEventNotPermitted (-1743) and macOS never even shows the automation
  # permission prompt. Notarization does NOT catch this (it checks
  # signatures, not entitlement sufficiency), so the entitlements file is a
  # hard input here. Info.plist already carries NSAppleEventsUsageDescription
  # (osacompile adds it); the entitlement is the other half of the pair.
  #
  # Nested content must be signed inside-out. osacompile's applet has no
  # nested bundles/frameworks here, just plain shell-script resources, so a
  # single codesign of the .app normally covers everything (the scripts are
  # sealed into CodeResources, not signed as their own Mach-O). If a future
  # change adds real nested executable content and codesign refuses the app
  # over it, sign that nested item directly first (no entitlements — those
  # belong on the app's main executable only), then retry the app:
  #   codesign --force --options runtime --timestamp \
  #     --sign "$SIGN_IDENTITY" "$APP_PATH/Contents/Resources/setup.sh"
  if ! codesign --force --options runtime --timestamp --entitlements "$ENTITLEMENTS" --sign "$SIGN_IDENTITY" "$APP_PATH" 2>"$STAGING_DIR/codesign-app.log"; then
    cat "$STAGING_DIR/codesign-app.log" >&2
    note "app-level codesign failed — signing the embedded payload scripts first, then retrying"
    codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$APP_PATH/Contents/Resources/setup.sh"
    codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$APP_PATH/Contents/Resources/install.sh"
    codesign --force --options runtime --timestamp --entitlements "$ENTITLEMENTS" --sign "$SIGN_IDENTITY" "$APP_PATH"
  fi
  codesign -vvv --deep --strict "$APP_PATH"
  echo "--- entitlements on the signed app ---"
  codesign -d --entitlements - "$APP_PATH"
  ok "app signed: $SIGN_IDENTITY"
fi

# ---------------------------------------------------------------------------
# 3. Notarize + staple the app itself (pass 1 of 2)
# ---------------------------------------------------------------------------
# The app is notarized and stapled BEFORE going into the dmg, so a copy
# dragged out of the dmg (e.g. to /Applications) still carries its own
# ticket and passes Gatekeeper offline.
if [ "$SKIP_SIGNING" != "1" ]; then
  APP_ZIP="$STAGING_DIR/$APP_NAME.zip"
  ditto -c -k --keepParent "$APP_PATH" "$APP_ZIP"
  notarize_and_staple "$APP_ZIP" "$APP_PATH" "app"
fi

# ---------------------------------------------------------------------------
# 4. DMG (built from the stapled app)
# ---------------------------------------------------------------------------
say "Creating dmg"
hdiutil create -volname "Haven Desk Setup" -srcfolder "$APP_PATH" -ov -format UDZO "$DMG_PATH" >/dev/null
ok "dmg created: $DMG_PATH"

if [ "$SKIP_SIGNING" != "1" ]; then
  codesign --force --sign "$SIGN_IDENTITY" --timestamp "$DMG_PATH"
  codesign -vvv "$DMG_PATH"
  ok "dmg signed"
fi

if [ "$SKIP_SIGNING" = "1" ]; then
  note "SKIP_SIGNING=1 — skipping notarize/staple/spctl verification"
  say "Unsigned dmg ready (NOT notarized, NOT for distribution): $DMG_PATH"
  rm -rf "$STAGING_DIR"
  exit 0
fi

# ---------------------------------------------------------------------------
# 5. Notarize + staple the dmg (pass 2 of 2)
# ---------------------------------------------------------------------------
notarize_and_staple "$DMG_PATH" "$DMG_PATH" "dmg"

# ---------------------------------------------------------------------------
# 6. Verify
# ---------------------------------------------------------------------------
say "Verification"

echo "--- spctl (dmg, install/open context — what Gatekeeper checks on first launch) ---"
spctl -a -t open --context context:primary-signature -v "$DMG_PATH"

echo "--- stapler validate (dmg) ---"
xcrun stapler validate "$DMG_PATH"

echo "--- mounting the dmg to assess the app itself ---"
MOUNT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/havendesk-dmg-verify.XXXXXX")"
hdiutil attach "$DMG_PATH" -mountpoint "$MOUNT_DIR" -nobrowse -quiet
cleanup_mount() { hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true; rmdir "$MOUNT_DIR" 2>/dev/null || true; }
trap cleanup_mount EXIT

echo "--- spctl --assess (mounted app) ---"
spctl --assess --type execute -v "$MOUNT_DIR/$APP_NAME.app"

echo "--- stapler validate (mounted app) ---"
xcrun stapler validate "$MOUNT_DIR/$APP_NAME.app"

cleanup_mount
trap - EXIT

rm -rf "$STAGING_DIR"
say "✅ Signed + notarized dmg ready: $DMG_PATH"
