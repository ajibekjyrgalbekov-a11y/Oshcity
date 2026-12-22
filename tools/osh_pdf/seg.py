import vec, re, statistics, collections
YEL={(1.0,1.0,0.0),(0.98,0.96,0.04)}
def ceq(a,b): return a==b or (a in YEL and b in YEL)
from shapely.geometry import Point, box
from shapely.strtree import STRtree
from shapely.ops import unary_union
AREA=re.compile(r'^\d{2,3},\d{1,2}$')
def callouts(d):
    W=d['words'];out=[]
    for i,w in enumerate(W):
        if AREA.match(w[4]):
            prev=[x[4] for x in W[max(0,i-5):i]]
            if 'ком.' in prev:
                j=max(k for k in range(max(0,i-5),i) if W[k][4]=='ком.')
                r=W[j-1][4] if j>0 else '?'
                out.append(dict(area=float(w[4].replace(',','.')),rooms=int(r) if r.isdigit() else None,
                    x=(w[0]+w[2])/2,y=(w[1]+w[3])/2,h=w[3]-w[1],bbox=w[:4]))
    return out
def scale(d):
    rooms=[f for f in d['fills']]
    W=d['words'];rs=[]
    for i,w in enumerate(W[:-1]):
        if AREA.match(w[4]) and W[i+1][4]=='м2' and (w[3]-w[1])<3.2 and 'ком.' not in [x[4] for x in W[max(0,i-5):i]]:
            pt=Point((w[0]+w[2])/2,(w[1]+w[3])/2)
            for c,o,P in rooms:
                if P.contains(pt) and P.area>20:
                    rs.append(float(w[4].replace(',','.'))/P.area);break
    return statistics.median(rs) if rs else None, len(rs)

def labels(pn):
    p=vec.doc()[pn-1];res=[]
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines',[]):
            for s in l['spans']:
                t=s['text'].strip()
                if t.isdigit() and s['size']>6:
                    x0,y0,x1,y1=s['bbox'];res.append((t,(x0+x1)/2,(y0+y1)/2))
    return res

def analyze(pn, gap=1.6):
    d=vec.page_data(pn)
    cos=[c for c in callouts(d) if c['area']>=35]
    # callout boxes: fills containing a callout point
    rooms=[];boxes=[]
    for col,op,P in d['fills']:
        if P.area<4: continue
        hit=[c for c in cos if P.buffer(1).contains(Point(c['x'],c['y']))]
        if hit and P.area<1500 and (P.bounds[2]-P.bounds[0]<80):
            for c in hit: c['color']=col; c['box']=P
            boxes.append(P); continue
        rooms.append(dict(col=col,P=P))
    for c in cos:
        if 'color' in c: continue
        pt=Point(c['x'],c['y'])
        for col,P in d['oboxes']:
            if P.buffer(1).contains(pt): c['raw']=col; c['box']=P; break
    pal=sorted(set(r['col'] for r in rooms))
    for c in cos:
        if c.get('raw') is None: continue
        def dist(q):
            return min(sum((1-a*(1-x)-y)**2 for x,y in zip(q,c['raw'])) for a in (0.25,0.5))
        best=min(pal,key=dist)
        if dist(best)<0.004: c['color']=best
    for c in cos:
        if c.get('color') is not None and c['color'] not in pal:
            best=min(pal,key=lambda q: sum((a-b)**2 for a,b in zip(q,c['color'])))
            if sum((a-b)**2 for a,b in zip(best,c['color']))<0.01: c['color']=best
    # footprints
    fp=unary_union([r['P'].buffer(5) for r in rooms])
    fps=list(getattr(fp,'geoms',[fp]))
    fps=[f for f in fps if f.area>800]
    labs=labels(pn)
    feet=[]
    for f in fps:
        best=min(labs,key=lambda l: f.distance(Point(l[1],l[2]))) if labs else None
        feet.append(dict(P=f,label=best[0] if best else None,ldist=f.distance(Point(best[1],best[2])) if best else 0))
    # units: cluster rooms by color and gap
    n=len(rooms);par=list(range(n))
    def find(i):
        while par[i]!=i: par[i]=par[par[i]]; i=par[i]
        return i
    tree=STRtree([r['P'] for r in rooms])
    for i,r in enumerate(rooms):
        for j in tree.query(r['P'].buffer(gap)):
            j=int(j)
            if j>i and rooms[j]['col']==r['col'] and r['P'].distance(rooms[j]['P'])<=gap:
                par[find(i)]=find(j)
    groups=collections.defaultdict(list)
    for i in range(n): groups[find(i)].append(i)
    units=[]
    for g in groups.values():
        U=unary_union([rooms[i]['P'] for i in g])
        units.append(dict(col=rooms[g[0]]['col'],P=U,area_pt=sum(rooms[i]['P'].area for i in g),nrooms=len(g)))
    for u in units:
        c=u['P'].centroid
        u['foot']=min(range(len(feet)),key=lambda k: feet[k]['P'].distance(c)) if feet else None
    # callout -> unit: same color, one-to-one, greedy by distance with area sanity check
    sc=scale(d)[0]
    if sc is None:
        rs=[]
        for c in cos:
            if c.get('color') is None: continue
            pt=c.get('box',Point(c['x'],c['y']))
            cand=sorted(((u['P'].distance(pt),k,u) for k,u in enumerate(units) if ceq(u['col'],c['color'])),key=lambda t:t[:2])
            if cand and cand[0][0]<15: rs.append(c['area']/cand[0][2]['area_pt'])
        sc=statistics.median(rs)*0.82 if rs else None
    pairs=[]
    for i,c in enumerate(cos):
        c['unit']=None;c['udist']=None;c['foot']=None
        if c.get('color') is None: continue
        pt=c.get('box',Point(c['x'],c['y']))
        for k,u in enumerate(units):
            if not ceq(u['col'],c['color']): continue
            dd=u['P'].distance(pt)
            if dd>60: continue
            ratio=u['area_pt']*sc/c['area'] if sc else 0.8
            if not (0.45<=ratio<=1.08): continue
            pairs.append((dd,i,k))
    pairs.sort();usedc=set();usedu=set()
    for dd,i,k in pairs:
        if i in usedc or k in usedu: continue
        usedc.add(i);usedu.add(k);c=cos[i]
        c['unit']=k;c['udist']=dd;c['foot']=units[k]['foot']
    for i,c in enumerate(cos):
        if c['unit'] is not None or c.get('color') is None or not sc: continue
        pt=c.get('box',Point(c['x'],c['y']))
        cand=sorted((u['P'].distance(pt),k) for k,u in enumerate(units) if k not in usedu and ceq(u['col'],c['color']) and u['P'].distance(pt)<45)
        acc=[];ap=0
        for dd,k in cand:
            if acc and min(units[k]['P'].distance(units[j]['P']) for j in acc)>6: continue
            acc.append(k);ap+=units[k]['area_pt']
            if 0.45<=ap*sc/c['area']<=1.08:
                U=unary_union([units[j]['P'] for j in acc])
                units.append(dict(col=c['color'],P=U,area_pt=ap,nrooms=sum(units[j]['nrooms'] for j in acc),foot=units[acc[0]]['foot'],merged=True))
                for j in acc: usedu.add(j)
                k2=len(units)-1;usedu.add(k2);c['unit']=k2;c['udist']=cand[0][0];c['foot']=units[k2]['foot'];break
            if ap*sc/c['area']>1.08: break
    # attach orphan fragments to an adjacent assigned unit of the same colour
    owner={c['unit']:c for c in cos if c['unit'] is not None}
    for k,u in enumerate(units):
        if k in owner or k in usedu or u.get('merged'): continue
        best=None
        for j,c in owner.items():
            v=units[j]
            if not ceq(v['col'],u['col']): continue
            dd=v['P'].distance(u['P'])
            if dd<=6 and sc and (v['area_pt']+u['area_pt'])*sc/c['area']<=1.05 and (best is None or dd<best[0]): best=(dd,j)
        if best:
            j=best[1];v=units[j]
            v['P']=unary_union([v['P'],u['P']]);v['area_pt']+=u['area_pt'];v['nrooms']+=u['nrooms'];v['frag']=True;usedu.add(k)
    return dict(pn=pn,callouts=cos,units=units,feet=feet,rooms=rooms,scale=sc)

RELABEL={12:{str(i):str(i+10) for i in range(43,53)}}
def assign_blocks(A):
    labs=labels(A['pn']); rl=RELABEL.get(A['pn'],{})
    labs=[(rl.get(t,t),x,y) for t,x,y in labs if 1<=int(t)<=200]
    feet=A['feet']
    lf=collections.defaultdict(list)
    for t,x,y in labs:
        if feet:
            k=min(range(len(feet)),key=lambda k: feet[k]['P'].distance(Point(x,y))); lf[k].append((t,x,y))
    for k,f in enumerate(feet):
        if lf.get(k) or f['P'].area<3000 or not labs: continue
        t,x,y=min(labs,key=lambda l: f['P'].distance(Point(l[1],l[2])))
        for kk in list(lf):
            lf[kk]=[l for l in lf[kk] if l[0]!=t]
        lf[k]=[(t,x,y)]
    for u in A['units']:
        c=u['P'].centroid
        cand=lf.get(u['foot']) or labs
        if not cand: u['block']=None; continue
        t,x,y=min(cand,key=lambda l:(l[1]-c.x)**2+(l[2]-c.y)**2)
        u['block']=t
    # refine: k-means style reassignment to nearest block centre within the same footprint
    for it in range(4):
        cen={}
        for b in set(u['block'] for u in A['units'] if u['block']):
            us=[u for u in A['units'] if u['block']==b]
            tw=sum(u['P'].area for u in us)
            cen[b]=(sum(u['P'].centroid.x*u['P'].area for u in us)/tw,sum(u['P'].centroid.y*u['P'].area for u in us)/tw)
        fb=collections.defaultdict(set)
        for u in A['units']:
            if u['block']: fb[u['foot']].add(u['block'])
        for u in A['units']:
            c=u['P'].centroid;cands=fb.get(u['foot']) or []
            if len(cands)>1: u['block']=min(cands,key=lambda b:(cen[b][0]-c.x)**2+(cen[b][1]-c.y)**2)
    for c in A['callouts']:
        c['block']=A['units'][c['unit']]['block'] if c['unit'] is not None else None
    return A
