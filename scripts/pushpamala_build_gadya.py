"""પુષ્પમાળા: મૂળ md (scripts/pushpamala_convert.py નું આઉટપુટ) + spec → ગદ્ય સાથેની md.
spec: SRC (મૂળ md path), INTRO, SEL{n}, GADYA{n}, HEADS{n: '## ..'}, AFTER{n: box}, SAR
કડીની ઓળખ ।।N।। થી; નંબર વગરની કડી (છેલ્લો છંદ) 'END' કી થી."""
import re, sys, runpy
G2A = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')
spec = runpy.run_path(sys.argv[1]); out = sys.argv[2]
text = open(spec['SRC'], encoding='utf-8').read()
blocks = text.split('\n\n')
G, SEL, H, A = spec['GADYA'], spec.get('SEL', set()), spec.get('HEADS', {}), spec.get('AFTER', {})
res = []; seen = set(); intro_done = False; pending_badge = []
def kadi_no(b):
    if not b.startswith('> ') or b.startswith('> *'): return None
    m = re.search(r'।।\s*([૦-૯0-9]+)\s*।।\s*\.?\s*$', b)
    if m: return int(m.group(1).translate(G2A))
    if re.search(r'।।\s*$', b): return 'END'
    return None
for b in blocks:
    b = b.strip('\n')
    if not b: continue
    n = kadi_no(b)
    if b.startswith('## ') and not intro_done:
        res.append(b); res.append(spec['INTRO'].strip()); intro_done = True; continue
    if b.startswith('> *'):
        if spec.get('SAR'): res.append(spec['SAR'].strip())
        res.append(b); continue
    if b.startswith('>>') and b.endswith('>>'):
        pending_badge.append(b); continue
    if n is None:
        res.extend(pending_badge); pending_badge = []
        res.append(b); continue
    if n in seen: print('WARN duplicate kadi', n)
    seen.add(n)
    if n in H: res.append(H[n])
    res.extend(pending_badge); pending_badge = []
    if n in SEL or n == 'END' and 'END' in SEL: res.append(b)
    else: res.append(':::પદ્ય\n' + b + '\n:::')
    if n in G: res.append(G[n].strip())
    else: print('WARN no gadya', n)
    if n in A: res.append(A[n].strip())
open(out, 'w', encoding='utf-8').write('\n\n'.join(res) + '\n')
print('ok', out, len(seen))
