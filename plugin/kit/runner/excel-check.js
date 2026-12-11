// Excel smoke test + calibration on a scratch copy of the template:
// open on the recorded display, find the grid offset, run Start Testing (macros), click Pass on row 6.
// usage: node excel-check.js [display]
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const X = require('./excel');
const screens = require('./screens');

const screen = screens.pick(process.argv[2] || 'largest');
const dir = path.join(L.STATE, 'check');
L.init({ screen, outDir: dir });
const wb = path.join(dir, 'Excel Check.xlsm');
// a one-case sheet (Start Testing needs at least one case)
fs.writeFileSync(path.join(dir, 'feature.json'), JSON.stringify({ title: 'Excel Check', ticket: 'Excel Check', tester: 'tv' }));
fs.writeFileSync(path.join(dir, 'cases.json'), JSON.stringify([{ id: 1, area: 'Check', case: 'Sample case' }]));
require('child_process').execFileSync('python3', [path.join(__dirname, '..', 'excel', 'fill.py'), dir]);
fs.copyFileSync(path.join(dir, 'out', 'base.xlsm'), wb);

try {
  console.log(`display: ${screen.name} (${screen.w}x${screen.h})`);
  X.open(wb);
  const cal = X.calibrate();
  console.log('calibrated: ' + JSON.stringify(cal));
  X.open(wb);
  X.showCase(1);
  console.log('cell click: ok');
  X.startTesting();
  let shapes = '';
  try { shapes = X.osa('tell application "Microsoft Excel" to get name of every shape of active sheet'); } catch {}
  if (!/QA_PASS_R1_6/.test(shapes)) throw new Error('Start Testing did not add the Pass/Fail buttons: enable macros (Excel > Settings > Security > Enable all macros, or click "Enable Macros" when asked) and run again');
  console.log('macros: ok');
  const v = X.record(1, 'Pass');
  if (!/pass/i.test(v)) throw new Error(`Pass click did not register (D6 = "${v}")`);
  console.log('pass button: ok (' + v + ')');
  X.park();
  X.osa('tell application "Microsoft Excel" to close active workbook saving no');
  console.log('EXCEL OK');
} catch (e) {
  console.error('EXCEL FAILED: ' + e.message);
  process.exit(1);
}
