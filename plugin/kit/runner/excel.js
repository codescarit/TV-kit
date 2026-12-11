// Drives the test-case workbook with the real mouse (cliclick) so the cursor shows in the video.
// The template's VBA (QATesting) adds Pass/Fail/N/A/Not Perf. buttons per row on "Start Testing";
// they need a real click (Application.Caller), so AppleScript only reads geometry.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const L = require('./lib');

const FIRST_ROW = 6;              // case 1 lives on row 6 (rows 1-5 are the frozen header)
const CAL_FILE = path.join(L.STATE, 'excel-calibration.json');
const FAST = L.FAST;

const osa = (script) => execFileSync('osascript', ['-e', script], { encoding: 'utf8' }).trim();
const cli = (...args) => execFileSync('cliclick', args, { encoding: 'utf8' });
const nap = (s) => execFileSync('sleep', [String(s)]);
const XL = (s) => osa(`tell application "Microsoft Excel" to ${s}`);
const XLq = (s) => { try { return execFileSync('osascript', ['-e', `tell application "Microsoft Excel" to ${s}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

let cal = null;
function loadCal() {
  if (cal) return cal;
  try { cal = JSON.parse(fs.readFileSync(CAL_FILE, 'utf8')); } catch { cal = null; }
  return cal;
}

function windowFrame() {
  const [x, y, w, h] = osa('tell application "System Events" to get {position, size} of window 1 of process "Microsoft Excel"').split(',').map(parseFloat);
  return { x, y, w, h };
}

// Excel window fills the recorded display (below the menu bar), zoom 100 %.
function place() {
  const S = L.ctx.screen.area;
  osa('tell application "Microsoft Excel" to activate');
  osa(`tell application "System Events" to tell process "Microsoft Excel" to set position of window 1 to {${S.x}, ${S.y}}`);
  osa(`tell application "System Events" to tell process "Microsoft Excel" to set size of window 1 to {${S.w}, ${S.h}}`);
  try { XL('set zoom of active window to 100'); } catch {}
}

function front() { osa('tell application "Microsoft Excel" to activate'); nap(FAST ? 0.3 : 0.9); }

const scrollRow = () => parseInt(XL('get scroll row of active window'), 10);
const setScrollRow = (r) => XL(`set scroll row of active window to ${r}`);
const rowTop = (r) => parseFloat(XL(`get top of row ${r} of active sheet`));
const activeCell = () => XL('get {first row index, first column index} of active cell').split(',').map((s) => parseInt(s, 10));

// sheet coords -> global screen coords, honouring the frozen header rows
function toScreen(sx, sy) {
  const c = loadCal();
  if (!c) throw new Error('Excel not calibrated: run `tv calibrate`');
  const f = windowFrame();
  const frozenTop = rowTop(FIRST_ROW);
  let y = sy;
  if (sy >= frozenTop) y = frozenTop + (sy - rowTop(scrollRow()));
  return { x: Math.round(f.x + c.gridX + sx), y: Math.round(f.y + c.gridY + y) };
}

function moveClick(x, y) {
  cli('-e', FAST ? '100' : '650', `m:=${x},=${y}`, 'w:' + (FAST ? 50 : 350), 'c:.', 'w:' + (FAST ? 100 : 600));
}

function rangeBox(addr) {
  const v = XL(`get {left position, top, width, height} of range "${addr}" of active sheet`).split(',').map(parseFloat);
  return { l: v[0], t: v[1], w: v[2], h: v[3] };
}
function cellCenter(addr) { const b = rangeBox(addr); return { sx: b.l + Math.min(b.w, 260) / 2, sy: b.t + b.h / 2 }; }
function shapeCenter(name) {
  const v = XL(`get {left position, top, width, height} of shape "${name}" of active sheet`).split(',').map(parseFloat);
  return { sx: v[0] + v[2] / 2, sy: v[1] + v[3] / 2 };
}

function reveal(r) { const target = Math.max(FIRST_ROW, r - 1); if (scrollRow() !== target) setScrollRow(target); }

function clickCell(addr) {
  reveal(parseInt(addr.replace(/\D/g, ''), 10));
  const { sx, sy } = cellCenter(addr);
  const p = toScreen(sx, sy);
  moveClick(p.x, p.y);
}
function clickShape(name, row) {
  if (row) reveal(row);
  const { sx, sy } = shapeCenter(name);
  const p = toScreen(sx, sy);
  moveClick(p.x, p.y);
}

function pressReturn() { cli('w:' + (FAST ? 200 : 900), 'kp:return', 'w:600'); }
function typeText(t) { cli('w:300', 't:' + t, 'w:400'); }

// Park the real cursor where it cannot double the drawn cursor in Chrome:
// on another display if there is one, else the bottom-right corner of the recorded one.
function park() {
  const s = L.ctx.screen;
  const others = require('./screens').list().filter((d) => d.id !== s.id);
  if (others.length) { const o = others[0]; cli(`m:=${Math.round(o.x + o.w / 2)},=${Math.round(o.y + o.h / 2)}`); }
  else cli(`m:=${Math.round(s.x + s.w - 2)},=${Math.round(s.y + s.h - 2)}`);
}

const SHAPE = { Pass: 'QA_PASS_R1_', Fail: 'QA_FAIL_R1_', 'N/A': 'QA_NA_R1_', 'Not Perf.': 'QA_NP_R1_' };
const caseRow = (n) => FIRST_ROW - 1 + n;

// ---------- workbook lifecycle ----------
function open(file) {
  try { XL('close every workbook saving no'); } catch {}
  nap(1.5);
  const lock = path.join(path.dirname(file), '~$' + path.basename(file));
  try { fs.unlinkSync(lock); } catch {}
  execFileSync('open', ['-a', 'Microsoft Excel', file]);
  for (let i = 0; i < 120; i++) {
    nap(1);
    if (XLq('get name of active workbook') === path.basename(file)) break;
  }
  nap(2.5);
  for (let i = 0; i < 5; i++) {
    try {
      place(); nap(1);
      setScrollRow(FIRST_ROW);
      XL('select range "A1" of active sheet');
      const f = windowFrame();
      if (Math.abs(f.x - L.ctx.screen.area.x) < 5) return;
    } catch (e) { L.log('  excel place retry: ' + e.message.split('\n')[0]); nap(2); }
  }
  throw new Error('could not place the Excel window on the recorded display (Stage Manager on? Accessibility permission?)');
}

function startTesting() { front(); setScrollRow(FIRST_ROW); clickShape('Button 1'); pressReturn(); }

function showCase(n) {
  front();
  clickCell('B' + caseRow(n));
  const [r, c] = activeCell();
  if (r !== caseRow(n) || c !== 2) throw new Error(`Excel click landed on R${r}C${c}, not B${caseRow(n)}: run \`tv calibrate\``);
  nap(FAST ? 0.2 : 1.2);
}

function record(n, result, reason) {
  front();
  const r = caseRow(n);
  clickShape(SHAPE[result] + r, r);
  if (result === 'Not Perf.') { typeText(reason || 'Not run'); pressReturn(); }
  nap(FAST ? 0.3 : 1.8);
  return XL(`get value of range "D${r}" of active sheet`);
}

function finish() {
  front();
  setScrollRow(FIRST_ROW);
  clickShape('Button 2');
  pressReturn();
  nap(1);
  cli('kd:cmd', 't:s', 'ku:cmd', 'w:1500');
}

// ---------- calibration ----------
// Finds where the sheet grid starts inside the window by clicking across a row and a column
// border and reading which cell got selected. Needs an open workbook that has not started testing.
function calibrate() {
  front();
  setScrollRow(FIRST_ROW);
  const f = windowFrame();
  const b6 = rangeBox('B' + FIRST_ROW);
  const top6 = rowTop(FIRST_ROW);
  const sel = (x, y) => { cli(`c:=${Math.round(x)},=${Math.round(y)}`); nap(0.12); return activeCell(); };
  const cx = f.x + b6.l + Math.min(b6.w, 260) / 2 + 20; // inside column B for any grid offset 0..60
  const boundaryY = f.y + top6 + b6.h; // window y of the border under row 6, minus the unknown grid offset
  // y: find where row FIRST_ROW+1 starts
  let found = null;
  for (let g = 60; g <= 320 && !found; g += 6) {
    const [r] = sel(cx, boundaryY + g);
    if (r === FIRST_ROW + 1) {
      for (let k = g - 6; k <= g; k++) { const [r2] = sel(cx, boundaryY + k); if (r2 === FIRST_ROW + 1) { found = k; break; } }
    }
  }
  if (found == null) throw new Error('calibration: could not find the grid vertically');
  const gridY = found;
  const cy = f.y + gridY + top6 + b6.h / 2;
  // x: find where column B starts
  let gx = null;
  for (let g = -10; g <= 120 && gx == null; g += 4) {
    const [, c] = sel(f.x + b6.l + g, cy);
    if (c === 2) { for (let k = g - 4; k <= g; k++) { const [, c2] = sel(f.x + b6.l + k, cy); if (c2 === 2) { gx = k; break; } } }
  }
  if (gx == null) throw new Error('calibration: could not find the grid horizontally');
  cal = { gridX: gx + 0.5, gridY: gridY + 0.5, window: { w: f.w, h: f.h }, at: new Date().toISOString() };
  fs.mkdirSync(L.STATE, { recursive: true });
  fs.writeFileSync(CAL_FILE, JSON.stringify(cal, null, 1));
  XL('select range "A1" of active sheet');
  return cal;
}

module.exports = { open, place, front, startTesting, showCase, record, finish, park, calibrate, clickCell, clickShape, caseRow, osa, FIRST_ROW };
