import json,re,collections,sys
sys.path.insert(0,'/home/claude/w')
from fit import D
P='/home/claude/oshcity/site/data/plans.json'
d=json.load(open('/home/claude/w/plans_new.json'));pl={p['id']:p for p in d['plans']};pos=d['byBlockPos'];U=d['byBlockUnit']
pos['5'].pop('p',None)   # верхний этаж блока 5 в базе не похож на чертёж
def pick(b,n,a):
    c=[]
    for k in('t','p'):
        L=pos.get(b,{}).get(k,[])
        if n<=len(L) and L[n-1] in pl:
            x=abs(pl[L[n-1]]['area']-a)/a
            if x<=.04:c.append((x,L[n-1]))
    return min(c)[1] if c else None
rm=kept=0;left=[]
for b in list(U):
    for k in list(U[b]):
        n,a,r=k.split('/')
        if pick(b,int(n),float(a)): del U[b][k];rm+=1
        else: kept+=1;left.append((b,k,U[b][k]['plan']))
    if not U[b]: del U[b]
for b in list(d.get('byBlock',{})):
    pass
def put(b,k,p): U.setdefault(b,{})[k]={'plan':p,'typical':True,'src':'pos-type'}
T=lambda b,n:pos[b]['t'][n-1]
put('33','3/60.20/2',T('96',3));put('38','1/44.54/1',T('96',1));put('38','9/44.54/1',T('96',8));put('38','8/62.53/2',T('96',7));put('35','1/47.20/1',T('16',1))
used={x for m in pos.values() for L in m.values() for x in L}|{e['plan'] for m in U.values() for e in m.values()}|{e['plan'] for m in d['byBlock'].values() for e in m.values()}
print('снято старых',rm,'оставлено',kept);print(left)
drop=[p for p in d['plans'] if re.match(r'^(pdf|lot4_|l4own|o[tp]\d)',p['id']) and p['id'] not in used]
d['plans']=[p for p in d['plans'] if p not in drop]
import os
for p in drop:
    for f in(p['img'],p['thumb']):
        q='/home/claude/oshcity/site/'+f
        if os.path.exists(q): os.remove(q)
print('убрано неиспользуемых',len(drop),'всего',len(d['plans']))
open(P,'w').write(json.dumps(d,ensure_ascii=False,indent=1)+'\n')
