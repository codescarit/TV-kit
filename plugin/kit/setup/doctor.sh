#!/bin/bash
# Checks this Mac can run and record a test video; asks macOS for each permission it needs.
# usage: doctor.sh [display]   display: largest (default) | main | external | <name>
KIT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$HOME/.test-video"
export NODE_PATH="$STATE/runtime/node_modules"
DISPLAY_PICK="${1:-largest}"
fail=0
ok() { echo "  ✓ $*"; }
bad() { echo "  ✗ $*"; fail=1; }
step() { echo; echo "== $*"; }
pane() { open "x-apple.systempreferences:com.apple.preference.security?$1"; }
HOST_APP="${TERM_PROGRAM:-your terminal app}"

step "Tools"
for t in node ffmpeg ffprobe cliclick python3; do command -v $t >/dev/null && ok $t || bad "$t missing: run tv setup"; done
[ -d "$NODE_PATH/playwright" ] && ok playwright || bad "playwright missing: run tv setup"
[ -x "$HOME/Applications/TestRec.app/Contents/MacOS/TestRec" ] && ok TestRec.app || bad "recorder missing: run tv setup"

step "Displays"
node "$KIT/runner/screens.js" | python3 -c "
import json,sys
for d in json.load(sys.stdin): print('   ', ('main ' if d['main'] else 'extra'), d['name'], f\"{d['w']:.0f}x{d['h']:.0f} @{d['scale']:.0f}x\")"
REC=$(node -e "const d=require('$KIT/runner/screens').pick('$DISPLAY_PICK');console.log(d.name+' '+d.w+'x'+d.h)") && ok "will record: $REC (feature.json \"display\" can change this)"
n=$(node -e "console.log(require('$KIT/runner/screens').list().length)")
[ "$n" -ge 2 ] && ok "keep only Chrome + Excel on that display; terminal / Claude on the other one" \
  || echo "  · one display: the run covers the whole screen; keep the terminal behind it and don't touch the mouse"

step "Accessibility ($HOST_APP) — moves the mouse in Excel, reads window positions"
if osascript -e 'tell application "System Events" to get position of window 1 of process "Finder"' >/dev/null 2>&1 \
   || osascript -e 'tell application "System Events" to get name of first process' >/dev/null 2>&1; then
  if cliclick p >/dev/null 2>&1 && osascript -e 'tell application "System Events" to tell process "Dock" to get name of UI element 1 of list 1' >/dev/null 2>&1; then ok "granted"
  else bad "not granted: System Settings > Privacy & Security > Accessibility > turn on $HOST_APP, then run tv doctor again"; pane Privacy_Accessibility; fi
else bad "Automation for System Events not granted: allow $HOST_APP to control System Events"; pane Privacy_Automation; fi

step "Automation: Excel"
open -ga "Microsoft Excel"; sleep 3
if osascript -e 'tell application "Microsoft Excel" to get name' >/dev/null 2>&1; then ok "granted"
else bad "allow $HOST_APP to control Microsoft Excel (click OK on the prompt, or System Settings > Privacy & Security > Automation)"; pane Privacy_Automation; fi

step "Screen Recording (TestRec)"
T="$STATE/rec-test"; mkdir -p "$T"; rm -f "$T"/*
DID=$(node -e "console.log(require('$KIT/runner/screens').pick('$DISPLAY_PICK').id)")
open "$HOME/Applications/TestRec.app" --args "$T/t.mov" "$T/stop" "$T/log" "$DID"
for i in $(seq 1 20); do grep -q -E "capturing|error|fail" "$T/log" 2>/dev/null && break; sleep 0.5; done
if grep -q capturing "$T/log" 2>/dev/null; then
  sleep 2; touch "$T/stop"; for i in $(seq 1 20); do grep -q -E "finished|exit" "$T/log" && break; sleep 0.5; done
  [ -s "$T/t.mov" ] && ok "granted ($(grep -o 'px=[0-9x]*' "$T/log"))" || bad "recording produced no file: $(cat "$T/log")"
else
  pkill -f TestRec.app/Contents/MacOS/TestRec 2>/dev/null
  bad "not granted: System Settings > Privacy & Security > Screen & System Audio Recording > turn on TestRec (add it with + from ~/Applications if missing), then run tv doctor again"
  pane Privacy_ScreenCapture
fi

step "Stage Manager"
[ "$(defaults read com.apple.WindowManager GloballyEnabled 2>/dev/null)" = "1" ] && bad "on: turn it off (Control Center > Stage Manager)" || ok off

if [ $fail = 0 ]; then
  step "Excel (calibration + macros) — Excel moves to the recorded display; don't touch the mouse"
  node "$KIT/runner/excel-check.js" "$DISPLAY_PICK" | sed 's/^/  /'; [ ${PIPESTATUS[0]} = 0 ] || fail=1
fi

echo
[ $fail = 0 ] && echo "ALL GOOD — this Mac is ready." || { echo "Fix the ✗ items above, then run: tv doctor"; exit 1; }
