import geom,json,os
from concurrent.futures import ProcessPoolExecutor
def f(i):
    try: return i,sum(r['t']=='balcony' for r in geom.geom(i)['rooms'])
    except Exception as e: return i,-1
if __name__=='__main__':
    I=[x[:-5] for x in os.listdir('info')];O={i:sum(t=='balcony' for t,_ in json.load(open(f'info/{i}.json')).get('rooms',[])) for i in I}
    with ProcessPoolExecutor(2,max_tasks_per_child=80) as ex: R=dict(ex.map(f,I,chunksize=8))
    c=[i for i in I if R[i]>O[i]];open('fixed.txt','w').write(' '.join(c));print(len(c),'меньше',[i for i in I if R[i]<O[i]][:9],c[:12])
