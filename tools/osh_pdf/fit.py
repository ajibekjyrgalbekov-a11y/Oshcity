import pickle,json,glob,math,collections,sys
sys.path.insert(0,'/home/claude/w/pu')
R=pickle.load(open('/home/claude/w/R.pkl','rb'))
D={}
for f in glob.glob('/home/claude/oshcity/site/data/blocks/*.json'):
    j=json.load(open(f));D[j['b']]=j['apartments']
G={5:"0-1:x"} 
def rng(a,b): return list(range(a,b+1))
PH={
 3:{'14?':[]},
 13:{'83':rng(0,3),'82':rng(4,7),'86':rng(8,10),'81':rng(11,14),'84':rng(15,18),'87':rng(19,24),'85':rng(25,30)},
 15:{'59':rng(0,3),'61':rng(4,7),'56':rng(8,11),'54':rng(12,15),'55':rng(16,18),'60':rng(19,21),'53':rng(22,25),'57':rng(26,29),'62':rng(30,33),'58':rng(34,37)},
 17:{'98':rng(0,3),'96':rng(4,7),'97':rng(8,10),'102':rng(11,14),'101':rng(15,17),'95':rng(18,21),'99':rng(22,25),'103':rng(26,31),'100':rng(32,37)},
 21:{'133':rng(0,3),'132':rng(4,6),'131':rng(7,10),'134':rng(11,14),'129':rng(15,18),'128':rng(19,22),'130':rng(23,26),'127':rng(27,30)},
 23:{'71':rng(0,3),'70':rng(4,7),'69':rng(8,11),'63':rng(12,15),'64':rng(16,19),'65':rng(20,23),'66':rng(24,27),'72':rng(28,31),'67':rng(32,35),'68':rng(36,39)},
 25:{'89':rng(0,3),'93':rng(4,7),'92':rng(8,11),'90':rng(12,17),'88':rng(18,23),'94':rng(24,27),'91':rng(28,31)},
 27:{'105':rng(11,14),'106':rng(15,18),'104':rng(19,24),'112':rng(25,28),'107':rng(29,34),'108':rng(35,38)},
 31:{'141':rng(0,3),'140':rng(4,7),'135':rng(8,11),'136':rng(12,15),'137':rng(16,19),'142':rng(20,23),'138':rng(24,27),'139':rng(28,31)},
}
del PH[3]
PH[3]={'15':[0,1,2,3],'6':[4,5,6,7],'14':[8,9,10,11],'7':[12,13,14,15],'17':[16,17,18],'4':[19,20,21],'5':[22,23,24,25],'16':[26,27,28,29]}
PH[5]={'29':[0,1,2,3],'20':[4,5,6,7],'28':[8,9,10,11],'21':[12,13,14,15],'31':[16,17,18],'18':[19,20,21],'19':[22,23,24,25],'30':[26,27,28,29]}
def byunit(pn): return {c['unit']:c for c in R[pn]['A']['callouts']}
def terr(pn):
    # каждой выноске — ближайшая терраса (один к одному)
    cs=R[pn]['A']['callouts'];T=R[pn]['T'];o={}
    pr=sorted((abs(t[1]-c['x'])+abs(t[2]-c['y']),i,j) for i,c in enumerate(cs) for j,t in enumerate(T));uc=set();ut=set()
    for d,i,j in pr:
        if i in uc or j in ut or d>45: continue
        uc.add(i);ut.add(j);o[cs[i]['unit']]=T[j][0]
    return o
def order(pn,us):
    U=R[pn]['A']['units'];P=[U[u]['P'] for u in us]
    x0=min(p.bounds[0] for p in P);y0=min(p.bounds[1] for p in P);x1=max(p.bounds[2] for p in P);y1=max(p.bounds[3] for p in P)
    cx,cy=(x0+x1)/2,(y0+y1)/2
    return sorted(us,key=lambda u:math.atan2(U[u]['P'].representative_point().y*0+U[u]['P'].centroid.y-cy,U[u]['P'].centroid.x-cx)) # по часовой (ось y вниз)
def fits(ordr,area,flats):
    K=len(ordr);res=[]
    for d in(1,-1):
        for s in range(K):
            cost=sum(min(abs(area[ordr[(s+d*(n-1))%K]]-a)/a,.3) for n,a,r in flats if n<=K)+.3*sum(n>K for n,a,r in flats)
            res.append((round(cost/max(1,len(flats)),4),d,s))
    return sorted(res)
PH[19]={'115':rng(0,3),'114':rng(4,7),'118':rng(8,10),'113':rng(11,14),'116':rng(15,18),'119':rng(19,24),'117':rng(25,30)}
PH[28]={'121':rng(0,3),'125':rng(4,7),'124':rng(8,11),'122':rng(12,17),'120':rng(18,23),'126':rng(24,27),'123':rng(28,31)}
PHOF={b:(pn,us) for pn,m in PH.items() for b,us in m.items()}
for i in range(43,53): PHOF[str(i)]=PHOF[str(i+10)]
TYP={}
for pn in(2,8,12,16,18,20,22,24,26,29,30):
    g=collections.defaultdict(list)
    for c in R[pn]['A']['callouts']: g[c['block']].append(c['unit'])
    for b,us in g.items(): TYP[b]=(pn,us)
def split(b):
    A=D.get(b,[]);mx=max([a['f'] for a in A],default=0);low={(a['n'],a['a'],a['r']) for a in A if a['f']<mx}
    top={(a['n'],a['a'],a['r']) for a in A if a['f']==mx and a['a']>=95}-low
    return sorted(low|({(a['n'],a['a'],a['r']) for a in A}-top)),sorted(top)
