// Voice Studio: record a voiceover per test case and build the final video.
// Run: node server.js <featureDir>   then open http://localhost:4321  (tv voice does both)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const DIR = __dirname;
const FDIR = path.resolve(process.argv[2] || '.');
const { loadFeature } = require('../runner/feature');
const F = loadFeature(FDIR);
const FOUT = path.join(FDIR, 'out');
const VIDEO = path.join(FOUT, 'trimmed.mp4');
const OUT = F.video;
const VOICE = path.join(FOUT, 'voice');
const WORK = path.join(FOUT, 'work');
const SEG_FILE = path.join(FOUT, 'segments.json');
const PORT = Number(process.env.VOICE_PORT || 4321);
fs.mkdirSync(VOICE, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });

const segs = () => JSON.parse(fs.readFileSync(SEG_FILE, 'utf8'));
const LEAD = 0.4;  // silence before the voice starts in each segment
const TAIL = 0.6;  // breathing room after the voice when the video has to wait

function probe(file) {
  try { return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })); }
  catch { return 0; }
}

function run(args) {
  return new Promise((res, rej) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => (c === 0 ? res() : rej(new Error(err.slice(-800)))));
  });
}

// Clean a raw take: trim silence at both ends, cut rumble and noise, even out loudness.
async function cleanVoice(id) {
  const raw = path.join(VOICE, `${id}.webm`);
  const clean = path.join(VOICE, `${id}.clean.wav`);
  if (!fs.existsSync(raw)) return null;
  if (fs.existsSync(clean) && fs.statSync(clean).mtimeMs > fs.statSync(raw).mtimeMs) return clean;
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.15';
  await run(['-i', raw, '-af',
    `${trim},areverse,${trim},areverse,highpass=f=80,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=120,loudnorm=I=-16:TP=-1.5:LRA=9`,
    '-ar', '48000', '-ac', '1', clean]);
  return clean;
}

function status() {
  return segs().map((s) => {
    const raw = path.join(VOICE, `${s.id}.webm`);
    const has = fs.existsSync(raw);
    const clean = path.join(VOICE, `${s.id}.clean.wav`);
    const vd = has && fs.existsSync(clean) ? probe(clean) : has ? probe(raw) : 0;
    const segLen = s.end - s.start;
    return { ...s, recorded: has, voiceSec: +vd.toFixed(1), segSec: +segLen.toFixed(1),
      finalSec: +Math.max(segLen, has ? vd + LEAD + TAIL : 0).toFixed(1) };
  });
}

let build = { running: false, step: '', done: false, error: '', out: '' };

async function buildVideo() {
  build = { running: true, step: 'Starting', done: false, error: '', out: '' };
  try {
    const list = [];
    const all = segs();
    for (let i = 0; i < all.length; i++) {
      const s = all[i];
      build.step = `Segment ${i + 1}/${all.length}: ${s.title}`;
      const voice = await cleanVoice(s.id);
      const vd = voice ? probe(voice) : 0;
      const segLen = Math.max(0, s.end - s.start);
      const T = Math.max(segLen, voice ? vd + LEAD + TAIL : 0, 0.1);
      const out = path.join(WORK, `seg${String(i).padStart(2, '0')}.mp4`);
      const args = [];
      if (segLen > 0.05) args.push('-ss', s.start.toFixed(3), '-t', segLen.toFixed(3), '-i', VIDEO);
      else args.push('-sseof', '-0.2', '-i', VIDEO); // outro: hold the last frame
      if (voice) args.push('-i', voice); else args.push('-f', 'lavfi', '-t', T.toFixed(3), '-i', 'anullsrc=r=48000:cl=mono');
      const pad = Math.max(0, T - (segLen > 0.05 ? segLen : 0.0));
      const vf = `fps=30,tpad=stop_mode=clone:stop_duration=${pad.toFixed(3)},trim=duration=${T.toFixed(3)},setpts=PTS-STARTPTS,format=yuv420p`;
      const af = voice ? `adelay=${Math.round(LEAD * 1000)},apad,atrim=duration=${T.toFixed(3)},asetpts=PTS-STARTPTS` : `atrim=duration=${T.toFixed(3)}`;
      args.push('-filter_complex', `[0:v]${vf}[v];[1:a]${af},aresample=48000[a]`, '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '1', out);
      await run(args);
      list.push(`file '${out}'`);
    }
    build.step = 'Joining segments';
    const lf = path.join(WORK, 'list.txt');
    fs.writeFileSync(lf, list.join('\n'));
    await run(['-f', 'concat', '-safe', '0', '-i', lf, '-c', 'copy', '-movflags', '+faststart', OUT]);
    build = { running: false, step: 'Done', done: true, error: '', out: OUT, sec: probe(OUT) };
  } catch (e) {
    build = { running: false, step: 'Failed', done: false, error: e.message, out: '' };
  }
}

function sendFile(req, res, file, type) {
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  const size = fs.statSync(file).size;
  const range = req.headers.range;
  if (range) {
    const [a, b] = range.replace('bytes=', '').split('-');
    const start = parseInt(a, 10), end = b ? parseInt(b, 10) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' });
    fs.createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  }
}

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
const body = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
const safeId = (id) => /^[a-z0-9]+$/.test(id) ? id : null;

http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const p = u.pathname;
  try {
    if (p === '/') return sendFile(req, res, path.join(DIR, 'index.html'), 'text/html; charset=utf-8');
    if (p === '/video') return sendFile(req, res, VIDEO, 'video/mp4');
    if (p === '/final') return sendFile(req, res, OUT, 'video/mp4');
    if (p === '/api/segments') return json(res, status());
    if (p === '/api/info') return json(res, { title: F.title, out: path.basename(OUT) });
    if (p === '/api/build' && req.method === 'POST') { if (!build.running) buildVideo(); return json(res, build); }
    if (p === '/api/build') return json(res, build);
    let m = p.match(/^\/api\/voice\/([a-z0-9]+)(\/clean)?$/);
    if (m && safeId(m[1])) {
      const id = m[1];
      const raw = path.join(VOICE, `${id}.webm`);
      if (req.method === 'POST') {
        fs.writeFileSync(raw, await body(req));
        try { fs.unlinkSync(path.join(VOICE, `${id}.clean.wav`)); } catch {}
        await cleanVoice(id);
        return json(res, status().find((s) => s.id === id));
      }
      if (req.method === 'DELETE') {
        for (const f of [raw, path.join(VOICE, `${id}.clean.wav`)]) try { fs.unlinkSync(f); } catch {}
        return json(res, { ok: true });
      }
      if (m[2]) { await cleanVoice(id); return sendFile(req, res, path.join(VOICE, `${id}.clean.wav`), 'audio/wav'); }
      return sendFile(req, res, raw, 'audio/webm');
    }
    m = p.match(/^\/api\/script\/([a-z0-9]+)$/);
    if (m && req.method === 'POST') {
      const all = segs();
      const s = all.find((x) => x.id === m[1]);
      if (!s) return json(res, { error: 'no segment' }, 404);
      s.script = (await body(req)).toString('utf8');
      s.edited = true;
      fs.writeFileSync(SEG_FILE, JSON.stringify(all, null, 1));
      return json(res, { ok: true });
    }
    res.writeHead(404); res.end('not found');
  } catch (e) { json(res, { error: e.message }, 500); }
}).listen(PORT, '127.0.0.1', () => console.log(`Voice Studio: http://localhost:${PORT}`));
