#!/bin/sh
# Build "One Session.app" and a drag-to-install DMG for Apple Silicon Macs.
# Usage: sh desktop/build-mac.sh    → dist/One-Session-Apple-Silicon.dmg
# Needs Xcode command line tools (swiftc, codesign, hdiutil). PyInstaller is installed into .build-venv on first run.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build=$(mktemp -d "${TMPDIR:-/tmp}/one-session-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
python=${PYTHON:-python3}
if [ -n "${SIGNING_IDENTITY:-}" ] && [ -z "${NOTARY_PROFILE:-}" ] || [ -z "${SIGNING_IDENTITY:-}" ] && [ -n "${NOTARY_PROFILE:-}" ]; then
  echo 'Set both SIGNING_IDENTITY and NOTARY_PROFILE for a release build.' >&2
  exit 1
fi

# PyInstaller is only needed to build, so keep it in a local venv instead of the system Python.
if ! "$python" -m PyInstaller --version >/dev/null 2>&1; then
  venv="$root/.build-venv"
  [ -x "$venv/bin/python" ] || "$python" -m venv "$venv"
  "$venv/bin/python" -m pip install --quiet pyinstaller
  python="$venv/bin/python"
fi

echo "1/4 Packaging the local server and web app…"
"$python" -m PyInstaller --noconfirm --clean --onedir --log-level WARN --name onesession-server \
  --distpath "$build/dist" --workpath "$build/work" --specpath "$build" \
  --add-data "$root/web:web" \
  "$root/serve.py"

echo "2/4 Building the Mac app…"
app="$build/stage/One Session.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$root/dist"
ditto "$build/dist/onesession-server" "$app/Contents/Resources/server"
cp "$root/desktop/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
version=$("$python" -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$root/package.json")
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>OneSession</string><key>CFBundleIdentifier</key><string>local.onesession.app</string><key>CFBundleName</key><string>One Session</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>$version</string><key>CFBundleShortVersionString</key><string>$version</string><key>LSMinimumSystemVersion</key><string>13.0</string><key>NSHighResolutionCapable</key><true/><key>CFBundleIconFile</key><string>AppIcon</string></dict></plist>
PLIST
swiftc -O -target arm64-apple-macosx13.0 "$root/desktop/ArchiveApp.swift" -o "$app/Contents/MacOS/OneSession" -framework Cocoa -framework WebKit

if [ -n "${SIGNING_IDENTITY:-}" ]; then
  echo "3/4 Signing with Developer ID…"
  "$python" "$root/desktop/sign-mac.py" "$app" "$SIGNING_IDENTITY"
else
  echo "3/4 Signing locally (ad hoc)…"
  codesign --force --deep --sign - "$app"
fi
codesign --verify --deep "$app"

echo "4/4 Creating the DMG…"
ln -s /Applications "$build/stage/Applications"
hdiutil create -ov -quiet -volname 'One Session' -srcfolder "$build/stage" -format UDZO "$root/dist/One-Session-Apple-Silicon.dmg"
if [ -n "${SIGNING_IDENTITY:-}" ]; then
  codesign --force --timestamp --sign "$SIGNING_IDENTITY" "$root/dist/One-Session-Apple-Silicon.dmg"
  xcrun notarytool submit "$root/dist/One-Session-Apple-Silicon.dmg" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json > "$build/notary-result.json"
  "$python" -c 'import json,sys; result=json.load(open(sys.argv[1])); print("Notarization:", result.get("status"), result.get("id")); sys.exit(result.get("status") != "Accepted")' "$build/notary-result.json"
  xcrun stapler staple "$root/dist/One-Session-Apple-Silicon.dmg"
  xcrun stapler validate "$root/dist/One-Session-Apple-Silicon.dmg"
  spctl -a -t open --context context:primary-signature "$root/dist/One-Session-Apple-Silicon.dmg"
fi
echo "Done: $root/dist/One-Session-Apple-Silicon.dmg"
