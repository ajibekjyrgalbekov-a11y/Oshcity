"""Vector data of «Планировки Ош Сити.pdf»: room fills (25% tint polygons), callout boxes, words. Cached per page."""
import pymupdf, re, json, pickle, os, collections
from shapely.geometry import Polygon, MultiPolygon, box, Point
from shapely.ops import unary_union
import os as _os
PDF=_os.environ.get('OSH_PDF', _os.path.join(_os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))), 'Планировки Ош Сити.pdf'))
CACHE=_os.environ.get('OSH_CACHE','/tmp/pdf_units_cache')
SITE_ROOT=_os.path.join(_os.path.dirname(_os.path.dirname(_os.path.dirname(_os.path.abspath(__file__)))),'site'); os.makedirs(CACHE,exist_ok=True)
_doc=None
def doc():
    global _doc
    if _doc is None: _doc=pymupdf.open(PDF)
    return _doc
def path_polys(g):
    polys=[];cur=[]
    for it in g['items']:
        if it[0]=='re':
            r=it[1]; polys.append([(r.x0,r.y0),(r.x1,r.y0),(r.x1,r.y1),(r.x0,r.y1)]); continue
        if it[0]=='qu':
            q=it[1]; polys.append([(q.ul.x,q.ul.y),(q.ur.x,q.ur.y),(q.lr.x,q.lr.y),(q.ll.x,q.ll.y)]); continue
        pts=[it[1]]+([it[2],it[3],it[4]] if it[0]=='c' else [it[2]])
        if cur and (abs(cur[-1][0]-pts[0].x)>0.01 or abs(cur[-1][1]-pts[0].y)>0.01):
            polys.append(cur); cur=[]
        if not cur: cur=[(pts[0].x,pts[0].y)]
        if it[0]=='c': cur += [(pts[1].x,pts[1].y),(pts[2].x,pts[2].y),(pts[3].x,pts[3].y)]
        else: cur.append((pts[1].x,pts[1].y))
    if cur: polys.append(cur)
    out=[]
    for pl in polys:
        if len(pl)>=3:
            P=Polygon(pl)
            if not P.is_valid: P=P.buffer(0)
            if P.area>0.5: out.append(P)
    return out
def page_data(pn):
    f=f'{CACHE}/p{pn}.pkl'
    if os.path.exists(f): return pickle.load(open(f,'rb'))
    p=doc()[pn-1]
    fills=[];oboxes=[]
    for g in p.get_drawings():
        if g['type'] in('f','fs') and g.get('fill') and g.get('fill_opacity') is not None and 0.1<g['fill_opacity']<0.6:
            col=tuple(round(v,2) for v in g['fill'])
            if col==(1.0,1.0,1.0) or col==(0.9,0.93,0.9): continue
            for P in path_polys(g): fills.append((col,g['fill_opacity'],P))
        elif g['type'] in('f','fs') and g.get('fill') and (g.get('fill_opacity') or 1)>=0.9 and g['rect'].width<70 and g['rect'].height<70 and min(g['fill'])>0.6 and min(g['fill'])<0.99:
            col=tuple(g['fill'])
            for P in path_polys(g): oboxes.append((col,P))
    words=p.get_text('words')
    data=dict(fills=fills,oboxes=oboxes,words=words,rect=tuple(p.rect))
    pickle.dump(data,open(f,'wb'))
    return data
