#!/usr/bin/env python3
"""Cuts the idle parts out of out/raw.mov, crops the menu bar, and writes the Voice Studio segments.

usage: trim.py <featureDir> [--keep-head 1.5] [--keep-tail 1.0] [--min-freeze 2.5]
in : out/raw.mov, out/markers.json (written by the runner), feature.json, cases.json
out: out/trimmed.mp4, out/segments.json (narration scripts already edited there are kept)
"""
import argparse, json, os, re, subprocess, sys

ap = argparse.ArgumentParser()
ap.add_argument('dir')
ap.add_argument('--keep-head', type=float, default=1.5, help='seconds kept at the start of a still part')
ap.add_argument('--keep-tail', type=float, default=1.0, help='seconds kept at the end of a still part')
ap.add_argument('--min-freeze', type=float, default=2.5, help='still parts shorter than this are kept whole')
a = ap.parse_args()

D = os.path.abspath(a.dir)
OUT = os.path.join(D, 'out')
RAW = os.path.join(OUT, 'raw.mov')
F = json.load(open(os.path.join(D, 'feature.json')))
cases = json.load(open(os.path.join(D, 'cases.json')))
M = json.load(open(os.path.join(OUT, 'markers.json')))


def sh(*cmd):
    return subprocess.run(cmd, check=True, capture_output=True, text=True)


def probe(f, entries):
    return sh('ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'csv=p=0', f).stdout.strip()


dur = float(sh('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', RAW).stdout)
W, H = map(int, probe(RAW, 'stream=width,height').split(','))
print(f'raw: {dur:.1f}s {W}x{H}')

# 1. still parts
print('finding still parts...')
r = subprocess.run(['ffmpeg', '-hide_banner', '-i', RAW, '-vf', f'scale=640:-2,freezedetect=n=0.002:d={a.min_freeze}',
                    '-map', '0:v', '-f', 'null', '-'], capture_output=True, text=True)
v = [float(x) for x in re.findall(r'freeze_(?:start|end): ([\d.]+)', r.stderr)]
if len(v) % 2:
    v.append(dur)
freezes = list(zip(v[0::2], v[1::2]))

keep, cur = [], 0.0
for s, e in freezes:
    if e - s > a.keep_head + a.keep_tail:
        keep.append((cur, s + a.keep_head))
        cur = e - a.keep_tail
keep.append((cur, dur))
keep = [(s, e) for s, e in keep if e - s > 0.05]
total = sum(e - s for s, e in keep)
print(f'keeping {total:.0f}s of {dur:.0f}s in {len(keep)} parts')

# 2. crop the menu bar, scale to <=1920 wide
scr = M['screen']
crop = int(round(scr.get('menuBar', 26) * W / scr['w']))
crop += crop % 2
ow = min(1920, W)
oh = int(round((H - crop) * ow / W))
oh -= oh % 2
vf_tail = f'setpts=N/30/TB,crop={W}:{H - crop}:0:{crop},scale={ow}:{oh}:flags=lanczos,format=yuv420p'

# 3. render in chunks (one select expression for 100+ parts is too long for ffmpeg)
parts = os.path.join(OUT, 'parts')
os.makedirs(parts, exist_ok=True)
for f in os.listdir(parts):
    os.unlink(os.path.join(parts, f))
lst = []
for gi in range(0, len(keep), 15):
    g = keep[gi:gi + 15]
    s0, e0 = g[0][0], g[-1][1]
    expr = '+'.join(f'between(t,{s - s0:.3f},{e - s0:.3f})' for s, e in g)
    o = os.path.join(parts, f'p{gi // 15:03d}.mp4')
    print(f'  rendering part {gi // 15 + 1}/{(len(keep) + 14) // 15}')
    sh('ffmpeg', '-hide_banner', '-v', 'error', '-y', '-ss', f'{s0:.3f}', '-to', f'{e0:.3f}', '-i', RAW,
       '-vf', f"fps=30,select='{expr}',{vf_tail}", '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-r', '30', o)
    lst.append(f"file '{os.path.basename(o)}'")
open(os.path.join(parts, 'list.txt'), 'w').write('\n'.join(lst))
TRIM = os.path.join(OUT, 'trimmed.mp4')
sh('ffmpeg', '-hide_banner', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', os.path.join(parts, 'list.txt'),
   '-c', 'copy', '-movflags', '+faststart', TRIM)
tdur = float(sh('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', TRIM).stdout)
print(f'trimmed: {tdur:.1f}s -> {TRIM}')


# 4. markers (raw time) -> trimmed time
def to_trim(t):
    acc = 0.0
    for s, e in keep:
        if t >= e:
            acc += e - s
        elif t > s:
            return acc + (t - s)
        else:
            return acc
    return acc


marks = [m for m in M['markers'] if m['id'] != 'outro']
case_by = {f"case{c['id']}": c for c in cases}
narr = F.get('narration', {})
old = {}
sp = os.path.join(OUT, 'segments.json')
if os.path.exists(sp):
    old = {s['id']: s for s in json.load(open(sp))}

segs = []
for i, m in enumerate(marks):
    start = round(to_trim(m['t']), 2)
    end = round(to_trim(marks[i + 1]['t']), 2) if i + 1 < len(marks) else round(tdur, 2)
    c = case_by.get(m['id'])
    script = (c or {}).get('narration') or narr.get(m['id'], '')
    segs.append({'id': m['id'], 'title': m.get('title') or m['id'], 'start': start, 'end': end, 'script': script})
segs.append({'id': 'outro', 'title': 'Outro', 'start': round(tdur, 2), 'end': round(tdur, 2), 'script': narr.get('outro', '')})
segs[0]['start'] = 0
for s in segs:  # keep scripts the tester already edited in Voice Studio
    if s['id'] in old and old[s['id']].get('edited'):
        s['script'], s['edited'] = old[s['id']]['script'], True
json.dump(segs, open(sp, 'w'), indent=1, ensure_ascii=False)
print(f'{len(segs)} segments -> {sp}')
