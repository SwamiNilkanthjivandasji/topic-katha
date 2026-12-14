"""Build a Parcha-prakaran chapter md from source kadis + a spec (python module with dicts).
usage: python build.py chapters.json spec.py out_dir
spec.py defines: NUM, FILE_TITLE, H2, INTRO, SEL (set of kadi nos), GADYA {n: text},
HEADS {n: "## ..."/"### ..."} placed before kadi n, AFTER {n: "callout md"} placed after gadya of n, SAR.
"""
import json, re, sys, runpy
from pathlib import Path

G2A = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')
data = json.load(open(sys.argv[1], encoding='utf-8'))
spec = runpy.run_path(sys.argv[2])
out_dir = Path(sys.argv[3]); out_dir.mkdir(parents=True, exist_ok=True)
ch = data[str(spec['NUM'])]
lines = [l.strip() for l in ch['body'].split('\n') if l.strip()]

kadis = []  # (num, raga or None, [l1, l2])
buf = []; raga = None; iti = ''
for l in lines:
    if l.startswith('ઇતિ') or l.startswith('ઈતિ') or 'પ્રકરણમ્' in l:
        iti += (' ' if iti else '') + l
        continue
    m = re.match(r'^(પૂર્વછાયો|ચોપાઇ|ચોપાઈ|દોહા|સોરઠો|છંદ|રાગ[^-]*)\s*-\s*(.*)$', l)
    if m:
        raga = 'ચોપાઈ' if m.group(1).startswith('ચોપા') else m.group(1)
        l = m.group(2).strip()
    if re.match(r'^\d+\.|^-', l) or l.startswith('ઇતિ'):
        continue
    buf.append(re.sub(r'\s{2,}', ' ', l))
    mm = re.search(r'।।\s*([૦-૯0-9]+)\s*।।\s*$', l)
    if mm and '।।' in l:
        n = int(mm.group(1).translate(G2A))
        if len(buf) == 1:
            mm2 = re.match(r'^(.+?।)\s*(\S.*।।\s*[૦-૯0-9]+\s*।।)$', buf[0])
            if mm2:
                buf = [mm2.group(1).strip(), mm2.group(2).strip()]
        kadis.append((n, raga, buf)); buf = []; raga = None
assert [k[0] for k in kadis] == list(range(1, len(kadis) + 1)), [k[0] for k in kadis]
iti = re.sub(r'\s+', ' ', iti).strip()
if spec.get('ITI'): iti = spec['ITI']
if spec.get('OLD'):
    for _l in open(spec['OLD'], encoding='utf-8').read().split('\n'):
        _m = re.match(r'^>\s*\*((?:ઈ|ઇ)તિ.*)\*\s*$', _l.strip())
        if _m: iti = _m.group(1).strip()

OLD_SUB = []; OLD_TAIL = []
if spec.get('OLD'):
    _ok = []; _buf = []; _rg = None
    for _l in open(spec['OLD'], encoding='utf-8').read().split('\n'):
        _t = _l.strip()
        if not _t.startswith('>'): continue
        _x = _t.lstrip('>').strip()
        if not _x or re.match(r'^\*?(ઈ|ઇ)તિ', _x): continue
        if re.match(r'^(પૂર્વછાયો|ચોપાઈ|ચોપાઇ|દોહા|સોરઠો)\s*$', _x):
            _rg = 'ચોપાઈ' if _x.startswith('ચોપા') else _x; continue
        if _ok and _ok[-1][0] == len(kadis) and not _buf and '।' not in _x:
            OLD_TAIL.append(_x); continue
        _mm = re.search(r'।।\s*([૦-૯0-9]+)\s*।।\s*$', _x)
        if not _ok and not _buf and not _mm and '।' not in _x:
            OLD_SUB.append(_x); continue
        _buf.append(_x)
        if _mm:
            _ok.append((int(_mm.group(1).translate(G2A)), _rg, _buf)); _buf = []; _rg = None
    assert [k[0] for k in _ok] == [k[0] for k in kadis], ('old kadi mismatch', [k[0] for k in _ok])
    kadis = [(n, rg or orig[1], ls) for (n, rg, ls), orig in zip(_ok, kadis)]
G = spec['GADYA']; SEL = spec['SEL']; HEADS = spec.get('HEADS', {}); AFTER = spec.get('AFTER', {})
missing = [n for n, _, _ in kadis if n not in G]
if missing:
    print('WARNING missing gadya for', missing)

out = [f'---\ntitle: "{spec["FILE_TITLE"]}"\n---\n', '# ભક્તચિંતામણિ - પરચા પ્રકરણ\n', f'## {spec["H2"]}\n', spec['INTRO'].strip() + '\n']
out[-1:-1] = ['> ' + x + '\n' for x in OLD_SUB]
for n, rg, ls in kadis:
    if n in HEADS:
        out.append(HEADS[n].strip() + '\n')
    if rg:
        out.append(f'>>{rg}>>\n')
    verse = '\n'.join('> ' + x for x in ls)
    if n in SEL:
        out.append(verse + '\n')
    else:
        out.append(':::પદ્ય\n' + verse + '\n:::\n')
    if n in G:
        out.append(G[n].strip() + '\n')
    if n in AFTER:
        out.append(AFTER[n].strip() + '\n')
out.append(spec['SAR'].strip() + '\n')
out.append(f'> *{iti}*\n')
out.extend('> ' + x + '\n' for x in OLD_TAIL)
p = out_dir / f'{spec["FILE_TITLE"]}.md'
p.write_text('\n'.join(out), encoding='utf-8')
print(p.name, len(kadis), 'kadis,', len(SEL), 'selected', p.stat().st_size, 'bytes')
