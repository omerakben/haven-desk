#!/usr/bin/env bash
# release/macos/build-dmg.sh
#
# Builds a signed + notarized macOS installer DMG for Haven Desk's
# early-access setup flow: release/macos/dist/HavenDeskSetup.dmg.
#
# This does NOT change what setup does. It wraps the exact shell logic
# already in "release/early-access/Haven Desk Setup.command" inside a
# double-clickable .app, so a Gatekeeper-clean, notarized dmg replaces the
# right-click > Open dance for pilots who are not comfortable with that.
# The .command file is untouched and keeps working for contributors.
#
# Pipeline:
#   1. App wrapper   — osacompile an AppleScript applet that opens Terminal
#                      and runs the embedded payload script (a copy of the
#                      .command's body), so setup progress is visible exactly
#                      like today.
#   2. Sign          — codesign the .app with a Developer ID Application
#                      identity, hardened runtime + secure timestamp.
#   3. DMG           — hdiutil create a UDZO dmg containing the app, then
#                      codesign the dmg itself.
#   4. Notarize      — submit to Apple's notary service and wait; staple the
#                      ticket on Accepted.
#   5. Verify        — spctl + stapler checks that mirror what a fresh Mac's
#                      Gatekeeper will do on first launch.
#
# Environment variables:
#   SKIP_SIGNING=1     build an UNSIGNED dmg (for contributors without a
#                      Developer ID certificate) and skip steps 2, 4, 5's
#                      notarization/staple checks. Loudly noted below.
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

if [ ! -f "$SOURCE_COMMAND" ]; then
  bad "source script not found: $SOURCE_COMMAND"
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

# The payload script embedded in the app is the .command's body, copied
# mechanically (not hand-forked) by extracting everything from its
# "REPO_ROOT=" line onward, so the two files can never drift silently. The
# only real delta is how SCRIPT_DIR is computed:
#
# The .command computes SCRIPT_DIR from its own file path (it lives at
# release/early-access/Haven Desk Setup.command, two levels below the repo
# root). Inside an .app bundle, a script's own "$0" resolves to
# Contents/Resources — the wrong anchor, since that path is nested inside
# the bundle rather than sitting next to the repo. The app is meant to be
# placed the same way the .command is today (next to the repo, e.g. inside
# release/early-access/), so the AppleScript applet passes the running app
# bundle's own POSIX path as $1, and the payload anchors SCRIPT_DIR on that
# instead of on "$0". Everything from REPO_ROOT= down is untouched.
PAYLOAD="$STAGING_DIR/setup.sh"
cat > "$PAYLOAD" <<'HDR'
#!/usr/bin/env bash
set -euo pipefail

# --- app-bundle path adaptation (see release/macos/build-dmg.sh) ---
# $1 is the running .app's own POSIX path, passed in by the AppleScript
# applet (the folder the app itself sits in, one level up). Falls back to
# dirname "$0" so this still runs standalone (e.g. while iterating on the
# build script).
if [ -n "${1:-}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "$1")" && pwd)"
else
  SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
fi
# --- end adaptation; everything below is copied from the .command ---

HDR
sed -n '/^REPO_ROOT=/,$p' "$SOURCE_COMMAND" >> "$PAYLOAD"
chmod +x "$PAYLOAD"

if ! grep -q '^REPO_ROOT=' "$PAYLOAD"; then
  bad "failed to extract the .command body — does it still start its logic at REPO_ROOT=?"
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
chmod +x "$APP_PATH/Contents/Resources/setup.sh"

# osacompile leaves no CFBundleIdentifier (it derives an ad hoc one from
# CFBundleName); give the bundle a real reverse-DNS id + version.
/usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string $BUNDLE_ID" "$APP_PATH/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier $BUNDLE_ID" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleShortVersionString string 1.0" "$APP_PATH/Contents/Info.plist" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleVersion string 1" "$APP_PATH/Contents/Info.plist" 2>/dev/null || true

ok "app wrapper built: $APP_PATH"

# ---------------------------------------------------------------------------
# 2. Sign
# ---------------------------------------------------------------------------
if [ "$SKIP_SIGNING" != "1" ]; then
  say "Signing app bundle"
  # Nested content must be signed inside-out. osacompile's applet has no
  # nested bundles/frameworks here, just a plain shell-script resource, so a
  # single codesign of the .app normally covers everything (the script is
  # sealed into CodeResources, not signed as its own Mach-O). If a future
  # change adds real nested executable content and codesign refuses the app
  # over it, sign that nested item directly first, then retry the app:
  #   codesign --force --options runtime --timestamp \
  #     --sign "$SIGN_IDENTITY" "$APP_PATH/Contents/Resources/setup.sh"
  if ! codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$APP_PATH" 2>"$STAGING_DIR/codesign-app.log"; then
    cat "$STAGING_DIR/codesign-app.log" >&2
    note "app-level codesign failed — signing the embedded payload script first, then retrying"
    codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$APP_PATH/Contents/Resources/setup.sh"
    codesign --force --options runtime --timestamp --sign "$SIGN_IDENTITY" "$APP_PATH"
  fi
  codesign -vvv --deep --strict "$APP_PATH"
  ok "app signed: $SIGN_IDENTITY"
fi

# ---------------------------------------------------------------------------
# 3. DMG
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
# 4. Notarize
# ---------------------------------------------------------------------------
say "Submitting for notarization (usually 1-5 minutes)…"
SUBMIT_LOG="$STAGING_DIR/notarytool-submit.log"
if ! xcrun notarytool submit "$DMG_PATH" --keychain-profile "$NOTARY_PROFILE" --wait 2>&1 | tee "$SUBMIT_LOG"; then
  bad "notarytool submit failed to run — see output above"
  exit 1
fi

SUBMISSION_ID="$(awk -F': ' '/^  id:/{v=$2} END{print v}' "$SUBMIT_LOG")"
STATUS="$(awk -F': ' '/^  status:/{v=$2} END{print v}' "$SUBMIT_LOG")"

if [ "$STATUS" != "Accepted" ]; then
  bad "notarization not accepted (status: ${STATUS:-unknown})"
  if [ -n "$SUBMISSION_ID" ]; then
    say "Notary log for submission $SUBMISSION_ID (common causes: missing hardened"
    say "runtime, unsigned nested content, missing secure timestamp):"
    xcrun notarytool log "$SUBMISSION_ID" --keychain-profile "$NOTARY_PROFILE"
  fi
  exit 1
fi
ok "notarization accepted (id: $SUBMISSION_ID)"

say "Stapling notarization ticket"
xcrun stapler staple "$DMG_PATH"
ok "stapled"

# ---------------------------------------------------------------------------
# 5. Verify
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

cleanup_mount
trap - EXIT

rm -rf "$STAGING_DIR"
say "✅ Signed + notarized dmg ready: $DMG_PATH"
