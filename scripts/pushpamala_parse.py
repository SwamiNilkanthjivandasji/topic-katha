import re,json
SRC="/mnt/user-data/uploads/topic katha/docx_input/shastra/પુષ્પમાળા કથા/પુષ્પમાળા.txt"
L=open(SRC,encoding='utf-8').read().replace('\r','').split('\n')
chs=[];cur=None
for i,l in enumerate(L):
    s=l.strip()
    if s.startswith('Chapter_name'):
        g=s.split('-',1)[1].strip(); continue
    if s.startswith('Sub_chapter_name'):
        cur={'g':g,'title':s.split('-',1)[1].strip(),'lines':[],'start':i+1}; chs.append(cur); continue
    if cur is not None: cur['lines'].append(l.rstrip())
json.dump(chs,open('chs.json','w'),ensure_ascii=False)
print(len(chs))
