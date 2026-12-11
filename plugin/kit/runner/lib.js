// Core helpers for a recorded test run: browser with a drawn cursor, checks/results, recording, markers.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const FAST = process.env.FAST === '1'; // dry runs: shorter pauses
const STATE = path.join(os.homedir(), '.test-video');

const ctx = { screen: null, outDir: null, recT0: 0, markers: [], recording: false };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits of 2.5 s or more are functional (data loading) and are kept in FAST mode.
const pause = (ms) => sleep(FAST && ms < 2500 ? Math.min(ms, 300) : ms);

function init({ screen, outDir }) {
  ctx.screen = screen;
  ctx.outDir = outDir;
  fs.mkdirSync(outDir, { recursive: true });
}

// ---------- drawn cursor (Chrome) ----------
const CURSOR_JS = `
(() => {
  if (window.__fakeCursor) return;
  window.__fakeCursor = true;
  const add = () => {
    if (document.getElementById('__fc')) return;
    const c = document.createElement('div');
    c.id = '__fc';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 L4 20 L9 15 L12.5 22 L15.5 20.6 L12 13.8 L19 13.8 Z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    const p = JSON.parse(sessionStorage.getItem('__fcpos') || '{"x":640,"y":400}');
    Object.assign(c.style, { position: 'fixed', left: p.x + 'px', top: p.y + 'px', zIndex: 2147483647,
      pointerEvents: 'none', transition: 'left 0ms, top 0ms', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.35))' });
    document.documentElement.appendChild(c);
    const r = document.createElement('div');
    r.id = '__fcr';
    Object.assign(r.style, { position: 'fixed', width: '34px', height: '34px', marginLeft: '-17px', marginTop: '-17px',
      borderRadius: '50%', border: '3px solid rgba(46,125,50,.85)', zIndex: 2147483646, pointerEvents: 'none',
      opacity: 0, transform: 'scale(.3)', transition: 'transform 380ms ease-out, opacity 380ms ease-out' });
    document.documentElement.appendChild(r);
  };
  window.__fcMove = (x, y, ms) => {
    add();
    const c = document.getElementById('__fc');
    c.style.transition = 'left ' + ms + 'ms cubic-bezier(.45,.05,.25,1), top ' + ms + 'ms cubic-bezier(.45,.05,.25,1)';
    c.style.left = x + 'px'; c.style.top = y + 'px';
    sessionStorage.setItem('__fcpos', JSON.stringify({ x, y }));
  };
  window.__fcPos = () => { add(); const c = document.getElementById('__fc'); return { x: parseFloat(c.style.left), y: parseFloat(c.style.top) }; };
  window.__fcRipple = (x, y) => {
    add();
    const r = document.getElementById('__fcr');
    r.style.transition = 'none'; r.style.left = x + 'px'; r.style.top = y + 'px'; r.style.opacity = 1; r.style.transform = 'scale(.3)';
    r.offsetWidth;
    r.style.transition = 'transform 380ms ease-out, opacity 380ms ease-out'; r.style.transform = 'scale(1.4)'; r.style.opacity = 0;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
  new MutationObserver(() => { if (!document.getElementById('__fc')) add(); }).observe(document.documentElement, { childList: true });
})();
`;

async function glideTo(page, x, y) {
  const from = await page.evaluate(() => window.__fcPos && window.__fcPos()).catch(() => null);
  const d = from ? Math.hypot(from.x - x, from.y - y) : 400;
  const ms = FAST ? 60 : Math.max(350, Math.min(1100, d * 1.1));
  await page.evaluate(([x, y, ms]) => window.__fcMove(x, y, ms), [x, y, ms]).catch(() => {});
  await page.mouse.move(x, y, { steps: 4 });
  await sleep(ms + 60);
}

// Glide the drawn cursor to an element (scrolls it into view first).
async function point(page, loc) {
  await loc.waitFor({ state: 'visible', timeout: 20000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const b = await loc.boundingBox();
  if (!b) throw new Error('no box for ' + loc);
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await glideTo(page, x, y);
  return { x, y };
}

// Move the drawn cursor onto the element, show a ripple, click it for real.
async function click(page, loc, opts = {}) {
  const { x, y } = await point(page, loc);
  await pause(250);
  await page.evaluate(([x, y]) => window.__fcRipple(x, y), [x, y]).catch(() => {});
  const { after, ...clickOpts } = opts;
  await loc.click({ timeout: 10000, ...clickOpts });
  await pause(after ?? 600);
}

async function hover(page, loc, hold = 2000) {
  await point(page, loc);
  await loc.hover();
  await pause(hold);
}

// Click a field and type like a person.
async function type(page, loc, text) {
  await click(page, loc, { after: 200 });
  await loc.fill('');
  await loc.pressSequentially(text, { delay: FAST ? 0 : 55 });
  await pause(400);
}

async function visible(loc, timeout = 6000) {
  try { await loc.first().waitFor({ state: 'visible', timeout }); return true; } catch { return false; }
}
async function gone(loc, timeout = 6000) {
  try { await loc.first().waitFor({ state: 'hidden', timeout }); return true; } catch { return false; }
}

// ---------- results ----------
const results = {};
let current = null;
function log(s) {
  console.log(s);
  if (ctx.outDir) fs.appendFileSync(path.join(ctx.outDir, 'run.log'), s + '\n');
}
function startCase(n, title) { current = n; results[n] = { title, checks: [], result: null, note: '' }; log(`\n=== Case ${n}: ${title}`); }
function check(name, ok, detail = '') {
  if (current == null) throw new Error('check() outside a case');
  results[current].checks.push({ name, ok: !!ok, detail });
  log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  return !!ok;
}
function endCase(forced) {
  const r = results[current];
  const failed = r.checks.filter((c) => !c.ok);
  r.result = forced || (failed.length ? 'Fail' : r.checks.length ? 'Pass' : 'Fail');
  r.note = failed.map((c) => c.name + (c.detail ? ` (${c.detail})` : '')).join('; ') || (r.checks.length ? '' : 'no checks ran');
  log(`  -> ${r.result}`);
  fs.writeFileSync(path.join(ctx.outDir, 'results.json'), JSON.stringify(results, null, 2));
  return r.result;
}

// ---------- browser ----------
// One persistent Chrome window maximised on the recorded display. Profile kept per feature.
async function launch(profileDir) {
  const S = ctx.screen.area;
  const browser = await chromium.launchPersistentContext(profileDir, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    ignoreDefaultArgs: ['--enable-automation', '--no-sandbox'],
    args: [
      `--window-position=${S.x},${S.y}`,
      `--window-size=${S.w},${S.h}`,
      '--disable-infobars', '--no-default-browser-check', '--no-first-run',
      '--disable-features=Translate,PasswordLeakDetection',
      '--password-store=basic',
    ],
    acceptDownloads: true,
  });
  await browser.addInitScript(CURSOR_JS);
  const page = browser.pages()[0] || (await browser.newPage());
  const cdp = await browser.newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: S.x, top: S.y, width: S.w, height: S.h } });
  await sleep(300);
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'maximized' } }).catch(() => {});
  return browser;
}

// ---------- recording ----------
const REC_APP = path.join(os.homedir(), 'Applications', 'TestRec.app');

function startRecording() {
  const out = path.join(ctx.outDir, 'raw.mov');
  const stop = path.join(ctx.outDir, '.stop');
  const rlog = path.join(ctx.outDir, '.rec.log');
  for (const f of [out, stop, rlog]) try { fs.unlinkSync(f); } catch {}
  execFileSync('open', [REC_APP, '--args', out, stop, rlog, String(ctx.screen.id)]);
  let txt = '';
  for (let i = 0; i < 40; i++) {
    execFileSync('sleep', ['0.5']);
    txt = fs.existsSync(rlog) ? fs.readFileSync(rlog, 'utf8') : '';
    if (/capturing|error|fail/.test(txt)) break;
  }
  log('  recorder: ' + txt.trim());
  const m = txt.match(/capturing .* id=(\d+) t0=(\d+)/);
  if (!m) throw new Error('recording did not start (Screen Recording permission for TestRec?) ' + txt.trim());
  if (Number(m[1]) !== ctx.screen.id) throw new Error(`recording display ${m[1]}, expected ${ctx.screen.id}`);
  ctx.recT0 = Number(m[2]);
  ctx.recording = true;
  ctx.markers = [];
}

function stopRecording() {
  if (!ctx.recording) return;
  const stop = path.join(ctx.outDir, '.stop');
  const rlog = path.join(ctx.outDir, '.rec.log');
  fs.writeFileSync(stop, '');
  for (let i = 0; i < 60; i++) {
    execFileSync('sleep', ['0.5']);
    if (/finished|exit/.test(fs.readFileSync(rlog, 'utf8'))) break;
  }
  ctx.recording = false;
  saveMarkers();
  log('  recording saved: ' + path.join(ctx.outDir, 'raw.mov'));
}

// Marks where a video segment starts (seconds from the first recorded frame).
function marker(id, title) {
  if (!ctx.recording) return;
  ctx.markers.push({ id, title, t: (Date.now() - ctx.recT0) / 1000 });
  saveMarkers();
}
function saveMarkers() {
  fs.writeFileSync(path.join(ctx.outDir, 'markers.json'),
    JSON.stringify({ screen: ctx.screen, t0: ctx.recT0, markers: ctx.markers }, null, 1));
}

module.exports = {
  FAST, STATE, ctx, sleep, pause, init, click, hover, type, point, glideTo, visible, gone,
  startCase, check, endCase, log, results, launch, startRecording, stopRecording, marker,
};
