import re, json, os, sys
SRC = "/mnt/user-data/uploads/topic katha/docx_input/shastra/વચનામૃત/વચનામૃત.txt"
GD = '૦૧૨૩૪૫૬૭૮૯'
def gu(n): return ''.join(GD[int(c)] for c in str(n))
SEC = {  # chapter_name -> (folder, file prefix, header label, pad)
 'ગઢડા પ્રથમ પ્રકરણ': ('01 ગઢડા પ્રથમ પ્રકરણ', 'ગ.પ્ર.પ્ર.', 'ગ.પ્ર.પ્ર.', 2),
 'સારંગપુર': ('02 સારંગપુર', 'સારંગપુર', 'સારંગપુર', 2),
 'કારિયાણી': ('03 કારિયાણી', 'કારિયાણી', 'કારિયાણી', 2),
 'લોયા': ('04 લોયા', 'લોયા', 'લોયા', 2),
 'પંચાળા': ('05 પંચાળા', 'પંચાળા', 'પંચાળા', 2),
 'ગઢડા મધ્ય પ્રકરણ': ('06 ગઢડા મધ્ય પ્રકરણ', 'ગ.મ.પ્ર.', 'ગ.મ.પ્ર.', 2),
 'વડતાલ': ('07 વડતાલ', 'વડતાલ', 'વડતાલ', 1),
 'અમદાવાદ': ('08 અમદાવાદ', 'અમદાવાદ', 'અમદાવાદ', 1),
 'અશ્લાલી': ('09 અશ્લાલી', 'અશ્લાલી', 'અશ્લાલી', 1),
 'જેતલપુર': ('10 જેતલપુર', 'જેતલપુર', 'જેતલપુર', 1),
 'ગઢડા અંત્ય પ્રકરણ': ('11 ગઢડા અંત્ય પ્રકરણ', 'ગ.અં.પ્ર.', 'ગ.અં.પ્ર.', 2),
}
L = open(SRC, encoding='utf-8').read().replace('\r', '').split('\n')
items = []; cur = None
for l in L:
    s = l.strip()
    if s.startswith('Chapter_name'):
        ch = s.split('-', 1)[1].strip().rstrip('.').strip(); continue
    if s.startswith('Sub_chapter_name'):
        cur = {'ch': ch, 'title': s.split('-', 1)[1].strip(), 'lines': []}; items.append(cur); continue
    if cur is not None: cur['lines'].append(s)
def deva(s):
    d = sum(1 for c in s if 'ऀ' <= c <= 'ॿ'); g = sum(1 for c in s if '઀' <= c <= '૿')
    return d > g
out = {}
for it in items:
    ch = it['ch']; t = re.sub(r'\s+', ' ', it['title']).strip()
    m = re.match(r'^(\d+)\.\s*(.*)$', t)
    num, ttl = (int(m.group(1)), m.group(2).strip()) if m else (None, t)
    body = []; paras = []; buf = []
    lines = it['lines']
    # drop repeated title line
    k = 0
    while k < len(lines) and not lines[k]: k += 1
    if k < len(lines) and re.sub(r'\W', '', lines[k]) == re.sub(r'\W', '', t): lines = lines[k+1:]
    for s in lines + ['']:
        if not s:
            if buf: paras.append(buf); buf = []
        else: buf.append(re.sub(r'\s+', ' ', s))
    for p in paras:
        if p[0].startswith('ઇતિ') or p[0].startswith('ઈતિ'):
            body.append('**' + ' '.join(p) + '**'); continue
        if all(deva(x) or (len(x) < 160 and re.search(r'।\s*$|।।\s*[૦-૯0-9]*\s*।*\s*$', x)) for x in p):
            body.append('\n'.join('> ' + x for x in p)); continue
        body.append('\n\n'.join(p))
    if ch in SEC:
        folder, pre, lab, pad = SEC[ch]
        fname = f"{pre} {num:0{pad}d}"
        head = f"**વચનામૃત {lab} :- {gu(num)}**\n\n**{ttl}**"
    else:
        folder = {'પરથારો': '00 પરથારો', 'ખગોળ-ભૂગોળ': '12 ખગોળ-ભૂગોળ'}[ch]
        fname = ch; head = f"**{ch}**"
    md = f'---\ntitle: "{fname}"\n---\n\n{head}\n\n' + '\n\n'.join(body) + '\n'
    out[folder + '/' + fname + '.md'] = md
json.dump(out, open('vach_all.json', 'w', encoding='utf-8'), ensure_ascii=False)
from collections import Counter
print(len(out), Counter(k.split('/')[0] for k in out))
