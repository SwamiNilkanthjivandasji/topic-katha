import re,sys,json
src=open(sys.argv[1],encoding='utf-8').read().replace('\r','')
parts=re.split(r'(?m)^Chapter_name - ',src)[1:]
G=str.maketrans('૦૧૨૩૪૫૬૭૮૯','0123456789')
out={}
for p in parts:
    head,body=p.split('\n',1)
    num=int(re.match(r'\s*([0-9૦-૯]+)',head).group(1).translate(G))
    out[num]={'title':head.strip(),'body':body}
    nums=[int(x.translate(G)) for x in re.findall(r'।।\s*([૦-૯0-9]+)\s*।।',body)]
    exp=list(range(1,len(nums)+1))
    bad=[(i+1,n) for i,n in enumerate(nums) if n!=i+1]
    print(num,len(nums),'OK' if not bad else bad[:5])
json.dump(out,open('chapters.json','w',encoding='utf-8'),ensure_ascii=False)
