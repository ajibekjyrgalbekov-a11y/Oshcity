from geom import *
from shapely import affinity
import random,json
Z=110
rng=np.random.default_rng(7)
def spr(n):
    return cv2.imread(f'/home/claude/w/spr/{n}.png',-1)
def rot(im,k): return np.rot90(im,k).copy()
def trim(im):
    ys,xs=np.where(im[...,3]>60);return im[ys.min():ys.max()+1,xs.min():xs.max()+1]
I=cv2.imread('/home/claude/w/nat.jpg')
def opaque(c): return np.dstack([c,np.full(c.shape[:2],255,np.uint8)])
SP={n:trim(spr(n)) for n in('sofa','chair_arm','coffee','dining','plant1','plant2','plant3','lamp','bed','night1','night2','shoes','mat','runner','table2','fridge','toilet','washer','basket','bath','bchair','btable','bplant','tv')}
class Im(np.ndarray):
    def __array_finalize__(s,o): s.nm=getattr(o,'nm',None)
def named(a,n): a=np.ascontiguousarray(a).view(Im);a.nm=n;return a
SP['dresser']=rot(trim(spr('dresser')),3);SP['sink']=rot(trim(spr('sink')),3);SP['vanity']=rot(trim(spr('vanity')),3)
q=I[648:766,848:1038].copy();q[:56,:36]=q[:56,36:72][:,::-1];q=np.hstack([q[:,::-1],q]);SP['rug']=opaque(np.vstack([q[::-1],q]))
SP['hob']=opaque(I[1147:1186,993:1064]);SP['ksink']=opaque(I[1150:1202,803:870])
pat=I[1141:1185,872:988];PAT=np.vstack([np.hstack([pat,pat[:,::-1]]),np.hstack([pat[::-1],pat[::-1,::-1]])])
for k_ in list(SP): SP[k_]=named(SP[k_],k_)
WD=I[1380:1600,490:544]
def tex_wood(h,w,base=(84,124,170),ang=0):
    H,W=(h,w) if not ang else (w,h);o=np.zeros((H,W,3),np.float32);pw=int(.15*Z);y=0
    while y<H:
        x=-int(rng.integers(0,int(1.4*Z)))
        while x<W:
            l=int(rng.uniform(1.0,2.0)*Z);c=np.array(base)*rng.uniform(.92,1.07);a,b=max(0,x),min(W,x+l)
            if b>a:
                hh=min(H,y+pw)-y;n=cv2.resize(rng.normal(0,1,(hh,max(2,(b-a)//26))).astype(np.float32),(b-a,hh),interpolation=cv2.INTER_CUBIC);n=cv2.GaussianBlur(n,(0,0),.8)
                o[y:y+hh,a:b]=c*(1+n[...,None]*.07);o[y:y+1,a:b]*=.74;o[y:y+hh,a:a+1]*=.76
            x+=l
        y+=pw
    o=np.clip(o,0,255).astype(np.uint8);return np.rot90(o).copy() if ang else o
def tex_tile(h,w,base,sz,var=.13,gr=(150,160,150)):
    n=max(4,int(sz*Z));o=np.zeros((h,w,3),np.float32)
    for y in range(0,h,n):
        for x in range(0,w,n): o[y:y+n,x:x+n]=np.array(base)*rng.uniform(1-var,1+var)
    o[::n]=gr;o[:,::n]=gr;return np.clip(cv2.GaussianBlur(o,(0,0),.6),0,255).astype(np.uint8)
def cabinet(w,d,doors=3):
    W,D=int(w*Z),int(d*Z);t=cv2.resize(np.rot90(WD),(W,D),interpolation=cv2.INTER_AREA);t=t.copy()
    for i in range(1,doors): cv2.line(t,(W*i//doors,0),(W*i//doors,D),(38,62,92),2)
    t[-int(.05*Z):]=(t[-int(.05*Z):]*.72).astype(np.uint8);return named(opaque(t),'cabinet')
def counter(w,fr):
    W,D=int(w*Z),int(.62*Z);r=max(1,D/74);p=cv2.resize(PAT,None,fx=r*.8,fy=r*.8);t=np.tile(p,(D//p.shape[0]+1,W//p.shape[1]+1,1))[:D,:W].copy();t[-int(.05*Z):]=(70,105,190);t=opaque(t)
    def put(n,x,wm,dm):
        s=cv2.resize(SP[n],(int(wm*Z),int(dm*Z)),interpolation=cv2.INTER_AREA);X=int(x*Z)-s.shape[1]//2;Y=int(.08*Z) if n!='fridge' else 0
        X=max(0,min(W-s.shape[1],X));a=s[...,3:]/255.;h=min(D-Y,s.shape[0]);t[Y:Y+h,X:X+s.shape[1],:3]=(s[:h,:,:3]*a[:h]+t[Y:Y+h,X:X+s.shape[1],:3]*(1-a[:h]))
    x=0
    if fr: put('fridge',.33,.64,.62);x=.66
    t=named(t,'counter')
    put('ksink',x+(w-x)*.28,.56,.42);put('hob',x+(w-x)*.72,.58,.44) if w-x>1.5 else None
    return t
class Room:
    def __init__(s,g,i):
        s.R=g['rooms'][i];s.P=s.R['P'];s.t=s.R['t'];s.items=[];s.block=[];s.dc=[]
        for d in g['doors']:
            if i not in d['ab']: continue
            side=1 if d['ab'][0]==i else -1;n=d['n']*side;h,c=d['h'],d['c'];swing=np.dot(d['o']-h,n)>0
            dep=max(.85,d['r']) if swing else .7
            s.block.append(Polygon([h-n*.3,c-n*.3,c+n*dep,h+n*dep]));s.dc.append(((h+c)/2,n))
        s.win=[((a+b)/2,-w[1],np.hypot(*(b-a))) for a,b,w in g['win'] if w[0]==i]
        s.free=s.P.buffer(-.015);E=list(orient_(s.P).exterior.coords);s.edges=[]
        ed=[(np.array(a),np.array(b)) for a,b in zip(E,E[1:]) if math.dist(a,b)>.3]
        # склеиваем продолжения одной стены
        for a,b in ed:
            v=(b-a)/np.hypot(*(b-a));s.edges.append((a,b,v,np.array([-v[1],v[0]]),np.hypot(*(b-a))))
    def rect(s,o,v,n,w,d): return Polygon([o,o+v*w,o+v*w+n*d,o+n*d])
    def ok(s,p,clear=0,hard=True):
        if not s.free.contains(p): return False
        if hard and any(p.intersects(b) for b in s.block): return False
        return not any(p.buffer(clear).intersects(q) for q in s.items)
    def wall(s,w,d,score,front=0,gap=.05,allow=0):
        """лучшее место спинкой к стене: возвращает (угол, v, n, контур)"""
        best=None
        for a,b,v,n,l in s.edges:
            if l+allow<w: continue
            for t in np.arange(0,max(l-w,0)+.001,.1):
                o=a+v*t+n*gap;p=s.rect(o,v,n,w,d)
                if not s.ok(p,.02): continue
                if front and not s.ok(s.rect(o+n*d,v,n,w,front),0,False): continue
                c=o+v*w/2;wn=min([np.hypot(*(c-x[0])) for x in s.win if abs(np.dot(x[1],n))<2] or [9]);onw=any(abs(np.dot(c-x[0],n))<.5 and abs(np.dot(c-x[0],v))<(w+x[2])/2 for x in s.win)
                dd=min([np.hypot(*(c+n*d/2-x[0])) for x in s.dc] or [3])
                sc=score(dict(t=t,l=l,mid=abs(t-(l-w)/2),win=wn,onw=onw,door=dd,o=o,v=v,n=n,corner=min(t,l-w-t),p=p))
                if best is None or sc>best[0]: best=(sc,o,v,n,p)
        return best and best[1:]
def orient_(p):
    from shapely.geometry.polygon import orient
    return orient(p,1.0)   # в осях «y вниз» внутренняя нормаль = (-vy,vx)
def furnish(g):
    out=[]   # (спрайт, центр, угол вектора v, w, d, высота тени)
    def add(rm,im,pl,w,d,h=.4,flip=False,solid=True):
        o,v,n,p=pl;out.append((im[:,::-1] if flip else im,o+v*w/2+n*d/2,v,w,d,h))
        if solid: rm.items.append(p)
    def free(rm,im,c,v,w,d,h=.4,solid=True,clear=.03,chk=True):
        n=np.array([-v[1],v[0]]);p=rm.rect(c-v*w/2-n*d/2,v,n,w,d)
        if chk and not rm.ok(p,clear,solid): return False
        out.append((im,c,v,w,d,h));
        if solid: rm.items.append(p)
        return True
    def plants(rm,k):
        for nm in random.sample(['plant1','plant2','plant3'],3)[:k]:
            pl=rm.wall(.6,.6,lambda q:-q['corner']*2-q['win']*.5+min(q['door'],2)*.3)
            if pl: add(rm,SP[nm],pl,.62,.62,.7)
    rs=[Room(g,i) for i in range(len(g['rooms']))];wets=[r for r in rs if r.t in('bath','wc')]
    for ri,r in enumerate(rs):
        A=r.P.area
        if r.t=='studio':
            for w in(2.8,2.4,2.0,1.6):
                pl=r.wall(w,.62,lambda q:-q['onw']*3-q['corner']-q['door']*.15,front=.7)
                if pl: add(r,counter(w,w>=2.4),pl,w,.62,.6);break
        if r.t in('living','studio'):
            done=False
            for w,d in((2.55,1.55),(2.2,1.35),(1.9,1.15)):
                pl=r.wall(w,d,lambda q:(q['l']>3)*1.0-q['mid']*.5-q['onw']*2+min(q['door'],2.5)*.5,front=.7)
                if pl:
                    o,v,n,p=pl;c=o+v*w/2;rw,rd=w*1.12,min(2.15,w*.82);rc=c+n*(d*.45+rd/2)
                    while rw>1.4 and not r.free.buffer(.01).contains(r.rect(rc-v*rw/2-n*rd/2,v,n,rw,rd)): rw*=.93;rd*=.93;rc=c+n*(d*.45+rd/2)
                    out.append((SP['rug'],rc,v,rw,rd,.02))
                    fl=random.random()<.5;add(r,SP['sofa'],pl,w,d,.5,flip=fl)
                    s_=-1 if not fl else 1
                    r.items.pop();r.items.append(r.rect(o,v,n,w,.9));cf=c+n*(d*.52+.62)+v*(-.25 if not fl else .25);free(r,SP['coffee'],cf,v,1.0,.62,.3,clear=0)
                    r.items.append(r.rect(o+(v*(w-.8) if not fl else v*0),v,n,.8,d))
                    ang=v*(1 if s_<0 else -1)
                    free(r,SP['chair_arm'],c+n*(d*.5+.75)-ang*(w*.5+.28),v if s_<0 else -v,.9,.8,.45)
                    tv=r.wall(1.6,.42,lambda q:-abs(np.dot(q['o']+q['v']*.8-c,v))*1.2-(np.dot(q['n'],n)>-.7)*9-q['onw']*3)
                    if tv and np.dot(tv[2],n)<-.7:
                        add(r,cabinet(1.6,.42,3),tv,1.6,.42,.35);o2,v2,n2,_=tv;out.append((SP['tv'],o2+v2*.8+n2*.17,v2,1.15,.26,.3))
                    break
            if A>17 or r.t=='studio':
                bst=None
                for x in np.arange(r.P.bounds[0]+.9,r.P.bounds[2]-.8,.2):
                    for y in np.arange(r.P.bounds[1]+.9,r.P.bounds[3]-.8,.2):
                        for vv in((1,0),(0,1)):
                            v_=np.array(vv,float);n_=np.array([-v_[1],v_[0]]);c_=np.array([x,y]);p=r.rect(c_-v_*.98-n_*.72,v_,n_,1.96,1.44)
                            if not r.ok(p,.12): continue
                            sc=-min([np.hypot(*(c_-w[0])) for w in r.win] or [0])
                            if bst is None or sc>bst[0]: bst=(sc,c_,v_)
                if bst: free(r,SP['dining'],bst[1],bst[2],1.96,1.4,.55)
            pl=r.wall(1.5,.42,lambda q:min(q['door'],2)-q['onw']*3-q['corner'])
            if pl and A>16: add(r,SP['dresser'],pl,1.5,.42,.4)
            pl=r.wall(.42,.42,lambda q:-q['corner'])
            if pl: add(r,SP['lamp'],pl,.42,.5,.8)
            plants(r,2 if A>15 else 1)
        elif r.t=='bed':
            for w,d in((1.9,2.12),(1.65,2.02),(1.35,1.95)):
                pl=r.wall(w,d,lambda q:-q['mid']*.9-q['onw']*2+min(q['door'],3)*.7,front=.45) or r.wall(w,d,lambda q:-q['mid']-q['onw']*2+min(q['door'],3)*.5)
                if pl:
                    add(r,SP['bed'],pl,w,d,.4);o,v,n,p=pl
                    for sg,nm in((-1,'night1'),(1,'night2')):
                        c=o+v*(w/2+sg*(w/2+.32))+n*.2;free(r,SP[nm],c,v,.5,.38,.3,clear=0)
                    for sg in(-1,1):
                        c=o+v*(w/2+sg*(w/2+.42))+n*1.4
                        if free(r,SP['runner'],c,v,.72,1.62,.01,solid=False,clear=-.01): break
                    break
            for w in(2.4,2.0,1.6,1.2,.9):
                pl=r.wall(w,.6,lambda q:-q['onw']*4-q['corner']*2+min(q['door'],2)*.2+min(q['win'],3)*.3,front=.5)
                if pl: add(r,cabinet(w,.6,max(2,round(w/.6))),pl,w,.6,.9);break
            if A>13:
                pl=r.wall(1.3,.42,lambda q:min(q['door'],2)-q['onw'])
                if pl: add(r,SP['dresser'],pl,1.3,.42,.4)
            plants(r,1)
        elif r.t=='kitchen':
            for w in(3.6,3.2,2.8,2.4,2.0,1.6):
                pl=r.wall(w,.62,lambda q:-q['onw']*1.2-q['corner']+min(q['door'],2)*.3,front=.75)
                if pl: add(r,counter(w,w>=2.4),pl,w,.62,.6);break
            if A>12.5:
                bst=None
                for x in np.arange(r.P.bounds[0]+.8,r.P.bounds[2]-.7,.2):
                    for y in np.arange(r.P.bounds[1]+.8,r.P.bounds[3]-.7,.2):
                        for vv in((1,0),(0,1)):
                            v_=np.array(vv,float);n_=np.array([-v_[1],v_[0]]);c_=np.array([x,y])
                            if not r.ok(r.rect(c_-v_*.98-n_*.72,v_,n_,1.96,1.44),.22): continue
                            sc=-min([np.hypot(*(c_-w[0])) for w in r.win] or [0])
                            if bst is None or sc>bst[0]: bst=(sc,c_,v_)
                if bst: free(r,SP['dining'],bst[1],bst[2],1.96,1.4,.55)
            if len(r.items)<2:
                pl=r.wall(1.5,.95,lambda q:-q['win']+min(q['door'],2)*.2)
                if pl: add(r,SP['table2'],pl,1.5,.95,.55)
            plants(r,1)
        elif r.t in('bath','wc'):
            full=len(wets)==1 or r.t=='bath'
            if full:
                for w in(1.7,1.55,1.4):
                    pl=r.wall(w,.72,lambda q:-q['corner']*2+min(q['door'],2))
                    if pl: add(r,SP['bath'],pl,w,.72,.3);break
            if r.t=='wc' or len(wets)==1:
                pl=r.wall(.42,.68,lambda q:min(q['door'],2)-q['corner']*.4,front=.4) or r.wall(.38,.62,lambda q:min(q['door'],2))
                if pl: add(r,SP['toilet'],pl,.42,.68,.3)
            pl=r.wall(.8,.5,lambda q:min(q['door'],2)*.3-q['mid']*.1,front=.35) if full else None
            if pl: add(r,SP['vanity'],pl,.8,.5,.5)
            else:
                pl=r.wall(.55,.42,lambda q:min(q['door'],2)*.2,front=.3)
                if pl: add(r,SP['sink'],pl,.55,.42,.4)
            if full:
                pl=r.wall(.6,.6,lambda q:-q['corner'])
                if pl: add(r,SP['washer'],pl,.6,.62,.5)
        elif r.t in('hall','ward',None):
            for w in(1.8,1.4,1.0):
                pl=r.wall(w,.5,lambda q:q['l']*.1-q['corner'],front=.65)
                if pl: add(r,cabinet(w,.5,max(2,round(w/.5))),pl,w,.5,.9);break
            pl=r.wall(.8,.38,lambda q:-q['door'],front=.6)
            if pl: add(r,SP['shoes'][:,::1],pl,.8,.38,.4)
            for d in g['doors']:
                if ri in d['ab'] and None in d['ab']:
                    n=d['n']*(1 if d['ab'][0]==ri else -1);v=(d['c']-d['h'])/d['r'];nn=np.array([-v[1],v[0]]);v=v if np.dot(nn,n)>0 else -v
                    out.append((rot(SP['mat'],1),d['mid']+n*.62,v,.95,.6,.01));break
            if A>12: 
                c=np.array(r.P.representative_point().coords[0]);a=r.P.minimum_rotated_rectangle.exterior.coords;e=np.array(a[1])-np.array(a[0]);f=np.array(a[2])-np.array(a[1]);v=(f if np.hypot(*f)<np.hypot(*e) else e);v/=np.hypot(*v)
                free(r,SP['runner'],c,v,.8,1.8,.01,solid=False,clear=.05)
            if A>9: plants(r,1)
        elif r.t in('balcony','terrace'):
            pl=r.wall(.75,.8,lambda q:min(q['door'],2))
            if pl: add(r,SP['bchair'],pl,.78,.84,.3)
            pl=r.wall(.55,.55,lambda q:min(q['door'],2)-(np.hypot(*(q['o']-out[-1][1])) if out else 0)*.4)
            if pl: add(r,SP['btable'],pl,.55,.55,.3)
            if r.t=='terrace':
                pl=r.wall(1.96,1.4,lambda q:min(q['door'],3))
                if pl: add(r,SP['dining'],pl,1.96,1.4,.5)
            pl=r.wall(.55,.55,lambda q:-q['corner']+min(q['door'],2)*.2)
            if pl: add(r,SP['bplant'],pl,.6,.6,.6)
    return out
def sundir(sides):
    az={1:128,2:236,0:92,3:285}
    s=next((s for s in(1,2,0,3) if s in sides),1);a=math.radians(az[s]-48.3);return np.array([-math.sin(a),math.cos(a)])   # куда летит свет
def render(pid,sides=(1,)):
    random.seed(pid);g=geom(pid);un,env=g['un'],g['env'];x0,y0,x1,y1=env.bounds;M=.75
    OX,OY=x0-M,y0-M;W,H=int((x1-x0+2*M)*Z),int((y1-y0+2*M)*Z);cx,cy=(x0+x1)/2,(y0+y1)/2;KT=1.055
    P=lambda c,k=1.:np.int32(np.round([[((x-cx)*k+cx-OX)*Z*16,((y-cy)*k+cy-OY)*Z*16] for x,y in c]))
    def fill(im,g_,col,k=1.):
        for q in getattr(g_,'geoms',[g_]):
            if q.geom_type!='Polygon' or q.is_empty: continue
            if q.interiors:
                m=np.zeros(im.shape[:2],np.uint8);cv2.fillPoly(m,[P(q.exterior.coords,k)],255,cv2.LINE_AA,4)
                for r in q.interiors: cv2.fillPoly(m,[P(r.coords,k)],0,cv2.LINE_AA,4)
                a=m[...,None]/255.;im[:]=(im*(1-a)+np.array(col)*a).astype(np.uint8) if im.ndim==3 else np.maximum(im,(m*(col/255.)).astype(np.uint8))
            else: cv2.fillPoly(im,[P(q.exterior.coords,k)],col,cv2.LINE_AA,4)
    mask=lambda g_,k=1.:(lambda m:(fill(m,g_,255,k),m)[1])(np.zeros((H,W),np.uint8))
    bg=(236,241,244);im=np.full((H,W,3),bg,np.uint8)
    sd=sundir(sides)
    sh=mask(env,KT);T=np.float32([[1,0,sd[0]*.35*Z],[0,1,sd[1]*.35*Z]]);sh=cv2.GaussianBlur(cv2.warpAffine(sh,T,(W,H)),(0,0),.16*Z);im=(im*(1-sh[...,None]/255*.28)).astype(np.uint8)
    ops=[]
    for d in g['doors']:
        v=(d['c']-d['h'])/d['r'];n=d['n'];ops.append(Polygon([d['h']-n*.34,d['c']-n*.34,d['c']+n*.34,d['h']+n*.34]))
    wins=[]
    for a,b,(i,n) in g['win']: wins.append(Polygon([a-n*.45,b-n*.45,b+n*.45,a+n*.45]))
    opu=unary_union(ops) if ops else Polygon();wiu=(unary_union(wins) if wins else Polygon())
    base=env.difference(un);wall=base.difference(opu).difference(wiu);wall=unary_union([w for w in getattr(wall,'geoms',[wall]) if w.area>.004])
    wood=tex_wood(H,W);teal=tex_tile(H,W,(118,128,72),.13);sand=tex_tile(H,W,(196,214,224),.3,.04,(170,185,195))
    def paste(t,m): 
        a=m[...,None]/255.;im[:]=(im*(1-a)+t*a).astype(np.uint8)
    paste(wood,mask(env.buffer(-.02)))
    for r in g['rooms']:
        if r['t'] in('bath','wc'): paste(teal,mask(r['P'].buffer(.03)))
        elif r['t'] in('balcony','terrace'): paste(sand,mask(r['P'].buffer(.03)))
    lay=[]
    for s,c,v,w,d,h in furnish(g):
        n=np.array([-v[1],v[0]]);sw,shh=s.shape[1],s.shape[0];src=np.float32([[0,0],[sw,0],[0,shh]]);o=c-v*w/2-n*d/2;px=lambda p:[(p[0]-OX)*Z,(p[1]-OY)*Z]
        A=cv2.getAffineTransform(src,np.float32([px(o),px(o+v*w),px(o+n*d)]));f=max(sw/(w*Z),1)
        L_=cv2.warpAffine(s,A,(W,H),flags=cv2.INTER_AREA if f>1.2 else cv2.INTER_LINEAR,borderValue=(0,0,0,0));al=L_[...,3]
        k=h*.42*Z;S_=cv2.GaussianBlur(cv2.warpAffine(al,np.float32([[1,0,sd[0]*k],[0,1,sd[1]*k]]),(W,H)),(0,0),2+h*9)
        C_=cv2.GaussianBlur(al,(0,0),4);im[:]=(im*(1-np.maximum(S_*.42,C_*.38)[...,None]/255)).astype(np.uint8)
        a=al[...,None]/255.;im[:]=(im*(1-a)+L_[...,:3]*a).astype(np.uint8)
    # свет из окон и мягкая тень у стен
    ao=cv2.GaussianBlur(mask(wall),(0,0),.13*Z).astype(np.float32)/255;li=np.zeros((H,W),np.float32)
    for a,b,(i,n) in g['win']:
        if np.dot(sd,n)<.15: continue
        e=(b-a)*.06;v=(b-a)/2-e
        for q0 in((a+e*.3,(a+b)/2-e*.4),((a+b)/2+e*.4,b-e*.3)):
            p=Polygon([q0[0]+sd*.5,q0[1]+sd*.5,q0[1]+sd*3.0,q0[0]+sd*3.0]).buffer(0).intersection(g['rooms'][i]['P']);li=np.maximum(li,mask(p).astype(np.float32)/255) if not p.is_empty else li
    li=cv2.GaussianBlur(li,(0,0),4);inn=mask(env).astype(np.float32)[...,None]/255
    f=1-.42*np.clip(ao*1.5,0,1);f=(f*.93)[...,None]+li[...,None]*np.array([.16,.27,.36]);im=np.clip(im*(f*inn+1-inn),0,255).astype(np.uint8)
    # грани стен
    cols={'studio':(96,126,196),'living':(96,126,196),'bed':(188,208,226),'kitchen':(140,168,214),'hall':(196,212,226),'bath':(120,132,82),'wc':(120,132,82),'balcony':(214,224,230),'terrace':(214,224,230),None:(196,212,226)}
    for ring in [r for q in getattr(wall,'geoms',[wall]) for r in [q.exterior,*q.interiors]]:
        c=np.array(ring.coords)
        for a,b in zip(c,c[1:]):
            l=np.hypot(*(b-a))
            if l<.02: continue
            v=(b-a)/l;n=np.array([-v[1],v[0]]);md=(a+b)/2;out_=np.dot(md-np.array([cx,cy]),n)
            t='x'
            for r in g['rooms']:
                if r['P'].buffer(.12).contains(Point(md-n*np.sign(out_)*.06 if out_ else md)): t=r['t'];break
            col=np.array(cols.get(t,(200,212,222)),float)*(.82+.2*max(0,abs(np.dot(sd,n))))
            Q=np.vstack([P([a,b]),P([b,a],KT)]);cv2.fillPoly(im,[Q],tuple(np.clip(col,0,255)),cv2.LINE_AA,4)
    # окна
    for wp,(a,b,(i,n)) in zip(wins,g['win']):
        z=base.intersection(wp)
        fill(im,z,(238,240,240),1.02);m=(a+b)/2
        for u,w_ in(((a,b),7),):
            q=P([a,b],1.035);cv2.line(im,tuple(q[0]),tuple(q[1]),(226,206,184),int(.09*Z),cv2.LINE_AA,4);cv2.line(im,tuple(q[0]),tuple(q[1]),(250,250,250),int(.03*Z),cv2.LINE_AA,4)
        q=P([m-n*.06,m+n*.06],1.035);cv2.line(im,tuple(q[0]),tuple(q[1]),(252,252,252),int(.05*Z),cv2.LINE_AA,4)
    fill(im,wall,(72,74,76),KT)
    for q in getattr(wall,'geoms',[wall]):
        for r in [q.exterior,*q.interiors]: cv2.polylines(im,[P(r.coords,KT)],True,(98,101,104),1,cv2.LINE_AA,4)
    for d in g['doors']:
        v=d['o']-d['h'];v/=np.hypot(*v);n=np.array([-v[1],v[0]]);p=Polygon([d['h']-n*.025,d['h']+v*d['r']-n*.025,d['h']+v*d['r']+n*.025,d['h']+n*.025])
        a=d['h'];b=d['h']+v*d['r'];Q=np.vstack([P([a,b]),P([b,a],KT)]);cv2.fillPoly(im,[Q],(214,222,228),cv2.LINE_AA,4);fill(im,p,(246,248,250),KT)
    s=min(1,1000/max(H,W));render.info=dict(rooms=[(q['t'],round(q['P'].area,1)) for q in g['rooms']],win=len(g['win']),ent=sum(None in d['ab'] for d in g['doors']),doors=len(g['doors']));return cv2.resize(im,(int(W*s),int(H*s)),interpolation=cv2.INTER_AREA)
if __name__=='__main__':
    ids=sys.argv[1:];out=[]
    for i in ids:
        im=render(i);cv2.imwrite(f'/home/claude/w/r_{i}.jpg',im,[1,88]);r=640/max(im.shape[:2]);out.append(cv2.resize(im,None,fx=r,fy=r,interpolation=cv2.INTER_AREA))
    n=(len(out)+2)//3;C=np.full((650*n,1950,3),255,np.uint8)
    for k,o in enumerate(out): C[k//3*650:k//3*650+o.shape[0],k%3*650:k%3*650+o.shape[1]]=o
    cv2.imwrite('/home/claude/w/ren.png',C)
