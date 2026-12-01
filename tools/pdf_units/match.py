import vec
import pickle,json,math,collections,itertools,re
IDX=pickle.load(open(vec.CACHE+'/idx.pkl','rb'))
CFGB={}
src=open(vec.SITE_ROOT+'/js/config.js').read()
for b,lot in re.findall(r'"([\d/]+)":\s*\{\s*lot:\s*"(\d+)"',src): CFGB[b]=lot
LOTPAGES={'3':[2,3],'4':[4,5],'13':[8],'18':[12,15],'19':[13,14],'20':[16,17],'21':[18,19],'22':[20,21],'28':[22,23],'29':[24,25],'30':[26,27],'31':[28,29]}
PDFBLOCK={'14':'14','28':'28'}  # lot3/4: DB 14 -> PDF section 14 (identical sections 6,7,14,15); DB 28 PH only
# genplan local index (type) per lot
LOCAL={}
ALL=[]
for pn,A in IDX.items():
    for i,c in enumerate(A['callouts']):
        if c['unit'] is None: continue
        u=A['units'][c['unit']]
        c2=dict(pn=pn,i=i,block=c['block'],area=c['area'],rooms=c['rooms'],unit=c['unit'],ratio=u['area_pt']*A['scale']/c['area'] if A['scale'] else None)
        ALL.append(c2)
def angle_fit(pn,block,flats):
    A=IDX[pn];us=[(k,c) for k,c in enumerate(A['callouts']) if c['block']==block and c['unit'] is not None]
    if len(us)<2: return None
    pts=[A['units'][c['unit']]['P'].centroid for k,c in us]
    cx=sum(p.x for p in pts)/len(pts);cy=sum(p.y for p in pts)/len(pts)
    order=sorted(range(len(us)),key=lambda j: math.atan2(pts[j].y-cy,pts[j].x-cx))
    K=len(order);best=None
    for s in range(K):
        for d in (1,-1):
            cost=0
            for n,a in flats.items():
                j=order[(s+d*(n-1))%K];cost+=min(abs(us[j][1]['area']-a),5)
            if best is None or cost<best[0]: best=(cost,s,d)
    cost,s,d=best
    return {n:us[order[(s+d*(n-1))%K]][0] for n in range(1,K+1)},cost
