import sys,os,json,traceback
import ren,cv2
from concurrent.futures import ProcessPoolExecutor
PL=json.load(open('/home/claude/oshcity/site/data/plans.json'));SU=json.load(open('/home/claude/oshcity/site/data/sun.json'))['plans']
D='/home/claude/oshcity/site/img/plans/reno/';os.makedirs(D,exist_ok=True);os.makedirs('/home/claude/w/info',exist_ok=True)
J={j[0]['id'] for j in ren.B.JOBS};side={i:tuple(map(int,v[0])) for b in SU.values() for i,v in b.items()}
used=[a['id'] for a in json.load(open('/home/claude/w/fl.json')) if a.get('id')]
al={a if not a.startswith('op5as6_') else a.replace('op5as6_','op6_') for v in PL['byBlockPos'].values() for g in v.values() for a in g}|{a.replace('op5as6_','op6_') for a in used}
order=[i for i in dict.fromkeys([a.replace('op5as6_','op6_') for a in used]+sorted(al)) if i in J]
def one(i):
    f=f'/home/claude/w/info/{i}.json'
    if os.path.exists(f): return
    try:
        im=ren.render(i,side.get(i,(1,)));cv2.imwrite(D+i+'.webp',im,[cv2.IMWRITE_WEBP_QUALITY,74]);json.dump(ren.render.info,open(f,'w'))
    except Exception as e: json.dump(dict(err=repr(e)+traceback.format_exc()[-300:]),open(f,'w'))
if __name__=='__main__':
    import qc
    want=[i for i in order if i in qc.bad and not all(w.startswith('без подписи') for w in qc.bad[i])]
    if 'fix' in sys.argv:
        want=[i for i in open('/home/claude/w/fixed.txt').read().split() if os.path.exists(f'/home/claude/w/info/{i}.json')]
        order=want
        for i in want: os.remove(f'/home/claude/w/info/{i}.json')
    print(len(order),'нет в JOBS',[i for i in al if i not in J][:20],flush=True)
    for pn in {j[1] for j in ren.B.JOBS}: ren.page(pn);ren.tiles(pn)
    cv2.setNumThreads(1)
    with ProcessPoolExecutor(2,max_tasks_per_child=60) as ex: list(ex.map(one,order,chunksize=4))
    print('готово')
