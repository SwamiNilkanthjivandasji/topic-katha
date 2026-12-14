"""Patch a prose-katha parcha file without removing anything.
spec: OLD path, NUM, GADYA{n}, SEL{n} (among needy kadis -> visible), AFTER{n}, INTRO(optional, inserted after first heading/prose start)
Usage: python patch_old.py spec.py out_dir   |  python patch_old.py --list OLDPATH
"""
import re, sys, runpy
from pathlib import Path
G2A = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')
RAGA = re.compile(r'^>\s*(પૂર્વછાયો|ચોપાઈ|ચોપાઇ|દોહા|સોરઠો)\s*>?\s*$')
KEND = re.compile(r'।।\s*([૦-૯0-9]+)\s*।।\s*$')

def parse(text):
    L = text.split('\n'); toks = []; i = 0
    while i < len(L):
        l = L[i]
        if re.match(r'^>>[^>]+>>\s*$', l.strip()):
            toks.append(('rawraga', None, [l])); i += 1; continue
        m = RAGA.match(l.strip())
        if m:
            toks.append(('raga', 'ચોપાઈ' if m.group(1).startswith('ચોપા') else m.group(1), [l])); i += 1; continue
        if l.startswith('>') and not re.match(r'^>\s*\*?(ઈ|ઇ)તિ', l.strip()):
            # collect a kadi: '>' lines (blank lines allowed between) until one ends with ।।N।।
            j = i; buf = []; blanks = []
            while j < len(L):
                t = L[j]
                if t.startswith('>') and not t.startswith('>>') and not RAGA.match(t.strip()):
                    buf.append(t); 
                    mm = KEND.search(t.strip())
                    if mm:
                        toks.append(('kadi', int(mm.group(1).translate(G2A)), buf)); i = j + 1; break
                    j += 1
                elif not t.strip() and buf:
                    j += 1
                else:
                    break
            else:
                pass
            if i == j + 1: continue
            # not a kadi: plain quote
            toks.append(('other', None, [l])); i += 1; continue
        toks.append(('other', None, [l])); i += 1
    return toks

def needy(toks):
    out = set()
    for k, t in enumerate(toks):
        if t[0] != 'kadi': continue
        nxt = next((u for u in toks[k+1:] if not (u[0] == 'other' and not u[2][0].strip())), None)
        if nxt is None or nxt[0] in ('kadi', 'raga', 'rawraga') or (nxt[0] == 'other' and (nxt[2][0].startswith('#') or nxt[2][0].startswith('>'))):
            out.add(t[1])
    return out

if sys.argv[1] == '--list':
    toks = parse(open(sys.argv[2], encoding='utf-8').read()); nd = needy(toks)
    for t in toks:
        if t[0] == 'kadi' and t[1] in nd:
            print(t[1], ' / '.join(x.lstrip('> ').strip() for x in t[2]))
    print('NEEDY', sorted(nd)); sys.exit()

spec = runpy.run_path(sys.argv[1]); out_dir = Path(sys.argv[2]); out_dir.mkdir(parents=True, exist_ok=True)
src = Path(spec['OLD']); toks = parse(src.read_text(encoding='utf-8')); nd = needy(toks)
G = spec['GADYA']; SEL = spec.get('SEL', set()); AFTER = spec.get('AFTER', {})
miss = sorted(n for n in nd if n not in G)
if miss: print('WARNING no gadya', miss)
res = []; seen = set(); intro_done = not spec.get('INTRO')
for t in toks:
    if t[0] == 'raga':
        res.append(f'>>{t[1]}>>'); continue
    if t[0] == 'rawraga':
        res.append(t[2][0]); continue
    if t[0] == 'kadi':
        n = t[1]; lines = [x for x in t[2] if x.strip()]
        if n in nd and n not in SEL:
            res += [':::પદ્ય'] + lines + [':::']
        else:
            res += lines
        if n in seen:
            continue
        seen.add(n)
        if n in nd and n in G:
            res += ['', G[n].strip()]
        if n in AFTER:
            res += ['', AFTER[n].strip()]
        continue
    l = t[2][0]
    res.append(l)
    if not intro_done and l.startswith('#'):
        res += ['', spec['INTRO'].strip()]; intro_done = True
txt = '\n'.join(res)
txt = re.sub(r'\n{3,}', '\n\n', txt)
p = out_dir / src.name; p.write_text(txt, encoding='utf-8')
print(p.name, 'needy', len(nd), 'gadya', len([n for n in nd if n in G]), 'hidden', len([n for n in nd if n not in SEL]), p.stat().st_size)
