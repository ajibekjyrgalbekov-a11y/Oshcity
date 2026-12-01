import vec
"""Write matched PDF unit drawings into the site: images + plans.json byBlockUnit entries + report."""
import pickle,json,math,collections,os
import gen
res=pickle.load(open(vec.CACHE+'/match.pkl','rb'))
SITE=vec.SITE_ROOT
gen.OUT=SITE+'/img/plans/new'
os.makedirs(gen.OUT+'/thumb',exist_ok=True)
units={}
for r in res:
    if r['ch']:
        c=r['ch']['c'];units.setdefault((c['pn'],c['unit']),c)
pids={};plans=[]
for (pn,ui),c in sorted(units.items()):
    pid=f"pdf{pn:02d}_b{c['block']}_{int(round(c['area']*100))}"
    while pid in pids.values(): pid+='m'
    pids[(pn,ui)]=pid
    w,h=gen.render(pn,ui,pid)
    plans.append(dict(id=pid,rooms=c['rooms'],area=c['area'],img=f"img/plans/new/{pid}.webp",thumb=f"img/plans/new/thumb/{pid}.webp",w=w,h=h))
path=SITE+'/data/plans.json'
data=json.load(open(path,encoding='utf-8'))
data['plans']=[p for p in data['plans'] if not p['id'].startswith('pdf')]+plans
bu=data.setdefault('byBlockUnit',{})
for b in list(bu):
    for k in list(bu[b]):
        if bu[b][k].get('src')=='pdf': del bu[b][k]
SHORT={'exact block':'block','same block, nearest area':'block-area','same-type block':'type'}
added=0;rep=[]
for r in res:
    o=r['o'];ch=r['ch']
    if not ch: continue
    key=f"{o['n']}/{o['a']:.2f}/{o['r']}"
    ent=bu.setdefault(o['b'],{})
    if key in ent and ent[key].get('src')!='pdf': continue
    e={'plan':pids[(ch['c']['pn'],ch['c']['unit'])],'typical':True,'src':'pdf','match':SHORT[ch['rule']]}
    d=abs(ch['diff'])
    if d>2 or o['r'] not in (1,2,3): e['tol']=math.ceil(d*100+1)/100
    if key not in ent: added+=1
    ent[key]=e
open(path,'w',encoding='utf-8').write(json.dumps(data,ensure_ascii=False,indent=1)+'\n')
print('plans',len(plans),'keys',added)
