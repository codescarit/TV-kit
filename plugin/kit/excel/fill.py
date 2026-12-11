#!/usr/bin/env python3
"""Writes a feature's cases into the QA test-case workbook template (keeps its VBA and buttons).

usage: fill.py <featureDir>   -> <featureDir>/out/base.xlsm
Sheet layout (template): B3 ticket, B4 tester, rows 6.. = one case each (A area, B case text).
"""
import json, math, os, re, sys, zipfile
from xml.sax.saxutils import escape

d = os.path.abspath(sys.argv[1])
F = json.load(open(os.path.join(d, 'feature.json')))
cases = json.load(open(os.path.join(d, 'cases.json')))
src = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'template.xlsm')
os.makedirs(os.path.join(d, 'out'), exist_ok=True)
dst = os.path.join(d, 'out', 'base.xlsm')

z = zipfile.ZipFile(src)
xml = z.read('xl/worksheets/sheet1.xml').decode()

def cell(ref, text, style):
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{escape(text)}</t></is></c>'

def set_cell(xml, ref, text, style='3'):
    pat = re.compile(rf'<c r="{ref}"[^>]*?(?:/>|>.*?</c>)', re.S)
    if not pat.search(xml):
        sys.exit(f'template has no cell {ref}')
    return pat.sub(lambda m: cell(ref, text, style), xml, count=1)

rows = []
for i, c in enumerate(cases):
    r = 6 + i
    a, b = c.get('area', ''), c['case']
    lines = max(math.ceil(len(b) / 85), math.ceil(len(a) / 30), 1)
    ht = max(30, lines * 14 + 8)
    rows.append(f'<row r="{r}" spans="1:3" ht="{ht}" customHeight="1" x14ac:dyDescent="0.2">'
                f'{cell("A"+str(r), a, "6")}{cell("B"+str(r), b, "6")}</row>')
last = 5 + len(cases)
xml = re.sub(r'<row r="6".*</sheetData>', ''.join(rows) + '</sheetData>', xml, flags=re.S)
xml = re.sub(r'<dimension ref="A1:[A-Z]+\d+"/>', f'<dimension ref="A1:C{last}"/>', xml)
xml = set_cell(xml, 'B3', F.get('ticket') or F['title'])
xml = set_cell(xml, 'B4', F.get('tester', ''))

out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    out.writestr(it, xml.encode() if it.filename == 'xl/worksheets/sheet1.xml' else z.read(it.filename))
out.close()
print(f'{len(cases)} cases (rows 6-{last}) -> {dst}')
