import json,re,os,glob
S='/home/claude/oshcity/site/';P=S+'data/plans.json'
d=json.load(open(P));J=json.load(open('/home/claude/w/b2.json'));N={p['id']:p for p in J['plans']}
pos=J['pos'];pos['5'].pop('p',None)
old=d['byBlockPos'];print('блоки: было',len(old),'стало',len(pos),set(old)^set(pos))
for b in old:
    for k in old[b]:
        A=[next(p for p in d['plans'] if p['id']==x)['area'] for x in old[b][k]];B=[N[x]['area'] for x in pos[b][k]]
        if len(A)!=len(B) or any(abs(x-y)>.06 for x,y in zip(A,B)): print('РАЗНИЦА',b,k,A,B)
d['byBlockPos']=pos
U=d['byBlockUnit'];al={}
def near(b,a,k):
    L=[x for x in pos[b][k]];return min(L,key=lambda x:min(abs(N[x]['area']-a),abs((N[x].get('apt') or 0)-a)))
def pt(b,key,pid): U[b][key]={'plan':pid,'typical':True,'src':'pos-type'}
for b in('103','119'): al[b]=near(b,128.87,'p');pt(b,'5/131.44/3',al[b])
for b in('100','117'): al[b]=near(b,128.87,'p');pt(b,'2/131.44/3',al[b])
for b in('53','131'): pt(b,'3/74.30/2',near(b,73.59,'t'))
pt('57','6/74.61/2',near('57',72.77,'t'));pt('55','3/100.79/3',near('55',102.34,'p'))
for b in('60','118','132'): pt(b,'1/100.79/3',near(b,102.34,'p'))
for b in U:
    for k,e in U[b].items(): q=N[e['plan']];print(b,k,e['plan'],q['area'],q.get('apt'))
used={x for m in pos.values() for L in m.values() for x in L}
keep=[p for p in d['plans'] if not re.match(r'^(pdf|lot4_|l4own|o[tp]\d)',p['id'])]
oldp=[p for p in d['plans'] if p not in keep]
d['plans']=keep+[p for p in J['plans'] if p['id'] in used]
d['lots']={k:{'img':f'img/lots/{k}.webp','w':v[0],'h':v[1]} for k,v in J['lots'].items()}
have={p['img'] for p in d['plans']}|{p['thumb'] for p in d['plans']}
n=0
for f in {q for p in oldp for q in(p['img'],p['thumb'])}|{os.path.relpath(x,S) for x in glob.glob(S+'img/plans/new/**/*.webp',recursive=True) if re.match(r'^(pdf|lot4_|l4own|o[tp]\d)',os.path.basename(x))}:
    if f not in have and os.path.exists(S+f): os.remove(S+f);n+=1
print('удалено файлов',n,'планов',len(d['plans']),'нет файлов',[x for x in have if not os.path.exists(S+x)][:5])
open(P,'w').write(json.dumps(d,ensure_ascii=False,separators=(',',':')).replace('{"id"','\n{"id"')+'\n')
