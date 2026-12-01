"""Check source formats and withdrawn status using synthetic, non-personal fixtures."""
import importlib.util
import json
from pathlib import Path
import subprocess

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('projects',root/'export/projects.py')
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
fixture=''.join([
    '1-б, 1-под, 5-этаж, 1-кв, (40.19 м2)',
    '2-б, 1-под, 5-этаж, 2-кв, 56.29 м²',
    '3-б, 1-под, 5-этаж, 3-кв, 56.29 м²',
    'Квартира снята с продажи',
    '4-б, 1-под, -1-этаж, 1-кв, 20 м²',
])
script='''global.DOMParser=class {parseFromString(s){return {body:{textContent:s},querySelector(){return null}}}};
global.fetch=async url=>{return {ok:true,text:async()=>url.includes('froom=1')?FIXTURE:''}};
const fn=SCRAPER;
fn({project:'34',seed:'/object/34/1',sector:null}).then(rows=>process.stdout.write(JSON.stringify(rows)));
'''.replace('FIXTURE',json.dumps(fixture)).replace('SCRAPER',module.SCRAPE)
result=subprocess.run(['node','-e',script],capture_output=True,text=True,check=True,encoding='utf-8')
parsed=json.loads(result.stdout)
rows=parsed['rows']
assert parsed['withdrawn']==1
assert [a['b'] for a in rows]==['1','2'], rows
assert all(set(a)=={'project','sector','b','p','f','n','a','r','id'} for a in rows)
assert parsed['ok'] is True and parsed['matched']==4 and parsed['withdrawn']==1
print('Project exporter formats and withdrawn filtering passed')

previous=[{'project':'34','id':'old'}]*5+[{'project':'41','id':'altai'},{'project':'24','id':'gold'}]
# A real shorter list, including zero, replaces the published apartments.
assert module.keep_or_replace(previous,'34',[{'project':'34','id':'kept'}],False)==[{'project':'34','id':'kept'}]
assert module.keep_or_replace(previous,'34',[],False)==[]
# Login, HTTP, or a body with no cards keeps the previous list. Other projects are untouched.
assert module.fetch_failed({'ok':False,'login':True,'matched':0,'form':False}) is True
assert module.fetch_failed({'ok':False,'status':500,'matched':0,'form':False}) is True
assert module.fetch_failed({'ok':True,'matched':0,'form':False,'rows':[]}) is True
assert module.fetch_failed({'ok':True,'matched':0,'form':True,'rows':[]}) is False
assert module.fetch_failed({'ok':True,'matched':8,'form':True,'rows':[{'id':'kept'}]}) is False
assert module.keep_or_replace(previous,'34',[],True)==[{'project':'34','id':'old'}]*5
# Plain Алтай is never written back, even from the previous file.
assert module.keep_or_replace(previous,'41',[{'project':'41','id':'back'}],False)==[]
assert '41' not in module.active_projects(json.loads((root/'export/project-terms.json').read_text()))
assert set(module.active_projects(json.loads((root/'export/project-terms.json').read_text())))=={'42','34','24'}
print('Database list replaces the published one; a failed fetch keeps that project only')

import tempfile
spec=importlib.util.spec_from_file_location('osh_export',root/'export/export.py')
osh=importlib.util.module_from_spec(spec)
spec.loader.exec_module(osh)
gone={'b':'1','p':1,'f':2,'n':3,'a':40.19,'r':1,'s':'free'}
back={'b':'1','p':1,'f':4,'n':5,'a':54.2,'r':2,'s':'free'}
key=lambda a:(a['b'],a['p'],a['f'],a['n'])
old={key(gone)}
rows=[dict(back)]
for item in rows:
    if item['s']=='free' and key(item) not in old:
        item['new']=True
with tempfile.TemporaryDirectory() as tmp:
    site=Path(tmp)/'site'
    (site/'data'/'blocks').mkdir(parents=True)
    (site/'kv').mkdir()
    (site/'kv'/'1-1-2-3.html').write_text('old page',encoding='utf-8')
    osh.write_site_data(rows, '2026-11-30 22:00', site_data=str(site/'data'))
    block=json.loads((site/'data'/'blocks'/'1.json').read_text())
    assert [a['n'] for a in block['apartments']]==[5]
    assert block['apartments'][0].get('new') is True
    assert (site/'kv'/'1-1-4-5.html').is_file()
    assert not (site/'kv'/'1-1-2-3.html').exists()
    page=(site/'kv'/'1-1-4-5.html').read_text(encoding='utf-8')
    assert '1-1-4-5' in page and '54,2' in page
print('A free apartment missing from the site is added back with its page; a missing one is removed')
