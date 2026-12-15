import json,re,sys,os
chs=json.load(open('/home/claude/pm/chs.json'))
GD='૦૧૨૩૪૫૬૭૮૯'
def gu(n): return ''.join(GD[int(c)] for c in str(n))
METER=re.compile(r'^(રાગ\s*[:：]?\s*)?(ચોપાઈ|ચોપાઇ|પૂર્વછાયો|દોહા|દોહરા|સોરઠા|સોરઠો|હરિગીત છંદ|ધોળ|વેરાડી|માઢ[^\-]*|[^\s\-]*વૃત્ત?)\s*[-–]?\s*(.*)$')
STEM=re.compile(r'^(રાગ|ચોપાઈ|ચોપાઇ|પૂર્વછાયો|દોહ|સોરઠ|હરિગીત|ધોળ|વેરાડી|માઢ|સવૈયા|વૈતાલીય|ભુજંગી|તોટક|વસંતતિલકા|ઉપજાતિ|પુષ્પિ|શાર્દૂલ)')
ITI=re.compile(r'^(ઇતિ|ઈતિ|આચાર્ય શ્રી \S+ મહારાજની આજ્ઞાથી)')
log={'head':[], 'meter':[], 'odd':[]}
def is_verse(s): return bool(re.search(r'(।|॥|,)\s*\.?\s*$',s)) or bool(re.search(r'।।\s*[૦-૯0-9]+\s*।।',s))
out_files=[]
def prevv(k): return len(k)>=2 and is_verse(k[-2])
gcount={}
for idx,ch in enumerate(chs,1):
    g=ch['g'].replace('\t','').strip()          # ગુચ્છ ૧
    t=re.sub(r'\s+',' ',ch['title']).strip()
    m=re.match(r'^(\d+)\.\s*(.*)$',t); p=int(m.group(1)); full=m.group(2).rstrip('.').strip()
    lines=[l.replace('Ö','').replace('\t',' ').rstrip() for l in ch['lines']]
    # blocks
    blocks=[];b=[]
    for l in lines:
        if not l.strip():
            if b: blocks.append(b); b=[]
        else: b.append(re.sub(r'\s+',' ',l.strip()))
    if b: blocks.append(b)
    body=[]; first=True
    for blk in blocks:
        if blk==['"']: continue
        if first and re.sub(r'\W','',blk[0])==re.sub(r'\W','',t): blk=blk[1:]; first=False
        first=False
        verse=[]
        def flush():
            if verse: body.append('\n'.join('> '+v for v in verse)); verse.clear()
        # join wrapped parenthesis lines
        j=[]
        for s in blk:
            if j and j[-1].count('(')>j[-1].count(')') and '।' not in s: j[-1]=j[-1]+' '+s
            else: j.append(s)
        k2=[]
        for s in j:
            if k2 and not is_verse(k2[-1]) and len(k2[-1])<20 and k2[-1] not in ('"',) and not STEM.match(k2[-1]) and is_verse(s) and prevv(k2): k2[-1]=k2[-1]+' '+s
            else: k2.append(s)
        j=k2
        for s in j:
            if s=='"': continue
            if ITI.match(s): flush(); body.append('> *'+s+'*'); continue
            if re.match(r'^રાગ\s*[:：]?\s*$',s): continue
            if s.startswith('(') or (s.endswith(')') and '-' in s and '।' not in s and len(s)<40):
                flush()
                isr=re.search(r'એ રાગ|રાગ\s*:|રાગનું|રાગ\s*\)',s) or STEM.match(s.lstrip('( '))
                if isr:
                    mm=re.match(r'^(\(.*?\))\s+(\S.*[।॥].*)$',s)
                    if mm: body.append('>>'+mm.group(1).strip('() ')+'>>'); verse.append(mm.group(2)); log['meter'].append(mm.group(1)); continue
                    body.append('>>'+s.strip('() ')+'>>'); log['meter'].append(s)
                elif '-' in s or '=' in s: body.append('*શબ્દાર્થ: '+s+'*')
                else: body.append('### '+s.strip('() ')); log['head'].append(s)
                continue
            if not is_verse(s) and len(s)<90 and STEM.match(s):
                flush(); r=re.sub(r'^રાગ\s*[:：]?\s*','',s).strip()
                mm=re.match(r'^(.*?વૃત્ત)\s*[-\s]\s*\(?((?:શ્રી.*)|(?:[^()]*વર્ણન))\)?$',r)
                if mm: body.append('>>'+mm.group(1)+'>>'); body.append('### '+mm.group(2)); log['head'].append(mm.group(2))
                else: body.append('>>'+r+'>>')
                log['meter'].append(r); continue
            if not is_verse(s):
                if s.endswith('.') and len(s)>50: flush(); body.append(s); log['odd'].append((idx,'PROSE '+s[:60])); continue
                if len(s)<70 and not verse:
                    flush(); body.append('### '+s); log['head'].append(s); continue
                log['odd'].append((idx,s[:90]))
            verse.append(s)
            if re.search(r'।।\s*[૦-૯0-9]+\s*।।\s*\.?\s*$',s): flush()
        flush()
    gn=g.split()[-1]
    short=re.split(r'[,.]| તથા | અને ',full)[0].strip()
    if len(short)>55: short=short[:55].rsplit(' ',1)[0]
    short=re.sub(r'[\\/:*?"<>|]','',short)
    fname=f"{idx:03d} - {g} પુષ્પ {gu(p)} - {short}.md"
    title=fname[:-3]
    md=f'---\ntitle: "{title}"\n---\n\n# શ્રી પુરુષોત્તમ ચરિત્ર પુષ્પમાળા - {g}\n\n## પુષ્પ {gu(p)} - {full}\n\n' + '\n\n'.join(body) + '\n'
    out_files.append((fname,md))
od=sys.argv[1]; os.makedirs(od,exist_ok=True)
for f,md in out_files: open(os.path.join(od,f),'w',encoding='utf-8').write(md)
json.dump(log,open('/home/claude/pm/log.json','w'),ensure_ascii=False,indent=0)
print(len(out_files), max(len(md.encode()) for f,md in out_files))
