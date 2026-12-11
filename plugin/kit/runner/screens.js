// Lists the displays in global top-left point coordinates (the space cliclick, AppleScript and Chrome use).
const { execFileSync } = require('child_process');

const JXA = `
ObjC.import('AppKit');
const scr = $.NSScreen.screens;
const main = scr.objectAtIndex(0).frame;            // menu-bar screen defines the origin
const out = [];
for (let i = 0; i < scr.count; i++) {
  const s = scr.objectAtIndex(i), f = s.frame, v = s.visibleFrame;
  const id = ObjC.unwrap(s.deviceDescription.objectForKey('NSScreenNumber'));
  out.push({
    id: Number(id), main: i === 0, scale: s.backingScaleFactor,
    x: f.origin.x, y: main.size.height - (f.origin.y + f.size.height), w: f.size.width, h: f.size.height,
    menuBar: (f.origin.y + f.size.height) - (v.origin.y + v.size.height),
    name: ObjC.unwrap(s.localizedName),
  });
}
JSON.stringify(out);
`;

function list() {
  return JSON.parse(execFileSync('osascript', ['-l', 'JavaScript', '-e', JXA], { encoding: 'utf8' }));
}

// pick: 'largest' (most pixels), 'main', 'external' (first non-main) or a display name/id
function pick(choice = 'largest') {
  const all = list();
  let d;
  if (choice === 'main') d = all.find((s) => s.main);
  else if (choice === 'external') d = all.find((s) => !s.main) || all[0];
  else if (choice === 'largest') d = all.slice().sort((a, b) => b.w * b.h * b.scale ** 2 - a.w * a.h * a.scale ** 2)[0];
  else d = all.find((s) => String(s.id) === String(choice) || s.name === choice);
  if (!d) throw new Error(`display "${choice}" not found; have: ${all.map((s) => s.name).join(', ')}`);
  // a screen without focus can report no menu bar; macOS still draws one (~26pt) when Spaces are per display
  if (!d.menuBar) d.menuBar = 26;
  // usable area for app windows (below the menu bar)
  d.area = { x: d.x, y: d.y + d.menuBar, w: d.w, h: d.h - d.menuBar };
  return d;
}

if (require.main === module) console.log(JSON.stringify(list(), null, 2));
module.exports = { list, pick };
