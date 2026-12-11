// Runs one feature's test cases: Chrome (drawn cursor) + Excel (real cursor), optionally recorded.
// usage: node run.js <featureDir> [--dry] [--rec] [--cases 1,3-5] [--no-excel] [--calibrate]
//   --dry   fast self-test, no recording; writes out/dry-ok.json when every case passes
//   --rec   recorded run (refuses unless the latest dry run passed with the current steps.js)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./lib');
const X = require('./excel');
const screens = require('./screens');
const { loadEnv, loadFeature } = require('./feature');

const argv = process.argv.slice(2);
const DIR = path.resolve(argv[0] || '.');
const REC = argv.includes('--rec');
const DRY = argv.includes('--dry');
const CAL = argv.includes('--calibrate');
const EXCEL = !argv.includes('--no-excel');
const ci = argv.indexOf('--cases');

(async () => {
  const F = loadFeature(DIR);
  const env = loadEnv(DIR);
  const OUT = path.join(DIR, 'out');
  const screen = screens.pick(F.display || 'largest');
  L.init({ screen, outDir: OUT });
  fs.writeFileSync(path.join(OUT, 'run.log'), '');

  const allIds = F.cases.map((c) => c.id);
  let want = new Set(allIds);
  if (ci >= 0) {
    want = new Set();
    for (const part of argv[ci + 1].split(',')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= (b || a); i++) want.add(i);
    }
  }
  const full = want.size === allIds.length;

  const stepsFile = path.join(DIR, 'steps.js');
  const stepsHash = crypto.createHash('sha1').update(fs.readFileSync(stepsFile)).update(JSON.stringify(F.cases)).digest('hex');
  if (REC) {
    let ok = null;
    try { ok = JSON.parse(fs.readFileSync(path.join(OUT, 'dry-ok.json'), 'utf8')); } catch {}
    if (!ok || ok.hash !== stepsHash) {
      console.error('Refusing to record: no passing dry run for the current steps.js/cases. Run `tv dry` first.');
      process.exit(2);
    }
  }

  L.log(`Run ${new Date().toISOString()} feature="${F.title}" cases=${[...want].join(',')} rec=${REC} dry=${DRY} excel=${EXCEL} fast=${L.FAST}`);
  L.log(`Display: ${screen.name} ${screen.w}x${screen.h} @${screen.scale}x (id ${screen.id})`);

  // ---- workbook: fresh copy of the feature's base workbook
  const workbook = F.workbook;
  if (EXCEL) {
    if (!fs.existsSync(F.baseWorkbook)) throw new Error('no base workbook: run `tv excel` first');
    fs.copyFileSync(F.baseWorkbook, workbook);
    X.open(workbook);
    if (CAL || !fs.existsSync(path.join(L.STATE, 'excel-calibration.json'))) {
      L.log('  calibrating Excel: ' + JSON.stringify(X.calibrate()));
      X.open(workbook); // fresh state after the calibration clicks
    }
  }

  // ---- the feature's own code
  const steps = require(stepsFile);
  const browser = await L.launch(path.join(DIR, '.profile'));
  const T = {
    L, X, env, feature: F, browser, dir: DIR, kit: path.resolve(__dirname, '..'), out: OUT, fast: L.FAST, rec: REC,
    pages: {},
    ...L, // click, hover, type, point, pause, check, visible, gone, log, sleep
    sh: require('./sh'),
  };

  let caseNo = 0;
  T.case = async (n, title, fn) => {
    if (!want.has(n)) return;
    caseNo++;
    L.marker(`case${n}`, `Case ${n} — ${title}`);
    L.startCase(n, title);
    if (EXCEL) X.showCase(n);
    try { await fn(); } catch (e) {
      L.check('no error', false, e.message.split('\n')[0]);
      for (const [name, p] of Object.entries(T.pages)) await p.screenshot({ path: path.join(OUT, `fail-${n}-${name}.png`) }).catch(() => {});
    }
    const r = L.endCase();
    if (EXCEL) { const v = X.record(n, r === 'Pass' ? 'Pass' : 'Fail'); L.log(`  Excel D${X.caseRow(n)}: ${v}`); }
    X.park();
  };

  if (steps.prepare) await steps.prepare(T);           // data reset etc. (not recorded)
  if (steps.open) await steps.open(T);                 // logins, first pages (not recorded)
  X.park();

  if (REC) L.startRecording();
  L.marker('intro', 'Intro');
  await L.sleep(1500);
  if (EXCEL) { X.startTesting(); X.park(); }

  if (steps.setup) {
    L.marker('setup', 'Setup');
    L.startCase(0, 'Setup');
    try { await steps.setup(T); } catch (e) { L.check('setup', false, e.message.split('\n')[0]); }
    L.endCase();
  }

  await steps.cases(T);

  L.marker('done', 'Round completed');
  if (EXCEL && full) X.finish();
  X.park();
  await L.sleep(2500);
  L.marker('outro', 'Outro');
  await L.sleep(500);
  if (REC) L.stopRecording();

  if (steps.cleanup) await steps.cleanup(T).catch((e) => L.log('cleanup failed: ' + e.message));
  await browser.close();

  const res = Object.entries(L.results).filter(([k]) => k !== '0');
  const failed = res.filter(([, v]) => v.result !== 'Pass');
  const setupOk = !L.results[0] || L.results[0].result === 'Pass';
  L.log('\nSummary: ' + res.map(([k, v]) => `${k}:${v.result}`).join(' ') + (setupOk ? '' : '  (SETUP FAILED)'));
  const passed = !failed.length && setupOk;
  if (DRY && full && passed) fs.writeFileSync(path.join(OUT, 'dry-ok.json'), JSON.stringify({ hash: stepsHash, at: new Date().toISOString() }));
  if (DRY && !passed) for (const [k, v] of failed) L.log(`  FAILED case ${k} (${v.title}): ${v.note}`);
  process.exit(passed ? 0 : 1);
})().catch((e) => {
  console.error(e);
  try { L.stopRecording(); } catch {}
  process.exit(1);
});
