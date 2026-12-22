import sys,pickle,os,math,collections
sys.path.insert(0,'/home/claude/w/gen')
import build2 as B
import pymupdf
def key(pid): return next(j for j in B.JOBS if j[0]['id']==pid)
if __name__=='__main__':
    p,pn,u,t=key('ot20_3');k=B.mpt(pn);U=B.AA(pn)['units'][u];print(p['id'],pn,u,'пт/м',k,U['P'].geom_type,[round(g.area/k/k,2) for g in getattr(U['P'],'geoms',[U['P']])])
    r,_=B.rect_of(pn,u,t);print(r)
    pg=B.PG(pn);D=pg.get_drawings();print(len(D))
    c=collections.Counter();ex={}
    for g in D:
        if not pymupdf.Rect(g['rect']).intersects(r) and not (r.contains(g['rect'].tl)): continue
        kk=(g['type'],tuple(round(v,2) for v in (g.get('color') or ())),tuple(round(v,2) for v in (g.get('fill') or ())),round(g.get('width') or 0,3),''.join(sorted(set(i[0] for i in g['items']))),round(g.get('fill_opacity') or 0,2))
        c[kk]+=1;ex.setdefault(kk,(g['rect'],len(g['items'])))
    for a,n in c.most_common(45): print(n,a,[round(v,2) for v in ex[a][0]],ex[a][1])
    print([w[4] for w in pg.get_text('words',clip=r)][:80])
