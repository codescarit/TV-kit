#!/bin/bash
# Builds ~/Applications/TestRec.app from rec.swift (ad-hoc signed). macOS 15+.
set -e
D="$(cd "$(dirname "$0")" && pwd)"
APP=~/Applications/TestRec.app
mkdir -p "$APP/Contents/MacOS"
swiftc -O "$D/rec.swift" -o "$APP/Contents/MacOS/TestRec" 2>&1 | grep -E "error" && exit 1 || true
cat > "$APP/Contents/Info.plist" <<'PL'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.testvideo.rec</string>
<key>CFBundleName</key><string>TestRec</string>
<key>CFBundleExecutable</key><string>TestRec</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>2</string>
<key>LSMinimumSystemVersion</key><string>15.0</string>
<key>NSScreenCaptureUsageDescription</key><string>Records the test run.</string>
</dict></plist>
PL
codesign -s - --force "$APP" >/dev/null
echo "built $APP"
