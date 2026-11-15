#!/bin/sh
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
"$python" -m PyInstaller --noconfirm --clean --onedir --name onesession-server --distpath "$build/dist" --workpath "$build/work" --specpath "$build" --add-data "$root/index.html:." --add-data "$root/app.js:." --add-data "$root/styles.css:." --add-data "$root/theme.js:." --add-data "$root/assets:assets" --add-data "$root/node_modules/marked/lib/marked.umd.js:node_modules/marked/lib" --add-data "$root/node_modules/dompurify/dist/purify.min.js:node_modules/dompurify/dist" "$root/serve.py"
app="$build/stage/One Session.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$root/dist"
ditto "$build/dist/onesession-server" "$app/Contents/Resources/server"
cp "$root/desktop/AppIcon.icns" "$app/Contents/Resources/AppIcon.icns"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleExecutable</key><string>OneSession</string><key>CFBundleIdentifier</key><string>local.onesession.app</string><key>CFBundleName</key><string>One Session</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>0.1</string><key>NSHighResolutionCapable</key><true/><key>CFBundleIconFile</key><string>AppIcon</string></dict></plist>
PLIST
swiftc -target arm64-apple-macosx13.0 "$root/desktop/ArchiveApp.swift" -o "$app/Contents/MacOS/OneSession" -framework Cocoa -framework WebKit
codesign --force --deep --sign - "$app"
ln -s /Applications "$build/stage/Applications"
hdiutil create -ov -volname 'One Session' -srcfolder "$build/stage" -format UDZO "$root/dist/One-Session-Apple-Silicon-current.dmg"
