import pickle,json,math,collections,re,os,sys
import pymupdf
from PIL import Image,ImageDraw
from shapely.geometry import Point
from shapely.ops import unary_union
import match,vec
IDX=match.IDX;ALL=match.ALL
M=json.load(open('missing.json'))
# all DB flats per block for numbering fit
R=vec.SITE_ROOT+'/data/blocks/'
DB={}
import glob as _g
for _f in _g.glob(R+'*.json'):
    b=json.load(open(_f))['b']
    DB[b]=json.load(open(_f))['apartments']
PHPAGES={3,5,13,14,15,17,19,21,23,25,27,28}
MAXF={b:max(a['f'] for a in v) for b,v in DB.items()}
def is_ph(o):
    b=o['b']
    if o['f']!=MAXF[b]: return False
    lower=[a for a in DB[b] if a['f']<o['f']]
    if any(a['n']==o['n'] and abs(a['a']-o['a'])<0.02 for a in lower): return False
    return o['a']>=95 or not lower
def lot_pages(b): return match.LOTPAGES.get(match.CFGB.get(b),[])
def same_block(b):
    pb=match.PDFBLOCK.get(b,b);pages=lot_pages(b)
    return [c for c in ALL if c['pn'] in pages and c['block']==pb]
FIT={}
def fit(b,pn):
    k=(b,pn)
    if k in FIT: return FIT[k]
    S=same_block(b);flats={}
    for a in DB[b]:
        best=min(S,key=lambda c:abs(c['area']-a['a'])) if S else None
        if best and best['pn']==pn and abs(best['area']-a['a'])/a['a']<=0.03: flats.setdefault(a['n'],a['a'])
    r=match.angle_fit(pn,match.PDFBLOCK.get(b,b),flats) if flats else None
    FIT[k]=r;return r
PROFILE={}
def pblocks():
    g=collections.defaultdict(list)
    for c in ALL:
        if c['block']: g[(c['pn'],c['block'])].append(c)
    return g
PB=pblocks()
def profile(b):
    if b in PROFILE: return PROFILE[b]
    own=set((pn,match.PDFBLOCK.get(b,b)) for pn in lot_pages(b))
    keys=set((a['n'],a['a'],a['r']) for a in DB[b])
    sc=[]
    for P,cs in PB.items():
        if P in own: continue
        tot=0
        for n,a,r in keys:
            m=[abs(c['area']-a)/a for c in cs if c['rooms']==r]
            tot+=min(min(m) if m else 1,0.1)
        sc.append((tot/len(keys),P))
    sc.sort();PROFILE[b]=sc;return sc
def pick_tie(o,best,S):
    ties=[c for c in S if abs(c['area']-best['area'])<0.02 and c['pn']==best['pn'] and c['block']==best['block']]
    if len(ties)<=1: return best,''
    b=o['b'] if best['block']==match.PDFBLOCK.get(o['b'],o['b']) else None
    f=fit(b,best['pn']) if b else None
    if f:
        m,cost=f;hit=[c for c in ties if c['i']==m.get(o['n'])]
        if hit: return hit[0],'tie-fit'
    return best,'tie-nofit'
def same_type(o,tol):
    a,rr=o['a'],o['r']
    ph=is_ph(o)
    for score,P in profile(o["b"])[:8]:
        if score>0.03: break
        if (P[0] in PHPAGES)!=ph: continue
        cs=[c for c in PB[P] if c['rooms']==rr and abs(c['area']-a)/a<=tol]
        if cs and P[1] in DB:
            f=fit(P[1],P[0])
            if f:
                ci=f[0].get(o['n']);hit=[c for c in PB[P] if c['i']==ci and c['rooms']==rr and abs(c['area']-a)/a<=0.03]
                if hit: return dict(rule='same-type block',c=hit[0],diff=round(hit[0]['area']-a,2),tie='num-fit',typescore=round(score,4))
        if cs:
            best=min(cs,key=lambda c:abs(c['area']-a))
            ch,t=pick_tie(o,best,PB[P])
            return dict(rule='same-type block',c=ch,diff=round(ch['area']-a,2),tie=t,typescore=round(score,4))
    return None
def choose(o):
    b,a,rr=o['b'],o['a'],o['r']
    ph=is_ph(o)
    S=[c for c in same_block(b) if (c['pn'] in PHPAGES)==ph]
    own=None
    if S:
        best=min(S,key=lambda c:(abs(c['area']-a),c['rooms']!=rr))
        d=abs(best['area']-a)
        if d/a>0.03:
            f=fit(b,best['pn'])
            if f:
                ci=f[0].get(o['n']);hit=[c for c in S if c['pn']==best['pn'] and c['i']==ci and c['rooms']==rr and abs(c['area']-a)/a<=0.035]
                if hit: return dict(rule='same block, nearest area',c=hit[0],diff=round(hit[0]['area']-a,2),tie='num-fit')
        if d<=0.02 or best['rooms'] in (rr,None):
            ch,t=pick_tie(o,best,S)
            if d>0.02:
                f=fit(b,best['pn'])
                if f:
                    ci=f[0].get(o['n']);hit=[c for c in S if c['pn']==best['pn'] and c['i']==ci and c['rooms']==rr and abs(c['area']-a)/a<=0.03]
                    if hit and hit[0] is not ch: ch,t=hit[0],'num-fit'
            own=dict(rule='exact block' if d<=0.02 else 'same block, nearest area',c=ch,diff=round(ch['area']-a,2),tie=t)
    if own and abs(own['diff'])/a<=0.01: return own
    st=same_type(o,0.01)
    if st: return st
    if own and abs(own['diff'])/a<=0.03: return own
    return same_type(o,0.03)
def unit_mask(pn,ui):
    A=IDX[pn];U=A['units'][ui]['P']
    others=unary_union([u['P'] for k,u in enumerate(A['units']) if k!=ui and u['P'].distance(U)<30])
    Mk=U.buffer(8,join_style=2).buffer(-5,join_style=2)
    if not others.is_empty: Mk=Mk.difference(others.buffer(0.6))
    foot=A['feet'][A['units'][ui]['foot']]['P'] if A['units'][ui]['foot'] is not None else None
    if foot is not None: Mk=Mk.intersection(foot)
    if len(getattr(U,'geoms',[U]))>1:
        H=U.convex_hull.buffer(3,join_style=2)
        if not others.is_empty: H=H.difference(others.buffer(0.6))
        if foot is not None: H=H.intersection(foot)
        Mk=unary_union([Mk,H])
    geoms=[g for g in getattr(Mk,'geoms',[Mk]) if g.intersects(U)]
    return unary_union(geoms),U
OUT=vec.SITE_ROOT+'/img/plans/new'
def render(pn,ui,pid):
    Mk,U=unit_mask(pn,ui)
    x0,y0,x1,y1=Mk.bounds;x0-=6;y0-=6;x1+=6;y1+=6
    S=min(16,820/max(x1-x0,y1-y0))
    p=vec.doc()[pn-1]
    pix=p.get_pixmap(matrix=pymupdf.Matrix(S,S),clip=pymupdf.Rect(x0,y0,x1,y1))
    im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    mask=Image.new('L',im.size,0);dr=ImageDraw.Draw(mask)
    for g in getattr(Mk,'geoms',[Mk]):
        dr.polygon([((x-x0)*S,(y-y0)*S) for x,y in g.exterior.coords],fill=255)
        for h in g.interiors: dr.polygon([((x-x0)*S,(y-y0)*S) for x,y in h.coords],fill=0)
    im=Image.composite(im,Image.blend(im,Image.new('RGB',im.size,'white'),.9),mask)
    full=f'{OUT}/{pid}.webp';thumb=f'{OUT}/thumb/{pid}.webp'
    im.save(full,quality=86,method=6);w,h=im.size
    t=im.copy();t.thumbnail((640,640),Image.Resampling.LANCZOS);t.save(thumb,quality=82,method=6)
    return w,h
if __name__=='__main__':
    res=[];
    for o in M:
        ch=choose(o)
        res.append(dict(o=o,ch=ch))
    pickle.dump(res,open(vec.CACHE+'/match.pkl','wb'))
    st=collections.Counter((r['ch']['rule'] if r['ch'] else 'unmatched') for r in res);print(st)
    print(collections.Counter(r['ch']['tie'] for r in res if r['ch']))
