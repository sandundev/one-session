#!/bin/sh
# Build "One Session.app" and a drag-to-install DMG for Apple Silicon Macs.
# Usage: sh desktop/build-mac.sh    → dist/One-Session-Apple-Silicon.dmg
# Needs Xcode command line tools (swiftc, codesign, hdiutil). PyInstaller is installed into .build-venv on first run.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
build=$(mktemp -d "${TMPDIR:-/tmp}/one-session-build.XXXXXX")
trap 'rm -rf "$build"' EXIT
python=${PYTHON:-python3}

# PyInstaller is only needed to build, so keep it in a local venv instead of the system Python.
if ! "$python" -m PyInstaller --version >/dev/null 2>&1; then
  venv="$root/.build-venv"
  [ -x "$venv/bin/python" ] || "$python" -m venv "$venv"
  "$venv/bin/python" -m pip install --quiet pyinstaller
  python="$venv/bin/python"
fi

echo "1/4 Packaging the local server and web app…"
# session_groups.json is optional personal config (it nests related chats); bundle it only when present.
if [ -f "$root/session_groups.json" ]; then set -- --add-data "$root/session_groups.json:."; else set --; fi
"$python" -m PyInstaller --noconfirm --clean --onedir --log-level WARN --name onesession-server \
  --distpath "$build/dist" --workpath "$build/work" --specpath "$build" \
  --add-data "$root/web:web" "$@" \
  "$root/serve.py"

echo "2/4 Building the Mac app…"
app="$build/stage/One Session.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$root/dist"
ditto "$build/dist/onesession-server" "$app/Contents/Resources/server"
cp "$root/desktop/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
version=$(date +%Y.%m.%d)
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>OneSession</string><key>CFBundleIdentifier</key><string>local.onesession.app</string><key>CFBundleName</key><string>One Session</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>$version</string><key>CFBundleShortVersionString</key><string>$version</string><key>LSMinimumSystemVersion</key><string>13.0</string><key>NSHighResolutionCapable</key><true/><key>CFBundleIconFile</key><string>AppIcon</string></dict></plist>
PLIST
swiftc -O -target arm64-apple-macosx13.0 "$root/desktop/ArchiveApp.swift" -o "$app/Contents/MacOS/OneSession" -framework Cocoa -framework WebKit

echo "3/4 Signing (ad hoc, not notarized)…"
codesign --force --deep --sign - "$app"
codesign --verify --deep "$app"

echo "4/4 Creating the DMG…"
ln -s /Applications "$build/stage/Applications"
hdiutil create -ov -quiet -volname 'One Session' -srcfolder "$build/stage" -format UDZO "$root/dist/One-Session-Apple-Silicon.dmg"
echo "Done: $root/dist/One-Session-Apple-Silicon.dmg"
