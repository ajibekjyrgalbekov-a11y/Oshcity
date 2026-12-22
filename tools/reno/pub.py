import json,os,glob,collections
import qc
S='/home/claude/oshcity/site/';f=S+'data/plans.json';raw=open(f).read();P=json.loads(raw)
have={os.path.basename(x)[:-5] for x in glob.glob('/home/claude/w/info/*.json')}
good={i for i in have if all(w.startswith('без подписи') for w in qc.bad.get(i,[])) and os.path.exists(S+f'img/plans/reno/{i}.webp')}
n=0;used=set()
for p in P['plans']:
    p.pop('reno',None);i=p['id'].replace('op5as6_','op6_')
    if i.endswith('a') and i[:-1] in have: i=i[:-1]
    if i in good: p['reno']=i;n+=1;used.add(i)
s=json.dumps(P,ensure_ascii=False,separators=(',',':')) if '": ' not in raw[:300] else json.dumps(P,ensure_ascii=False)
open(f,'w').write(s+('\n' if raw.endswith('\n') else ''))
for x in glob.glob(S+'img/plans/reno/*.webp'):
    if os.path.basename(x)[:-5] not in used: os.remove(x)
R={p['id'] for p in P['plans'] if p.get('reno')};fl=json.load(open('/home/claude/w/fl.json'))
print('планировок с ремонтом',n,'квартир',sum(a.get('id') in R for a in fl),'из',len(fl));print(collections.Counter(tuple(qc.bad.get(a.get('id'),['—'])) for a in fl if a.get('id') not in R).most_common(12))
