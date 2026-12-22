from ren3 import *
from shapely.geometry.polygon import orient
import json,base64
O='/home/claude/oshcity/site/tour/';os.makedirs(O,exist_ok=True)
NAMES={'living':'Гостиная','studio':'Кухня-гостиная','bed':'Спальня','kitchen':'Кухня','hall':'Коридор','bath':'Ванная','wc':'Санузел','balcony':'Балкон','terrace':'Терраса',None:'Гардероб'}
def merge(win):
    out=[]
    for a,b,(j,n) in win:
        v=np.array([-n[1],n[0]]);a,b=(a,b) if np.dot(b-a,v)>0 else (b,a)
        for o in out:
            if o[2][0]==j and np.dot(o[2][1],n)>.98 and abs(np.dot(o[0]-a,n))<.35:
                s=[np.dot(x-o[0],v) for x in(o[0],o[1],a,b)]
                if s[2]<s[1]+.25 and s[3]>s[0]-.25: base=o[0].copy();o[0]=base+v*min(s);o[1]=base+v*max(s);break
        else: out.append([a.copy(),b.copy(),(j,n)])
    return [tuple(o) for o in out]
def export(pid,view,az_view):
    random.seed(pid);g=geom(pid);items=furnish(g);g['win']=merge(g['win']);f=lambda p:[round(float(p[0]),3),round(float(p[1]),3)]
    cx,cy=[(a+b)/2 for a,b in((g['env'].bounds[0],g['env'].bounds[2]),(g['env'].bounds[1],g['env'].bounds[3]))];o=np.array([cx,cy]);T=lambda p:f(np.array(p)-o)
    R=[];panels=[];cnt=collections.Counter()
    open_=[]   # проёмы: дверь/окно
    for i,r in enumerate(g['rooms']):
        P=orient(Polygon(r['P'].exterior).simplify(.03),1.0);E=[np.array(c) for c in P.exterior.coords];cnt[r['t']]+=1
        nm=NAMES[r['t']]+(f" {cnt[r['t']]}" if cnt[r['t']]>1 else '');c=P.representative_point() if not P.contains(P.centroid) else P.centroid
        R.append(dict(t=r['t'] or 'ward',n=nm,a=round(r['P'].area,1),p=[T(e) for e in E[:-1]],c=T((c.x,c.y))))
        for a,b in zip(E,E[1:]):
            l=np.hypot(*(b-a))
            if l<.02: continue
            v=(b-a)/l;n=np.array([-v[1],v[0]]);H=[]
            for d in g['doors']:
                if i in d['ab'] and abs(np.dot(d['mid']-a,n))<.5 and abs(np.dot((d['c']-d['h'])/d['r'],v))>.95:
                    s0,s1=sorted((np.dot(d['h']-a,v),np.dot(d['c']-a,v)))
                    if s1>.05 and s0<l-.05: H.append((max(0,s0),min(l,s1),0,2.1));open_.append(('d',id(d),i,T(a+v*s0),T(a+v*s1),T(n+o)))
            for wa,wb,(j,wn) in g['win']:
                same=j==i or (abs(np.dot((wa+wb)/2-a,n))<.5 and np.dot(wn,n)<-.9)
                if same and abs(np.dot((wa+wb)/2-a,n))<.6 and abs(np.dot((wb-wa)/np.hypot(*(wb-wa)),v))>.95:
                    s0,s1=sorted((np.dot(wa-a,v),np.dot(wb-a,v)));s0,s1=max(.02,s0),min(l-.02,s1)
                    if s1-s0>.35: H.append((s0,s1,.72 if r['t']!='balcony' else .95,2.4));open_.append(('w',id(wa),i,T(a+v*s0),T(a+v*s1),T(n+o)))
            H.sort();M_=[]
            for h_ in H:
                if M_ and M_[-1][2]==h_[2] and h_[0]-M_[-1][1]<.2: M_[-1]=(M_[-1][0],max(M_[-1][1],h_[1]),h_[2],h_[3])
                else: M_.append(h_)
            H=M_;x=0
            for s0,s1,z0,z1 in H:
                if s0>x+.01: panels.append([i,*T(a+v*x),*T(a+v*s0),0,2.8])
                if z0>0: panels.append([i,*T(a+v*s0),*T(a+v*s1),0,z0])
                panels.append([i,*T(a+v*s0),*T(a+v*s1),z1,2.8]);x=max(x,s1)
            if x<l-.01: panels.append([i,*T(a+v*x),*T(b),0,2.8])
    D=[]
    for d in g['doors']:
        s=[q for q in open_ if q[0]=='d' and q[1]==id(d)]
        D.append(dict(h=T(d['h']),c=T(d['c']),o=T(d['o']),r=round(float(d['r']),2),ab=d['ab'],s=[[q[3],q[4]] for q in s]))
    W=[]
    for wa,wb,(j,wn) in g['win']:
        s=[q for q in open_ if q[0]=='w' and q[1]==id(wa)]
        W.append(dict(a=T(wa),b=T(wb),n=f(wn),r=j,s=[[q[2],q[3],q[4]] for q in s],z=[.75 if g['rooms'][j]['t']!='balcony' else .95,2.4]))
    env=g['env'].buffer(.02,join_style=2);wall=env.difference(g['un'])
    cap=[[ [T(c) for c in q.exterior.coords[:-1]],[[T(c) for c in r.coords[:-1]] for r in q.interiors]] for q in getattr(wall,'geoms',[wall]) if q.area>.01]
    I_=[[getattr(im,'nm',None) or '?',*T(c),round(math.atan2(v[1],v[0]),4),round(float(w),2),round(float(d),2),int(im.nm=='sofa' and im.strides[1]<0)] for im,c,v,w,d,h in items]
    # поворот дивана: смотрим, с какой стороны кушетка
    J=dict(id=pid,rooms=R,panels=panels,doors=D,win=W,cap=cap,items=I_,view=view,out=f(-np.sum([w[2][1] for w in g['win']],0)/max(1,np.hypot(*np.sum([w[2][1] for w in g['win']],0)))))
    json.dump(J,open(O+pid+'.json','w'),ensure_ascii=False,separators=(',',':'));print(pid,len(panels),[(r['n'],r['a']) for r in R],[i[0] for i in I_],[(w['r'],w['n']) for w in W],J['out'],os.path.getsize(O+pid+'.json'))
def textures():
    w=cv2.imwrite;q=[cv2.IMWRITE_JPEG_QUALITY,82]
    N=1024;t=np.zeros((N,N,3),np.float32);rows=26;ph=N/rows
    for k in range(rows):
        y0,y1=int(k*ph),int((k+1)*ph);x=int(rng.integers(0,N));x_=x;end=x+N
        while x<end:
            l=min(end-x,int(rng.uniform(.22,.48)*N));l=end-x if end-x-l<80 else l;c=np.array((92,134,182))*rng.uniform(.92,1.07)
            n=cv2.GaussianBlur(cv2.resize(rng.normal(0,1,(y1-y0,max(2,l//22))).astype(np.float32),(l,y1-y0),interpolation=cv2.INTER_CUBIC),(0,0),.8);b=c*(1+n[...,None]*.06);b[:1]*=.7;b[:,:2]*=.74
            ix=np.arange(x,x+l)%N;t[y0:y1,ix]=b;x+=l
    w(O+'wood.jpg',np.clip(t,0,255),q)
    w(O+'teal.jpg',tex_tile(512,512,(118,128,72),512/8/Z,.13),q);w(O+'sand.jpg',tex_tile(512,512,(200,216,226),512/4/Z,.04,(170,185,195)),q)
    w(O+'rug.jpg',cv2.resize(np.array(SP['rug'][...,:3]),None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC),q);w(O+'runner.jpg',cv2.resize(np.array(SP['runner'][...,:3]),None,fx=3,fy=3,interpolation=cv2.INTER_CUBIC),q)
    w(O+'quilt.jpg',cv2.resize(I[1382:1520,770:985],None,fx=3,fy=3,interpolation=cv2.INTER_CUBIC),q);w(O+'kilim.jpg',cv2.resize(I[1290:1332,790:865],None,fx=4,fy=4,interpolation=cv2.INTER_CUBIC),q)
    w(O+'pattern.jpg',cv2.resize(PAT,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC),q);w(O+'walnut.jpg',cv2.resize(WD,(256,1024),interpolation=cv2.INTER_CUBIC),q);w(O+'hob.jpg',cv2.resize(I[1149:1184,995:1062],None,fx=4,fy=4,interpolation=cv2.INTER_CUBIC),q)
    v=cv2.imread('/mnt/user-data/uploads/c51a2996-image.jpg');print('вид',v.shape);v=cv2.resize(v,(2048,1536),interpolation=cv2.INTER_LANCZOS4);b=cv2.GaussianBlur(v,(0,0),1.6);w(O+'view.jpg',cv2.addWeighted(v,1.45,b,-.45,0),[1,80])
textures();export(sys.argv[1],'view.jpg',0)
