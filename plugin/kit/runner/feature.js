// Reads a feature folder: feature.json + cases.json (+ .env for secrets).
const fs = require('fs');
const path = require('path');

function loadFeature(dir) {
  const F = JSON.parse(fs.readFileSync(path.join(dir, 'feature.json'), 'utf8'));
  F.cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
  F.cases.forEach((c, i) => { if (c.id !== i + 1) throw new Error(`cases.json: case ${i + 1} has id ${c.id} (ids must be 1..n in order)`); });
  F.dir = dir;
  F.workbook = path.resolve(dir, F.workbook || `${F.title} — Test Cases.xlsm`);
  F.baseWorkbook = path.join(dir, 'out', 'base.xlsm');
  F.video = path.resolve(dir, F.video || `${F.title} — Test Round 1.mp4`);
  F.narration = F.narration || {};
  return F;
}

// KEY=value lines; process.env wins so CI or a shell can override.
function loadEnv(dir) {
  const env = {};
  const f = path.join(dir, '.env');
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return new Proxy(env, { get: (o, k) => process.env[k] ?? o[k] });
}

module.exports = { loadFeature, loadEnv };
