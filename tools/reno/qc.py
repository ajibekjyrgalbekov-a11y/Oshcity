import json,glob,os,sys,cv2,numpy as np,collections
P={p['id']:p for p in json.load(open('/home/claude/oshcity/site/data/plans.json'))['plans']};bad={}
for f in glob.glob('/home/claude/w/info/*.json'):
    i=os.path.basename(f)[:-5];d=json.load(open(f));p=P.get(i,{});w=[]
    if 'err' in d: bad[i]=['ошибка '+d['err'][:90]];continue
    ap=p.get('apt') or p.get('area') or 0;s=sum(a for t,a in d['rooms'] if t!='terrace');t=[t for t,_ in d['rooms']]
    if ap and not .84<s/ap<1.08: w.append(f'площадь {s:.0f}/{ap}')
    if None in t: w.append('без подписи %d'%t.count(None))
    if not d['win']: w.append('нет окон')
    if not d['ent']: w.append('нет входа')
    if not {'kitchen','studio'}&set(t): w.append('нет кухни')
    if not {'bath','wc'}&set(t): w.append('нет санузла')
    lr=sum(x in('living','bed') for x in t);lr=lr or ('studio' in t)
    if p.get('rooms') and lr!=p['rooms']: w.append(f'комнат {lr}/{p["rooms"]}')
    if w: bad[i]=w
if __name__=='__main__':
    n=len(glob.glob('/home/claude/w/info/*.json'));c=collections.Counter(x.split()[0]+' '+x.split()[1] if x[0]!='п' and x[0]!='к' else x.split()[0] for v in bad.values() for x in v);print(n,'с замечаниями',len(bad),c)
    print(dict(list(bad.items())[:40]))
    ids=sys.argv[1:] or [os.path.basename(f)[:-5] for f in sorted(glob.glob('/home/claude/oshcity/site/img/plans/reno/*.webp'),key=os.path.getmtime)[::12]][:15]
    C=np.full((400*3,400*5,3),255,np.uint8)
    for k,i in enumerate(ids[:15]):
        im=cv2.imread(f'/home/claude/oshcity/site/img/plans/reno/{i}.webp')
        if im is None: continue
        r=370/max(im.shape[:2]);o=cv2.resize(im,None,fx=r,fy=r,interpolation=cv2.INTER_AREA);y,x=k//5*400,k%5*400;C[y+22:y+22+o.shape[0],x:x+o.shape[1]]=o;cv2.putText(C,i,(x+4,y+15),0,.5,(0,0,0),1)
    cv2.imwrite('/home/claude/w/qc.png',C)
