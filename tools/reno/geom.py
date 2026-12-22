from geo0 import *
import numpy as np,cv2,re
from shapely.geometry import Polygon,Point,LineString,box,MultiPolygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from shapely.prepared import prep
PC={}
def page(pn):
    """чёрные линии, дуги, заливки бетона, подписи — в пунктах страницы"""
    if pn in PC: return PC[pn]
    f=f'/home/claude/w/cache3/{pn}.pkl';os.makedirs('/home/claude/w/cache3',exist_ok=True)
    if os.path.exists(f): PC[pn]=pickle.load(open(f,'rb'));return PC[pn]
    pg=B.PG(pn);L=[];C=[];K=[];wet=[]
    for g in pg.get_drawings():
        c=g.get('color');w=g.get('width') or 0
        if g['type'] in('s','fs') and c:
            if max(c)<.05:
                for i in g['items']:
                    if i[0]=='l': L.append((i[1].x,i[1].y,i[2].x,i[2].y,w))
                    elif i[0]=='c': C.append([(q.x,q.y) for q in i[1:5]])
                    elif i[0]=='re':
                        q=i[1];P=[(q.x0,q.y0),(q.x1,q.y0),(q.x1,q.y1),(q.x0,q.y1)]
                        for a in range(4): L.append((*P[a],*P[(a+1)%4],w))
        if g['type'] in('f','fs') and g.get('fill') and max(g['fill'])<.05 and (g.get('fill_opacity') or 1)>.8:
            K+= [p for p in B.vec.path_polys(g)] if hasattr(B,'vec') else []
    W=[(w[4],(w[0]+w[2])/2,(w[1]+w[3])/2) for w in pg.get_text('words')]
    PC[pn]=dict(L=L,C=C,K=K,W=W,LT=None);pickle.dump(PC[pn],open(f,'wb'));return PC[pn]
S=50
def bez(c,t): a,b,d,e=map(np.array,c);return (1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*d+t**3*e
def circ(a,b,c):
    ax,ay=a;bx,by=b;cx,cy=c;d=2*(ax*(by-cy)+bx*(cy-ay)+cx*(ay-by))
    if abs(d)<1e-9: return None
    A,B_,C=ax*ax+ay*ay,bx*bx+by*by,cx*cx+cy*cy
    return np.array([(A*(by-cy)+B_*(cy-ay)+C*(ay-by))/d,(A*(cx-bx)+B_*(ax-cx)+C*(bx-ax))/d])
WETW={'Ванная':'bath','Сан':'wc','узел':'wc','С/У':'wc','Санузел':'wc','Балкон':'balcony','Терраса':'terrace','Лоджия':'balcony'}
DRY=(('Гостин','living'),('Спальн','bed'),('Кухн','kitchen'),('Коридор','hall'),('Холл','hall'),('Прихож','hall'),('Гардероб','ward'),('Кабинет','bed'),('Детск','bed'))
def geom(pid):
    p,pn,u,t=key(pid);k=B.mpt(pn);U=B.AA(pn)['units'][u]['P'];P=page(pn)
    x0,y0,x1,y1=U.bounds;m=3.2*k;x0-=m;y0-=m;x1+=m;y1+=m
    if t: x0-=3*k;y0-=3*k;x1+=3*k;y1+=3*k
    q=lambda x,y:((x-x0)/k,(y-y0)/k);WW,HH=(x1-x0)/k,(y1-y0)/k
    tr=lambda g:Polygon([q(*c) for c in g.exterior.coords],[[q(*c) for c in r.coords] for r in g.interiors])
    I=lambda x,y,X,Y:max(x,X)>x0 and min(x,X)<x1 and max(y,Y)>y0 and min(y,Y)<y1
    L=[(*q(a,b),*q(c,d),w/k) for a,b,c,d,w in P['L'] if I(a,b,c,d)];L=[l for l in L if math.hypot(l[2]-l[0],l[3]-l[1])>.11]
    K=[tr(g) for g in P['K'] if I(*g.bounds)];W=[(w,*q(a,b)) for w,a,b in P['W'] if x0<a<x1 and y0<b<y1]
    dry=[tr(g).buffer(0) for g in getattr(U,'geoms',[U])];dry=[g for g in dry if g.area>.8]
    rooms=[]
    for g in dry:
        ty=[v for w,a,b in W for s,v in DRY if w.startswith(s) and g.buffer(.1).contains(Point(a,b))]
        ty=[v for v in ty if v!='hall'] or ty
        rooms.append(dict(P=g,t=ty[0] if ty else None))
    # мокрые комнаты и балконы: заливка от подписи до чёрных линий
    im=np.zeros((int(HH*S)+2,int(WW*S)+2),np.uint8)
    for a,b,c,d,w in L: cv2.line(im,(round(a*S),round(b*S)),(round(c*S),round(d*S)),255,2)
    for g in K: cv2.fillPoly(im,[np.int32(np.array(g.exterior.coords)*S)],255)
    for g in dry: cv2.fillPoly(im,[np.int32(np.array(g.exterior.coords)*S)],255)
    wet=[];seen=im.copy()
    for w,a,b in W:
        if w not in WETW: continue
        best=None
        for dx,dy in((0,.35),(0,-.35),(.35,0),(-.35,0),(0,.6),(.6,0),(-.6,0),(0,-.6),(0,0)):
            X,Y=round((a+dx)*S),round((b+dy)*S)
            if not(0<=X<im.shape[1] and 0<=Y<im.shape[0]) or im[Y,X]: continue
            mk=np.zeros((im.shape[0]+2,im.shape[1]+2),np.uint8);n,_,_,r=cv2.floodFill(im.copy(),mk,(X,Y),128,flags=4|(255<<8)|cv2.FLOODFILL_MASK_ONLY)
            ar=n/S/S
            if (.6<ar<(60 if WETW[w]=='terrace' else 11)) and r[0]>0 and r[1]>0 and r[0]+r[2]<im.shape[1] and r[1]+r[3]<im.shape[0] and (best is None or ar>best[0]): best=(ar,mk[1:-1,1:-1])
        if best is None: continue
        # заделываем щели от линий приборов
        M=cv2.morphologyEx(best[1],cv2.MORPH_CLOSE,np.ones((9,9)));cs,_=cv2.findContours(M,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE);c=max(cs,key=cv2.contourArea)
        g=Polygon((cv2.approxPolyDP(c,1.6,True)[:,0]+.5)/S).buffer(0).buffer(.02,join_style=2)
        if any(o['P'].intersection(g).area>.4*min(g.area,o['P'].area) for o in wet):
            o=max(wet,key=lambda o:o['P'].intersection(g).area)
            if g.area>o['P'].area: o['P']=g
            continue
        wet.append(dict(P=g,t=WETW[w]))
    # двери
    doors=[]
    for c in P['C']:
        if not I(*c[0],*c[3]): continue
        a,b,d=[np.array(q(*bez(c,s))) for s in(0,.5,1)];h=circ(a,b,d)
        if h is None: continue
        r=np.hypot(*(a-h))
        if not .28<r<1.25 or np.hypot(*(a-d))<.45*r: continue
        doors.append((h,a,d,r))
    allr=rooms+wet;res=[]
    un=unary_union([r['P'] for r in allr])
    bds=[unary_union([r['P'].exterior for r in allr])]
    for h,a,d,r in doors:
        f=lambda e:sum(min(Point(h+(e-h)*s).distance(bd) for bd in bds) for s in(.3,.5,.7,.9))
        cl,op=(a,d) if f(a)<f(d) else (d,a);mid=(h+cl)/2;v=(cl-h)/r;n=np.array([-v[1],v[0]])
        if any(np.hypot(*(mid-x['mid']))<.12 for x in res): continue
        def at(s):
            for z in(.12,.2,.3,.42):
                z_=Point(mid+n*s*z)
                for i,R_ in enumerate(allr):
                    if R_['P'].contains(z_): return i
            return None
        res.append(dict(h=h,c=cl,o=op,r=r,mid=mid,n=n,ab=(at(1),at(-1))))
    N=len(rooms);use=set(range(N));ch=True
    while ch:
        ch=False
        for x in res:
            i,j=x['ab']
            for i,j in((i,j),(j,i)):
                if i in use and j is not None and j not in use and (allr[i]['t'] not in('balcony','terrace')): use.add(j);ch=True
    # терраса/балкон без дуги двери: прилегают длинной стороной только к нашей квартире
    keep=[allr[i] for i in sorted(use)];idx={i:n for n,i in enumerate(sorted(use))}
    D_=[]
    for x in res:
        i,j=x['ab'];i,j=idx.get(i),idx.get(j)
        if i is None and j is None: continue
        D_.append(dict(x,ab=(i,j)))
    un=unary_union([r['P'] for r in keep]);env=un.buffer(.62,join_style=2).buffer(-.42,join_style=2)
    if env.geom_type!='Polygon': env=max(env.geoms,key=lambda g:g.area)
    env=Polygon(env.exterior)
    # окна: две и больше параллельные тонкие линии внутри наружной стены
    zone=env.buffer(.35,join_style=2).difference(un.buffer(-.02));pz=prep(zone);dry_=prep(un.buffer(-.05));cand=[]
    for a,b,c,d,w in L:
        l=math.hypot(c-a,d-b)
        if not .45<l<4.2: continue
        if w>.02: continue
        if pz.contains(Point((a+c)/2,(b+d)/2)) and LineString([(a,b),(c,d)]).intersection(zone).length>.85*l: cand.append((np.array([a,b]),np.array([c,d]),l,w))
    # окно = 3 и более совпадающих тонких линии
    win=[];used=[False]*len(cand)
    for i,(a,b,l,w) in enumerate(cand):
        if used[i]: continue
        v=(b-a)/l;n=np.array([-v[1],v[0]]);gr=[i]
        for j,(c,d,m_,_) in enumerate(cand):
            if j==i or used[j]: continue
            s0,s1=sorted((np.dot(c-a,v),np.dot(d-a,v)));o0,o1=np.dot(c-a,n),np.dot(d-a,n)
            if abs(o0-o1)<.03 and .01<abs(o0)<.4 and abs(s0)<.14 and abs(s1-l)<.14: gr.append(j)
        need=2 if 0<w<.02 else 3
        if len(gr)>=need:
            for j in gr: used[j]=True
            of=[np.dot(cand[j][0]-a,n) for j in gr];o=(min(of)+max(of))/2;win.append((a+n*o,b+n*o,n))
    W2=[];oth=[tr(z_) for i_,o_ in enumerate(B.AA(pn)['units']) if i_!=u for z_ in getattr(o_['P'],'geoms',[o_['P']]) if I(*z_.bounds)]
    for a,b,n in win:
        md=(a+b)/2
        if any(np.hypot(*(md-(c+d)/2))<.45 for c,d,_ in W2): continue
        sd=None
        for s_ in(1,-1):
            for z in(.25,.4,.6):
                for i,R_ in enumerate(keep):
                    if R_['P'].contains(Point(md+n*s_*z)): sd=(i,n*s_);break
                if sd: break
            if sd: break
        if sd and keep[sd[0]]['t'] not in('bath','wc') and not any(LineString([a,b]).buffer(.3).contains(Point(x['mid'])) for x in D_):
            # наружу от окна не должно быть своей комнаты (кроме балкона)
            back=[R_['t'] for R_ in keep for z in(.3,.5) if R_['P'].contains(Point(md-sd[1]*z))]
            out_=[Point(md-sd[1]*z) for z in(.45,.7,.95)]
            nb=any(o_.contains(q_) for o_ in oth for q_ in out_)
            con=any(k_.buffer(.03).contains(Point(a+(b-a)*z)) for k_ in K for z in(.25,.5,.75))
            if all(t in('balcony','terrace') for t in back) and not nb and not con: W2.append((a,b,sd))
    return dict(win=W2,id=pid,plan=p,rooms=keep,doors=D_,env=env,un=un,cand=cand,W=W,size=(WW,HH),K=K,L=L)
if __name__=='__main__':
    from PIL import Image,ImageDraw
    ids=sys.argv[1:];C={'living':'#e9c46a','bed':'#8ab6d6','kitchen':'#e76f51','hall':'#cfcfcf','bath':'#2a9d8f','wc':'#79c9bd','balcony':'#b5d99c','terrace':'#7fb069',None:'#ff00ff','ward':'#b9a'}
    Z=70;out=[]
    for pid in ids:
        g=geom(pid);im=Image.new('RGB',(int(g['size'][0]*Z),int(g['size'][1]*Z)),'white');d=ImageDraw.Draw(im)
        z=lambda c:[(x*Z,y*Z) for x,y in c]
        d.polygon(z(g['env'].exterior.coords),fill='#444')
        for r in g['rooms']: d.polygon(z(r['P'].exterior.coords),fill=C[r['t']])
        for a,b,l,w in g['cand']: d.line(z([a,b]),fill='#00f',width=1)
        for x in g['doors']: d.line(z([x['h'],x['c']]),fill='red',width=6);d.line(z([x['h'],x['o']]),fill='#a00',width=2)
        d.text((5,5),pid+' '+str([ (r['t'],round(r['P'].area,1)) for r in g['rooms']]),fill='black');im.thumbnail((640,640));out.append(im)
    W_=Image.new('RGB',(1950,650*((len(out)+2)//3)),'white')
    for i,o in enumerate(out): W_.paste(o,(i%3*650,i//3*650))
    W_.save('/home/claude/w/geom.png')
