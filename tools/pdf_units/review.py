import vec
import gen,pickle,collections,os
from PIL import Image,ImageDraw,ImageFont
res=pickle.load(open(vec.CACHE+'/match.pkl','rb'))
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
units=collections.defaultdict(list)
for r in res:
    if r['ch']: units[(r['ch']['c']['pn'],r['ch']['c']['unit'])].append(r)
os.makedirs('rev',exist_ok=True)
os.makedirs('rev/thumb',exist_ok=True); gen.OUT='rev'
pids={}
for (pn,ui),rs in sorted(units.items()):
    c=rs[0]['ch']['c'];pid=f"pdf{pn:02d}_b{c['block']}_{int(round(c['area']*100))}"
    while pid in pids.values(): pid+='m'
    pids[(pn,ui)]=pid
    gen.render(pn,ui,pid)
pickle.dump(pids,open(vec.CACHE+'/pids.pkl','wb'))
# sheets
items=sorted(units.items())
per=20
for s in range(0,len(items),per):
    sheet=Image.new('RGB',(5*300,4*340),'white');dr=ImageDraw.Draw(sheet)
    for k,((pn,ui),rs) in enumerate(items[s:s+per]):
        im=Image.open(f'rev/thumb/{pids[(pn,ui)]}.webp');im.thumbnail((290,290))
        x=(k%5)*300;y=(k//5)*340;sheet.paste(im,(x+5,y+5))
        c=rs[0]['ch']['c'];keys=sorted(set((r['o']['b'],r['o']['n'],r['o']['a']) for r in rs))
        dr.text((x+5,y+298),f"{s+k} p{pn} b{c['block']} {c['area']} r{c['rooms']}",fill=(0,0,0),font=F)
        dr.text((x+5,y+316),' '.join(f"{b}/{n}:{a}" for b,n,a in keys[:3])+('…' if len(keys)>3 else ''),fill=(160,0,0),font=F)
    sheet.save(f'rev/sheet{s//per:02d}.png')
print(len(items))
