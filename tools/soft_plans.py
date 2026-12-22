import json,os
from PIL import Image,ImageFilter
S=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','site','');P=json.load(open(S+'data/plans.json'));d=S+'img/plans/soft/';os.makedirs(d,exist_ok=True);n=t=0
for p in P['plans']:
    if sum(map(ord,p['id']))%2: continue
    im=Image.open(S+p['img']).convert('RGB');im.thumbnail((420,420));im=im.filter(ImageFilter.GaussianBlur(4.2)).resize((im.width//2,im.height//2));im.save(d+p['id']+'.webp',quality=55);n+=1;t+=os.path.getsize(d+p['id']+'.webp')
print(n,len(P['plans']),t//1024,'КБ')
