import sys,json,re,os,math
sys.path.insert(0,'/home/claude/w');sys.path.insert(0,'/home/claude/w/pu')
from fit import *
import pymupdf
from PIL import Image,ImageDraw
from shapely.ops import unary_union
SITE='/home/claude/oshcity/site';doc=pymupdf.open('/home/claude/w/osh.pdf')
for pn in(24,29):   # подпись «77,90м2» без пробела — добавляем квартиру вручную
    A=R[pn]['A'];b={24:'89',29:'121'}[pn]
    if not any(c['unit']==0 for c in A['callouts']):
        A['callouts'].append(dict(area=77.9,rooms=2,unit=0,block=b,x=0,y=0));TYP[b][1].append(0)
CAN=[(50.44,109.77),(51.17,112.25),(51.06,111.97),(44.54,62.53),(47.2,68.38),(105.87,68.16),(52.5,74.02),(100.45,68.59),(68.8,70.36),(45.32,68.85),(79.92,85.93),(51.42,108.38),(85.37,85.93),(85.18,85.55),(50.81,54.17),(55.14,47.47),(42.58,43.44),(43.44,56.66),(45.05,63.52),
 (106.65,134.6),(107.61,135.98),(119.38,143.99),(104.95,142.08),(178.87,111.57),(102.1,111.57),(193.54,116.85),(114.94,116.85),(131.99,154.97),(104.26,140.82),(141.82,140.27),(149.21,101.11),(136.52,143.57),(137.54,100.08),(110.96,142.04),(111.2,143.56)]
def seq(pn,us,ph):
    U=byunit(pn);t=terr(pn) if ph else {};ar={u:round(U[u]['area']+t.get(u,0),2) for u in us};o=order(pn,us);K=len(o);H=[]
    for s in range(K):
        a,b,z=ar[o[s]],ar[o[(s+1)%K]],ar[o[s-1]]
        for x,y in CAN:
            if abs(a-x)<.02 and abs(b-y)<.02:
                if (x,y)==(43.44,56.66) and (abs(z-42.58)>.02 or abs(ar[o[(s+2)%K]]-61.21)>.02): continue
                if (x,y)==(42.58,43.44) and abs(ar[o[(s+3)%K]]-55.28)>.02: continue
                H.append(s)
    if (len(set(H))!=1): return None,ar,o,H
    s=H[0];return [o[(s+i)%K] for i in range(K)],ar,o,H
def mask_of(A,ui,ph=False):
    k=min(1.6,math.sqrt(.0187/A['scale']))
    U=A['units'][ui]['P'];others=[u['P'] for k,u in enumerate(A['units']) if k!=ui and u['P'].distance(U)<30 and u['P'].area>1 and not U.contains(u['P'].centroid)]
    oth=unary_union(others) if others else None
    M=U.buffer(8*k,join_style=2).buffer(-5*k,join_style=2)
    if ph or len(getattr(U,'geoms',[U]))>1: M=unary_union([M,U.convex_hull.buffer(3*k,join_style=2)])
    if oth is not None: M=M.difference(oth.buffer(.6*k))
    return unary_union([g for g in getattr(M,'geoms',[M]) if g.intersects(U)])
def render(pn,ui,pid,ph):
    A=R[pn]['A'];M=mask_of(A,ui,ph);k=min(1.6,math.sqrt(.0187/A['scale']))
    x0,y0,x1,y1=M.bounds
    pad=(math.sqrt(abs(M.area))*.10 if ph else 5*k)
    x0-=pad;y0-=pad;x1+=pad;y1+=pad
    S=min(45,1050/max(x1-x0,y1-y0))
    pix=doc[pn-1].get_pixmap(matrix=pymupdf.Matrix(S,S),clip=pymupdf.Rect(x0,y0,x1,y1))
    im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples);mk=Image.new('L',im.size,0);dr=ImageDraw.Draw(mk)
    for g in getattr(M,'geoms',[M]): dr.polygon([((x-x0)*S,(y-y0)*S) for x,y in g.exterior.coords],fill=255)
    im=Image.composite(im,Image.blend(im,Image.new('RGB',im.size,'white'),.72 if ph else .88),mk)
    im.save(f'{SITE}/img/plans/new/{pid}.webp',quality=82,method=6);w,h=im.size
    im.thumbnail((560,560),Image.Resampling.LANCZOS);im.save(f'{SITE}/img/plans/new/thumb/{pid}.webp',quality=80,method=6)
    return w,h
cfg=open(SITE+'/js/config.js').read();CB=set(re.findall(r'"([\d/]+)":\s*\{\s*lot:',cfg))
ALT={'81':'95','82':'98','83':'98','84':'99','85':'100','86':'101','87':'103'}
plans={};pos={};seen={}
def add(kind,b,pn,us,rev=False):
    ph=kind=='p';s,ar,o,H=seq(pn,us,ph)
    if s is None: print('НЕТ НАЧАЛА',kind,b,pn,[ar[x] for x in o],H);return
    if b in('89','121'): s=[s[0]]+s[1:];s=s[::-1]   # по площадям в базе счёт обратный
    U=byunit(pn);t=terr(pn) if ph else {}
    sig=(kind,tuple((ar[u],U[u]['rooms']) for u in s))
    if sig not in seen:
        k=f"o{kind}{b}";ids=[]
        for n,u in enumerate(s,1):
            pid=f'{k}_{n}';p=dict(id=pid,rooms=U[u]['rooms'],area=50.8 if ar[u]==52.8 else ar[u])
            if ph and t.get(u): p.update(apt=U[u]['area'],terrace=t[u])
            plans[pid]=(p,pn,u,ph);ids.append(pid)
        seen[sig]=ids
    pos.setdefault(b,{})[kind]=seen[sig]
for b in sorted(CB,key=lambda x:(int(x.split('/')[0]),x)):
    if b in('18','19','20','28','29','30','31'): pos.setdefault(b,{})['t']=[f'l4own_{b}_{i}' for i in range(1,8) if os.path.exists(f'{SITE}/img/plans/new/l4own_{b}_{i}.webp')]
    else:
        tb=ALT.get(b,b)
        if tb in TYP: add('t',b,*TYP[tb])
    if b in PHOF: add('p',b,*PHOF[b])
if __name__=='__main__':
    print('чертежей',len(plans),'блоков',len(pos))
    data=json.load(open(SITE+'/data/plans.json'));data['plans']=[p for p in data['plans'] if not re.match(r'^o[tp]\d',p['id'])]
    for pid,(p,pn,u,ph) in plans.items():
        w,h=render(pn,u,pid,ph);p.update(img=f'img/plans/new/{pid}.webp',thumb=f'img/plans/new/thumb/{pid}.webp',w=w,h=h);data['plans'].append(p)
    data['byBlockPos']=pos
    json.dump(data,open('/home/claude/w/plans_new.json','w'),ensure_ascii=False)
