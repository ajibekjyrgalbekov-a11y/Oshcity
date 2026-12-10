import json
import os
import re
from pathlib import Path


SCRAPE = r"""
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
      const match = label.match(/^(\d+)\s*НП\s*\(\s*(\d+(?:[.,]\d+)?)\s*м[²2]\s*\)$/i);
      if (match) direct.set(id, {
        block: block || direct.get(id)?.block || null,
        number: match[1],
        area: Number(match[2].replace(",", "."))
      });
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
  const target = new Set(blocks.filter(block => !paths.has(block)));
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
  const available = [];
  const errors = new Set();
  await batch([...paths], async ([b,path])=>{
    const doc=await read(path);
    if(!doc || !doc.querySelector('select[name="fstatus"], input[name="fname"]')) return;
    checked.add(b);
    links(doc,new URL(path,location.origin),b);
  });
  await batch([...direct], async ([id,room])=>{
    let block = room.block;
    try {
      const doc = await read("/kvartiry/" + id);
      if (!doc) throw Error();
      const fields = new Map([...doc.querySelectorAll("tr")].map(row =>
        [...row.querySelectorAll("td,th")].slice(0,2).map(cell => cell.textContent.replace(/\s+/g, " ").trim())));
      const actualBlock = fields.get("Блок:");
      if (!actualBlock || (block && block !== actualBlock)) throw Error();
      block = actualBlock;
      if (!wanted.has(block)) return;
      const number = fields.get("№ подьезда:") || room.number;
      const area = Number((fields.get("м2:") || "").replace(",", "."));
      const status = fields.get("Статус:");
      if (!status || number !== room.number || !Number.isFinite(area) || area !== room.area) throw Error();
      if (/^не\s+продан$/i.test(status)) available.push({id, block, number, area});
    } catch {
      if (wanted.has(block)) errors.add(block);
    }
  });
  for (const b of errors) checked.delete(b);
  return {available, checked:[...checked], incomplete:blocks.filter(b => !checked.has(b)), candidates:direct.size};

}
"""


def export_commercial(page, root, updated):
    root = Path(root)
    source = (root / "site/js/app.js").read_text(encoding="utf-8")
    match = re.search(r"\bconst commercialBlocks = (\{[^\n]+\});", source)
    blocks = json.loads(match[1].replace("'", '"'))
    page.goto("https://dbbase.kutstroy.kg/object/49", wait_until="domcontentloaded", timeout=30000)
    if "/login" in page.url:
        raise ValueError("Commercial project requires sign-in")
    result = page.evaluate(SCRAPE, list(blocks))
    rows = result["available"]
    checked = result["checked"]
    incomplete = result["incomplete"]
    if len(checked) < len(blocks) / 2 or not result["candidates"]:
        raise ValueError(f"Commercial inventory incomplete: {len(checked)} of {len(blocks)} blocks")
    print(f"Commercial read: {len(checked)} blocks checked, {len(rows)} available; "
          f"unverified blocks: {', '.join(incomplete) or 'none'}", flush=True)
    output = root / "site/data/commercial.json"
    rows.sort(key=lambda room: (int(room["block"]), int(room["number"]), int(room["id"])))
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps({"updated": updated, "rooms": rows, "checkedBlocks": checked}, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, output)
    return len(rows)
