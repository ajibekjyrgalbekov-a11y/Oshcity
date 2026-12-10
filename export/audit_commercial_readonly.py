import base64
import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright
from export import ci_login

BLOCKS = "20 21 127 128 129 130".split()
JS = r"""
async (blocks) => {
  const wanted = new Set(blocks);
  const paths = new Map(Object.entries({4:5893,5:5894,6:5895,7:6000,14:5904,15:5905,16:5906,17:5907,18:5748,19:5749,20:5750,102:5882}).map(([b,id]) => [b,`/object/49/${id}`]));
  const direct = new Map();
  const directory = new Set();
  const apt = new Map();
  async function read(path) {
    const r = await fetch(path, {signal: AbortSignal.timeout(12000)});
    if (!r.ok || new URL(r.url).pathname.startsWith('/login')) return null;
    return new DOMParser().parseFromString(await r.text(), 'text/html');
  }
  async function batch(list, visit) {
    for (let i=0; i<list.length; i+=8) {
      await Promise.all(list.slice(i,i+8).map(async item => {try {await visit(item)} catch {}}));
    }
  }
  function links(doc, base, block) {
    for (const a of doc.querySelectorAll('a[href]')) {
      const url = new URL(a.getAttribute('href'),base);
      if (url.origin !== location.origin) continue;
      const path = url.pathname;
      const label = (a.innerText || a.textContent || '').replace(/\s+/g,' ').trim();
      if (/^\/object\/49\/\d+\/?$/.test(path)) {
        const b = label.match(/^(?:блок\s*)?(\d+)\b/i)?.[1] || block;
        if(wanted.has(b) && !paths.has(b)) paths.set(b,path);
      }
      if (path === '/object/49' && url.searchParams.has('page')) directory.add(url.href);
      const id = path.match(/^\/kvartiry\/(\d+)$/)?.[1];
      if (!id) continue;
      const apartment = label.match(/^(\d+)-б,/);
      if (apartment && wanted.has(apartment[1]) && !apt.has(apartment[1])) apt.set(apartment[1],id);
      if (/^\d+\s*НП\s*\(/i.test(label)) direct.set(id, block || direct.get(id) || null);
    }
  }
  links(document,location.href);
  const routes = [0,1,2,3,4,5,6].map(room => `/object/49/6013?fname=&fstatus=0&fcurator=0&fetaj=0&froom=${room}&blokradio=1`);
  const variants = [1,3].map(status => `/object/49/6013?fname=&fstatus=${status}&fcurator=0&fetaj=0&froom=0&blokradio=1`);
  await batch([...directory,...routes,...variants],async path => {
    const doc=await read(path);
    if(doc) links(doc,new URL(path,location.origin));
  });
  await batch([...apt].filter(([b])=>!paths.has(b)),async ([b,id]) => {
    const path='/kvartiry/'+id, doc=await read(path);
    if(doc) links(doc,new URL(path,location.origin),b);
  });
  const target = new Set(["21","128"]);
  const nearby = new Set();
  for (const [block,path] of paths) {
    if (![...target].some(b => !paths.has(b) && Math.abs(Number(block) - Number(b)) <= 2)) continue;
    const id = +path.replace(/\/$/, "").split("/").pop();
    if (!id) continue;
    for (let diff = -5; diff <= 5; diff++) nearby.add(id + diff);
  }
  await batch([...nearby], async id => {
    const path = "/object/49/" + id;
    const doc = await read(path);
    if (!doc || !doc.querySelector('select[name="fstatus"], input[name="fname"]')) return;
    const breadcrumb = [...doc.querySelectorAll('.breadcrumb li, [aria-label="breadcrumb"] li, [aria-label="Breadcrumb"] li')]
      .map(li => li.textContent.trim()).at(-1);
    const b = breadcrumb?.match(/^(?:блок\s*)?(\d+)$/i)?.[1];
    if (target.has(b)) paths.set(b,path);
  });
  const checked = new Set();
  const counts = Object.fromEntries(blocks.map(b=>[b,{found:0,free:0,statusUnknown:0}]));
  await batch([...paths],async ([b,path])=>{
    const doc=await read(path);
    if(!doc || !doc.querySelector('select[name="fstatus"], input[name="fname"]')) return;
    checked.add(b);
    links(doc,new URL(path,location.origin),b);
  });
  await batch([...direct],async ([id,fallback])=>{
    let b=fallback;
    try {
      const doc=await read('/kvartiry/'+id);
      if(!doc) throw Error();
      const fields = new Map([...doc.querySelectorAll('tr')].map(row=>[...row.querySelectorAll('td,th')].slice(0,2).map(c=>c.textContent.replace(/\s+/g,' ').trim())));
      b=fields.get('Блок:') || b;
      if(!wanted.has(b)) return;
      const status=fields.get('Статус:');
      counts[b].found++;
      if(/^не\s+продан$/i.test(status || '')) counts[b].free++;
      if(!status) counts[b].statusUnknown++;
    } catch {
      if(wanted.has(b)){ counts[b].found++; counts[b].statusUnknown++; }
    }
  });
  return {checked:[...checked],counts, projectPages:directory.size, apartmentLinks:apt.size, resolved:[...paths.keys()] };
}
"""

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    page = browser.new_page()
    if not ci_login(page):
        raise SystemExit("Database authorization unavailable")
    page.goto("https://dbbase.kutstroy.kg/object/49", wait_until="domcontentloaded", timeout=30000)
    result = page.evaluate(JS, BLOCKS)
    browser.close()

data = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode()
for offset in range(0, len(data), 400):
    encrypted = subprocess.run(
        ["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", "export/audit-public.pem",
         "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256"],
        input=data[offset:offset + 400], capture_output=True, check=True,
    ).stdout
    print("KUT_AUDIT_SEALED " + base64.b64encode(encrypted).decode(), flush=True)
