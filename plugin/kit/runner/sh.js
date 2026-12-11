// Small shell helpers for steps.js: run a command, run SQL on a local Postgres.
const { execFileSync, spawnSync } = require('child_process');

// run('./script.sh', ['on'], { cwd }) -> stdout; throws on non-zero exit
function run(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 300000, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${(r.stderr || r.stdout || '').trim().slice(-400)}`);
  return r.stdout;
}

// psql({ host, port, user, password, database }, 'select 1') -> rows as arrays of strings
function psql(db, sql) {
  const out = execFileSync('psql', ['-h', db.host || 'localhost', '-p', String(db.port || 5432), '-U', db.user || 'postgres',
    '-d', db.database, '-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-c', sql],
  { encoding: 'utf8', env: { ...process.env, PGPASSWORD: db.password || '' } });
  return out.split('\n').filter(Boolean).map((l) => l.split('\t'));
}

// Walsh backend: DB settings come from <BACKEND_DIR>/.env as <PREFIX>_DB_* (e.g. INSPECTION_DB_DATABASE)
function walshDb(backendDir, prefix) {
  const fs = require('fs');
  const e = {};
  for (const line of fs.readFileSync(require('path').join(backendDir, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) e[m[1]] = m[2];
  }
  return { host: e[`${prefix}_DB_HOST`] || 'localhost', port: e[`${prefix}_DB_PORT`] || 5432,
    user: e[`${prefix}_DB_USERNAME`] || 'postgres', password: e[`${prefix}_DB_PASSWORD`], database: e[`${prefix}_DB_DATABASE`] };
}

module.exports = { run, psql, walshDb };
