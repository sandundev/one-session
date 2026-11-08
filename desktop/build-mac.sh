#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
app="$root/desktop/One Session.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
printf '%s' "$root" > "$app/Contents/Resources/archive-path.txt"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>OneSession</string>
<key>CFBundleIdentifier</key><string>local.onesession.preview</string>
<key>CFBundleName</key><string>One Session</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
swiftc -target "$(uname -m)-apple-macosx13.0" "$root/desktop/ArchiveApp.swift" -o "$app/Contents/MacOS/OneSession" -framework Cocoa -framework WebKit
printf 'Built %s\n' "$app"
