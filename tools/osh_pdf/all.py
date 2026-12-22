import seg,vec,pickle,re,collections,os
from shapely.geometry import Point
AREA=re.compile(r'^\d{1,3},\d{1,2}$')
def terr(d):
    W=d['words'];o=[]
    for i,w in enumerate(W):
        if AREA.match(w[4]):
            prev=[x[4] for x in W[max(0,i-3):i]]
            if any(p.startswith('Террас') for p in prev[-2:]): o.append((float(w[4].replace(',','.')),(w[0]+w[2])/2,(w[1]+w[3])/2,w[3]-w[1],w[2]-w[0]))
    return o
R={}
for pn in [2,3,4,5,8]+list(range(12,32)):
    A=seg.assign_blocks(seg.analyze(pn));d=vec.page_data(pn);T=terr(d)
    # подписи террас рядом с выносками (того же кегля), не внутри чертежа
    R[pn]=dict(A=A,T=T)
    print('=== стр',pn,'выносок',len(A['callouts']),'без квартиры',sum(c['unit'] is None for c in A['callouts']),'террас',len(T))
    print('  метки',[(t,round(x),round(y)) for t,x,y in seg.labels(pn)])
    for c in A['callouts']:
        near=sorted((abs(t[1]-c['x'])+abs(t[2]-c['y']),t[0]) for t in T)[:2]
        print('  ',c['block'],c['area'],c['rooms'],(round(c['x']),round(c['y'])),c['unit'],[(round(a),b,round(b+c['area'],2)) for a,b in near] if T else '')
pickle.dump(R,open('/home/claude/w/R.pkl','wb'))
