import sys,itertools;sys.path.insert(0,'/home/claude/w/gen');sys.path.insert(0,'/home/claude/oshcity/tools/pdf_units')
from build import *
import pickle,seg,vec
from PIL import ImageFont
from shapely.geometry import Point,box
from concurrent.futures import ProcessPoolExecutor
lot4=pymupdf.open('/home/claude/w/lot4.pdf');A4=pickle.load(open('/home/claude/w/A.pkl','rb'))
src=open('/home/claude/oshcity/tools/pdf_units/lot4_own.py').read();ns={};exec(src[src.index('UNITS = {'):src.index('OUT =')],ns);L4=ns['UNITS']
DATA={pn:vec.page_data(pn) for pn in R}
import os as _o
DATA['L4']=pickle.load(open('/home/claude/w/cache/p1.pkl','rb'))
def AA(pn): return A4 if pn=='L4' else R[pn]['A']
def PG(pn): return lot4[0] if pn=='L4' else doc[pn-1]
def mpt(pn): return 1/math.sqrt(AA(pn)['scale'])
NAMEW=('Терраса',)
def boxes(pn):
    """таблички с площадью и террасой — закрасить, если попали в край вырезки"""
    d=DATA[pn];pts=[Point(c['x'],c['y']) for c in AA(pn)['callouts'] if c.get('y')]+([Point(t[1],t[2]) for t in R[pn]['T'] if t[3]>5*mpt(pn)/7.3*.45] if pn in R else [])
    out=[]
    k=mpt(pn)
    U=unary_union([u['P'] for u in AA(pn)['units']]).buffer(.6*k)
    for _,P in [(c,p) for c,_,p in d['fills']]+[(c,p) for c,p in d['oboxes']]:
        b=P.bounds
        if P.area<4 or P.area>90*k*k: continue
        if any(P.buffer(1).contains(q) for q in pts) and P.intersection(U).area<.35*P.area: out.append(b)
    return out
BX={}
def terrace_rooms(pn):
    W=DATA[pn]['words'];o=[]
    for i,w in enumerate(W):
        if re.match(r'^\d{1,2},\d{1,2}$',w[4]):
            c=((w[0]+w[2])/2,(w[1]+w[3])/2)
            near=[x for x in W if x[4].startswith('Терраса') and abs((x[0]+x[2])/2-c[0])+abs((x[1]+x[3])/2-c[1])<2.2*mpt(pn)]
            if near: o.append((float(w[4].replace(',','.')),*c))
    return o
def terr_ext(pn,ui,val):
    U=AA(pn)['units'][ui]['P'];k=mpt(pn)
    C=[t for t in terrace_rooms(pn) if U.distance(Point(t[1],t[2]))<6*k]
    best=None
    for n in(1,2,3):
        for s in itertools.combinations(C,n):
            if abs(sum(t[0] for t in s)-val)<.05:
                q=sum(U.distance(Point(t[1],t[2])) for t in s)
                if best is None or q<best[0]: best=(q,s)
        if best: break
    return best[1] if best else None
def rect_of(pn,ui,tv):
    k=mpt(pn);x0,y0,x1,y1=AA(pn)['units'][ui]['P'].bounds;m=1.9*k;miss=False
    x0-=m;y0-=m;x1+=m;y1+=m
    if tv:
        s=terr_ext(pn,ui,tv)
        if s is None: miss=True
        else:
            for a,x,y in s:
                h=min(3.3,.5*math.sqrt(a)*1.25+.4)*k
                if a==13.33 or a<14 and False: h=1.2*k
                x0=min(x0,x-h);y0=min(y0,y-h);x1=max(x1,x+h);y1=max(y1,y+h)
    return pymupdf.Rect(x0,y0,x1,y1)&PG(pn).rect,miss
def crop(pn,r,pid):
    S=1250/max(r.width,r.height);p=PG(pn).get_pixmap(matrix=pymupdf.Matrix(S,S),clip=r);im=Image.frombytes('RGB',(p.width,p.height),p.samples)
    d=ImageDraw.Draw(im)
    if pn not in BX: BX[pn]=boxes(pn)
    for b in BX[pn]:
        q=[(b[0]-r.x0)*S-4,(b[1]-r.y0)*S-4,(b[2]-r.x0)*S+4,(b[3]-r.y0)*S+4]
        if q[2]>0 and q[3]>0 and q[0]<im.width and q[1]<im.height: d.rectangle(q,fill='white')
    im.save(f'{SITE}/img/plans/new/{pid}.webp',quality=78,method=4);w,h=im.size
    im.thumbnail((560,560),Image.Resampling.LANCZOS);im.save(f'{SITE}/img/plans/new/thumb/{pid}.webp',quality=78,method=4);return w,h
# ---------- листы лотов
PAGE={'3':(2,3),'4':('L4',5),'13':(8,None),'18':(12,15),'19':(None,13),'20':(16,17),'21':(18,19),'22':(20,21),'28':(22,23),'29':(24,25),'30':(26,27),'31':(29,28),'32':(30,31)}
LOT=dict(re.findall(r'"([\d/]+)":\s*\{\s*lot:\s*"(\d+)"',cfg))
FB='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
def groups(pn):
    if pn=='L4': return {b:[A4['callouts'][x[2]]['unit'] for x in m.values()] for b,m in L4.items()}
    if pn in PH: return dict(PH[pn])
    return {b:us for b,(q,us) in TYP.items() if q==pn}
def bbox(pn,us):
    B=[AA(pn)['units'][u]['P'].bounds for u in us];return min(b[0] for b in B),min(b[1] for b in B),max(b[2] for b in B),max(b[3] for b in B)
FR={}
def frame(pn):
    if pn not in FR:
        k=mpt(pn);b=bbox(pn,[u for us in groups(pn).values() for u in us]);m=14*k
        FR[pn]=pymupdf.Rect(b[0]-m,b[1]-m,b[2]+m,b[3]+m)
    return FR[pn]
def sheet(pn,name,lot):
    import numpy as np
    r=frame(pn);S=min(4800/max(r.width,r.height),math.sqrt(16e6/(r.width*r.height)));k=mpt(pn)
    c=r&PG(pn).rect;p=PG(pn).get_pixmap(matrix=pymupdf.Matrix(S,S),clip=c,alpha=False)
    im=Image.new('RGB',(round(r.width*S),round(r.height*S)),'white');im.paste(Image.frombytes('RGB',(p.width,p.height),p.samples),(round((c.x0-r.x0)*S),round((c.y0-r.y0)*S)));d=ImageDraw.Draw(im)
    for bl in PG(pn).get_text('dict')['blocks']:           # старые номера блоков
        for l in bl.get('lines',[]):
            for t in l['spans']:
                w=t['bbox']
                if re.fullmatch(r'\d{1,3}',t['text'].strip()) and 11<t['size']<17 and pn!='L4':
                    d.rectangle([(w[0]-3-r.x0)*S,(w[1]-3-r.y0)*S,(w[2]+3-r.x0)*S,(w[3]+3-r.y0)*S],fill='white')
    allb=bbox(pn,[u for us in groups(pn).values() for u in us])
    if pn==2: d.rectangle([0,(allb[3]+8*k-r.y0)*S,im.width,im.height],fill='white')
    if pn in(28,29):                              # на листах лота 31 перепутаны заголовки
        a=np.array(im).astype(int);g=(abs(a-np.array([47,67,30])).sum(2)<25);ys=np.where(g.sum(1)>im.width*.05)[0];xs=np.where(g.sum(0)>im.height*.03)[0]
        q=[xs[0],ys[0],xs[-1],ys[-1]];d.rectangle(q,fill=(47,67,30));H=q[3]-q[1]
        t='31 ЛОТ\nПЕНТХАУС' if name.endswith('p') else '31 ЛОТ';d.multiline_text(((q[0]+q[2])/2,(q[1]+q[3])/2),t,font=ImageFont.truetype(FB.replace('-Bold',''),int(H*.27)),fill='white',anchor='mm',align='center')
    f=ImageFont.truetype(FB,int(2.6*k*S));cx,cy=(allb[0]+allb[2])/2,(allb[1]+allb[3])/2
    for b,us in groups(pn).items():
        if not b.isdigit(): continue
        x0,y0,x1,y1=bbox(pn,us);mx,my=(x0+x1)/2,(y0+y1)/2;W0=allb[2]-allb[0]
        side=min(mx-allb[0],allb[2]-mx)<.22*W0 and not min(y0-allb[1],allb[3]-y1)<2*k
        tall=(allb[3]-allb[1])>W0*.9
        if tall: side=not(y0-allb[1]<4*k and min(mx-allb[0],allb[2]-mx)>.22*W0)
        else: side=(y1-y0)>(x1-x0)*1.05
        if side: x,y=(x0-9.4*k if mx<cx else x1+9.4*k),my
        else: x,y=mx,(y0-9.4*k if my<cy else y1+9.4*k)
        w=d.textlength(b,font=f);X,Y=(x-r.x0)*S,(y-r.y0)*S;h=2.6*k*S
        d.rounded_rectangle([X-w/2-h*.35,Y-h*.68,X+w/2+h*.35,Y+h*.68],radius=h*.3,fill='#0d3326');d.text((X,Y),b,font=f,fill='white',anchor='mm')
    im.save(f'{SITE}/img/lots/{name}.webp',quality=70,method=4);return im.size
def poly(pn,geom):
    r=frame(pn);k=mpt(pn);g=geom.buffer(1.2*k,join_style=2).buffer(-.95*k,join_style=2).simplify(.12*k)
    if g.geom_type!='Polygon': g=g.convex_hull
    return ' '.join(f'{(x-r.x0)/r.width*1000:.1f},{(y-r.y0)/r.height*1000:.1f}' for x,y in list(g.exterior.coords)[:-1])
def block_poly(pn,b):
    us=groups(pn).get(b)
    if not us: return None
    return poly(pn,box(*bbox(pn,us)))
JOBS=[];pos2={}
def add2(kind,b,pn,us):
    ph=kind=='p'
    if pn=='L4': s=us;ar={u:round(next(c['area'] for c in A4['callouts'] if c['unit']==u),2) for u in us};U={c['unit']:c for c in A4['callouts']};t={}
    else:
        s,ar,o,H=seq(pn,us,ph)
        if s is None: return
        if b in('89','121'): s=s[::-1]
        U=byunit(pn);t=terr(pn) if ph else {}
    lot=LOT[b];own=PAGE.get(lot,(None,None))
    for n,u in enumerate(s,1):
        pid=f'o{kind}{b}_{n}';p=dict(id=pid,rooms=U[u]['rooms'],area=50.8 if ar[u]==52.8 else ar[u])
        if ph and t.get(u): p.update(apt=U[u]['area'],terrace=t[u])
        if own[1 if ph else 0]==pn: p['lot']=f"lot{lot}{'p' if ph else 't'}";p['poly']=poly(pn,AA(pn)['units'][u]['P'])
        else:
            q=own[0 if ph else 1];bp=q and block_poly(q,b)
            if bp: p['lot']=f"lot{lot}{'t' if ph else 'p'}";p['poly']=bp;p['blk']=1
        JOBS.append((p,pn,u,t.get(u)));pos2.setdefault(b,{}).setdefault(kind,[]).append(pid)
for b in sorted(CB,key=lambda x:(int(x.split('/')[0]),x)):
    if b in L4: add2('t',b,'L4',[A4['callouts'][x[2]]['unit'] for _,x in sorted(L4[b].items())])
    else:
        tb=ALT.get(b,b)
        if tb in TYP: add2('t',b,*TYP[tb])
    if b in PHOF: add2('p',b,*PHOF[b])
def reopen():
    global doc,lot4
    doc=pymupdf.open('/home/claude/w/osh.pdf');lot4=pymupdf.open('/home/claude/w/lot4.pdf')
def run(j):
    p,pn,u,tv=j;r,miss=rect_of(pn,u,tv);w,h=crop(pn,r,p['id']);return p['id'],w,h,miss
if __name__=='__main__':
    os.makedirs(SITE+'/img/lots',exist_ok=True);print('чертежей',len(JOBS))
    reopen()
    if 'sheets' in sys.argv:
        J=json.load(open('/home/claude/w/b2.json'));P={p['id']:p for p in J['plans']}
        for p,_,_,_ in JOBS: P[p['id']].update({k:p[k] for k in('lot','poly','blk') if k in p})
        for l,(a,b) in PAGE.items():
            for q,x in((a,'t'),(b,'p')):
                if q: J['lots'][f'lot{l}{x}']=sheet(q,f'lot{l}{x}',l)
        json.dump(J,open('/home/claude/w/b2.json','w'),ensure_ascii=False);sys.exit()
    if 'only' in sys.argv:
        want=set(sys.argv[sys.argv.index('only')+1:]);J=[j for j in JOBS if j[0]['id'] in want]
    else: J=JOBS
    with ProcessPoolExecutor(2,initializer=reopen) as ex: res=list(ex.map(run,J,chunksize=8))
    print('терраса не найдена:',[r[0] for r in res if r[3]])
    if 'only' in sys.argv:
        for l,(a,b) in PAGE.items():
            if l in('4','18','3'): print(l,a and sheet(a,f'lot{l}t',l),b and sheet(b,f'lot{l}p',l))
        sys.exit()
    sz={r[0]:r[1:3] for r in res};lots={}
    for l,(a,b) in PAGE.items():
        for q,x in((a,'t'),(b,'p')):
            if q: lots[f'lot{l}{x}']=sheet(q,f'lot{l}{x}',l)
    json.dump(dict(plans=[dict(p,img=f"img/plans/new/{p['id']}.webp",thumb=f"img/plans/new/thumb/{p['id']}.webp",w=sz[p['id']][0],h=sz[p['id']][1]) for p,_,_,_ in JOBS],pos=pos2,lots=lots),open('/home/claude/w/b2.json','w'),ensure_ascii=False)
