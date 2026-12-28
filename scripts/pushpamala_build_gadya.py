"""પુષ્પમાળા: મૂળ md (scripts/pushpamala_convert.py નું આઉટપુટ) + spec → ગદ્ય સાથેની md.
spec: SRC (મૂળ md path), INTRO, SEL{n}, GADYA{n}, HEADS{n: '## ..'}, AFTER{n: box}, SAR
કડીની ઓળખ ।।N।। થી; નંબર વગરની કડી (છેલ્લો છંદ) 'END' કી થી."""
import re, sys, runpy
G2A = str.maketrans('૦૧૨૩૪૫૬૭૮૯', '0123456789')
spec = runpy.run_path(sys.argv[1]); out = sys.argv[2]
text = open(spec['SRC'], encoding='utf-8').read()
text = re.sub(r'\n\n> ([૦-૯0-9]+\s*।।)\s*(?=\n\n|$)', r' \1', text)
blocks = text.split('\n\n')
G, SEL, H, A = spec['GADYA'], spec.get('SEL', set()), spec.get('HEADS', {}), spec.get('AFTER', {})
def _keys():
    ks=[]; sn=set()
    for b in blocks:
        b=b.strip('\n'); n=kadi_no(b) if b else None
        if n is None: continue
        while n in sn: n=f'{n}b'
        sn.add(n); ks.append(n); KTXT[n]=b
    return ks
UPW=['ભગવાન','પ્રભુ','હરિ','શ્રીજી','મહારાજ','ધીરજ','ભક્ત','સંત','ધર્મ','મહિમા','આજ્ઞા','સત્સંગ','કલ્યાણ','મોક્ષ','માયા','સેવા','ભજન','વચન','ગુરુ','જ્ઞાન','વૈરાગ્ય','સાધુ']
KTXT={}
def prune(sel, keys):
    """કથામાં ઉપયોગી કડી જ દેખાય. spec માં SHOW હોય તો એ જ (હાથે પસંદ કરેલી).
    નહીંતર: SEL માંથી ગુણવત્તા પ્રમાણે ~૨૨%; સારી હોય તો ૨-૩ કડી સાથે ચાલે, પણ ૩થી વધુ સળંગ નહીં.
    ગુણ: કડી પછી બોક્સ, મથાળું, છેલ્લી/પહેલી કડી, ગદ્યમાં બોલ્ડનું પ્રમાણ."""
    if 'SHOW' in spec: return set(spec['SHOW'])
    if spec.get('NO_PRUNE'): return set(sel)
    N=len(keys); limit=max(3, round(N*spec.get('SHOW_RATIO',0.22))); maxrun=spec.get('MAX_RUN',3)
    pos={k:i for i,k in enumerate(keys)}
    def score(k):
        g=G.get(k,''); bold=sum(len(x) for x in re.findall(r'\*\*(.+?)\*\*',g)); sc=bold/max(1,len(g))
        if k in A: sc+=3
        if k in H: sc+=2
        if pos[k]==N-1: sc+=2
        if pos[k]==0: sc+=1.5
        t=KTXT.get(k,'')
        sc+=0.15*min(4,sum(t.count(w) for w in UPW))   # ઉપદેશ/મહિમાના શબ્દો
        return sc
    cand=[k for k in sel if k in pos and (score(k)>=0.6)]
    picked=set()
    def run_ok(i):
        P={pos[q] for q in picked}|{i}
        l=i
        while l-1 in P: l-=1
        r=i
        while r+1 in P: r+=1
        return r-l+1<=maxrun
    while len(picked)<limit:
        best=None;bs=-9
        for k in cand:
            if k in picked or not run_ok(pos[k]): continue
            near=min([abs(pos[k]-pos[q]) for q in picked] or [99])
            sc=score(k)+(0.01 if near>1 else 0)
            if sc>bs: bs=sc;best=k
        if best is None: break
        picked.add(best)
    return picked
res = []; seen = set(); intro_done = False; pending_badge = []
def kadi_no(b):
    if not b.startswith('> ') or b.startswith('> *'): return None
    m = re.search(r'।{1,2}\s*([૦-૯0-9]+)\s*।।\s*\.?\s*$', b)
    if m: return int(m.group(1).translate(G2A))
    if re.search(r'।।\s*$', b): return 'END'
    return None
SEL = prune(SEL, _keys())
for b in blocks:
    b = b.strip('\n')
    if not b: continue
    n = kadi_no(b)
    if b.startswith('## ') and not intro_done:
        res.append(b)
        res.append(spec['INTRO'].strip())
        intro_done = True
        continue
    if b.startswith('> *'):
        if spec.get('SAR'): res.append(spec['SAR'].strip())
        res.append(b); continue
    if b.startswith('>>') and b.endswith('>>'):
        pending_badge.append(b); continue
    if n is None:
        res.extend(pending_badge); pending_badge = []
        res.append(b); continue
    while n in seen: n = f'{n}b'
    seen.add(n)
    if n in H: res.append(H[n])
    res.extend(pending_badge); pending_badge = []
    if n in SEL: res.append(b)
    else: res.append(':::પદ્ય\n' + b + '\n:::')
    if n in G: res.append(G[n].strip())
    else: print('WARN no gadya', n)
    if n in A: res.append(A[n].strip())
if spec.get('FULL_PROSE'):
    prose = []
    inserts = spec.get('FULL_PROSE_INSERTS', {})
    for item in inserts.get(0, ()):
        prose.append(KTXT[item] if isinstance(item, int) else item.strip())
    for index, paragraph in enumerate(spec['FULL_PROSE'].strip().split('\n\n'), 1):
        prose.append(paragraph)
        for item in inserts.get(index, ()):
            prose.append(KTXT[item] if isinstance(item, int) or item in KTXT else item.strip())
    res.append(':::સંપૂર્ણ ગદ્ય\n' + '\n\n'.join(prose) + '\n:::અંત ગદ્ય')
open(out, 'w', encoding='utf-8').write('\n\n'.join(res) + '\n')
print('ok', out, len(seen))
