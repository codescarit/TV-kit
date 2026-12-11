#!/bin/bash
# One-time setup of the test video kit on this Mac. Safe to run again.
set -e
KIT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="$HOME/.test-video"
mkdir -p "$STATE"
ok() { echo "  ✓ $*"; }
step() { echo; echo "== $*"; }

step "macOS"
v=$(sw_vers -productVersion); major=${v%%.*}
[ "$major" -ge 15 ] || { echo "  ✗ macOS $v: the recorder needs macOS 15 or newer"; exit 1; }
ok "macOS $v"

step "Homebrew tools (node, ffmpeg, cliclick)"
if ! command -v brew >/dev/null; then
  echo '  ✗ Homebrew missing. Install it first:'
  echo '    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'
  exit 1
fi
for t in node ffmpeg cliclick; do
  if command -v $t >/dev/null; then ok "$t"; else echo "  installing $t..."; brew install $t >/dev/null; ok "$t installed"; fi
done
command -v psql >/dev/null && ok "psql" || echo "  · psql not found (only needed if a feature resets data with SQL: brew install libpq && brew link --force libpq)"
command -v swiftc >/dev/null || { echo "  installing Xcode command line tools (needed to build the recorder)..."; xcode-select --install || true; echo "  run tv setup again when that finishes"; exit 1; }
ok "swiftc"

step "Apps"
[ -d "/Applications/Google Chrome.app" ] && ok "Google Chrome" || { echo "  ✗ Google Chrome missing: install it from google.com/chrome"; exit 1; }
[ -d "/Applications/Microsoft Excel.app" ] && ok "Microsoft Excel" || { echo "  ✗ Microsoft Excel missing"; exit 1; }

step "Node runtime (Playwright) in $STATE/runtime"
mkdir -p "$STATE/runtime"
cd "$STATE/runtime"
[ -f package.json ] || echo '{"name":"tv-runtime","private":true}' > package.json
npm install --silent playwright@^1.50 >/dev/null
ok "playwright $(node -p "require('$STATE/runtime/node_modules/playwright/package.json').version")"

step "Recorder (~/Applications/TestRec.app)"
"$KIT/recorder/build.sh" | sed 's/^/  /'

step "tv command"
mkdir -p "$HOME/.local/bin"
ln -sf "$KIT/bin/tv" "$HOME/.local/bin/tv"
chmod +x "$KIT/bin/tv" "$KIT/setup/"*.sh "$KIT/recorder/build.sh" "$KIT/excel/fill.py" "$KIT/video/trim.py"
case ":$PATH:" in *":$HOME/.local/bin:"*) ok "tv on PATH";; *)
  echo "  adding ~/.local/bin to PATH in ~/.zshrc"; echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
  echo "  open a new terminal (or: export PATH=\"\$HOME/.local/bin:\$PATH\")";; esac

step "Stage Manager"
if [ "$(defaults read com.apple.WindowManager GloballyEnabled 2>/dev/null)" = "1" ]; then
  defaults write com.apple.WindowManager GloballyEnabled -bool false
  ok "turned off (it shrinks Excel to a thumbnail during the run)"
else ok "off"; fi

echo "$KIT" > "$STATE/kit-path"
"$KIT/setup/doctor.sh"
