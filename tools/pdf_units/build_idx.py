import vec
import seg,pickle
PAGES=[2,3,4,5,8,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29]
out={}
for pn in PAGES:
    A=seg.assign_blocks(seg.analyze(pn))
    out[pn]=A
pickle.dump(out,open(vec.CACHE+'/idx.pkl','wb'))
for pn,A in out.items():
    import collections
    g=collections.defaultdict(list)
    for c in A['callouts']: g[c['block']].append(c['area'])
    print(pn,{b:sorted(v) for b,v in g.items()} if pn in (2,3,4,5) else {b:len(v) for b,v in g.items()})
