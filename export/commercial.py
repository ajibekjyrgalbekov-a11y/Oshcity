import json
import os
import re
from pathlib import Path


SCRAPE = r"""
async (blocks) => {
  async function get(path) {
    const response = await fetch(path);
    if (!response.ok || new URL(response.url).pathname === "/login") throw new Error("Commercial database request failed");
    return new DOMParser().parseFromString(await response.text(), "text/html");
  }
  async function batch(items, visit) {
    const results = [];
    for (let i = 0; i < items.length; i += 5) {
      results.push(...await Promise.all(items.slice(i, i + 5).map(visit)));
    }
    return results;
  }
  const observed = {4:5893,5:5894,7:6000,14:5904,15:5905,16:5906,17:5907,18:5748,19:5749,20:5750,102:5882};
  const paths = new Map(Object.entries(observed).filter(([block]) => blocks.includes(block))
    .map(([block, id]) => [block, "/object/49/" + id]));
  const projectLinks = [...document.querySelectorAll("a[href]")]
    .map(link => ({ text: link.innerText.trim(), path: new URL(link.href).pathname }))
    .filter(link => /^\/object\/49\/\d+\/?$/.test(link.path));
  for (const link of projectLinks) {
    const block = link.text.match(/^(?:блок\s*)?(\d+)\b/i)?.[1];
    if (block && blocks.includes(block)) paths.set(block, link.path);
  }
  if (!paths.size) throw new Error("Commercial block directory is empty");
  const errors = blocks.filter((block) => !paths.has(block)).map((block) => "missing block " + block);
  const candidates = (await batch([...paths], async ([block, path]) => {
    let doc;
    try {
      doc = await get(path);
    } catch {
      errors.push("unreadable block " + block);
      return [];
    }
    if (!doc.querySelector('select[name="fstatus"], input[name="fname"]')) {
      errors.push("unexpected block page " + block);
      return [];
    }
    const rooms = new Map();
    for (const link of doc.querySelectorAll('a[href*="/kvartiry/"]')) {
      const label = link.textContent.replace(/\s+/g, " ").trim();
      const match = label.match(/^(\d+)\s*НП\s*\(\s*(\d+(?:[.,]\d+)?)\s*м[²2]\s*\)$/i);
      if (!match) continue;
      const url = new URL(link.getAttribute("href"), location.origin);
      const id = url.pathname.match(/^\/kvartiry\/(\d+)$/)?.[1];
      if (id) rooms.set(id, { id, block, number: match[1], area: Number(match[2].replace(",", ".")) });
    }
    return [...rooms.values()];
  })).flat();
  if (!candidates.length) throw new Error("No commercial rooms recognized; " + errors.join(", "));
  const available = (await batch(candidates, async (room) => {
    try {
    const doc = await get("/kvartiry/" + room.id);
    const fields = new Map([...doc.querySelectorAll("tr")].map(row =>
      [...row.querySelectorAll("td,th")].slice(0, 2).map(cell => cell.textContent.replace(/\s+/g, " ").trim())));
    const status = fields.get("Статус:");
    if (!status || fields.get("Блок:") !== room.block) {
      errors.push("unexpected detail for " + room.id + " in block " + room.block);
      return null;
    }
    return /^не\s+продан$/i.test(status) ? room : null;
    } catch {
      errors.push("unreadable detail for " + room.id + " in block " + room.block);
      return null;
    }
  })).filter(Boolean);
  return { available, errors, candidates: candidates.length };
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
    errors = result["errors"]
    print(f"Commercial read: {result['candidates']} candidates, {len(rows)} available; {', '.join(errors[:12])}", flush=True)
    if not rows and errors:
        raise ValueError("No confirmed commercial inventory; " + ", ".join(errors[:12]))
    output = root / "site/data/commercial.json"
    if not rows and output.exists() and json.loads(output.read_text(encoding="utf-8")).get("rooms"):
        raise ValueError("Commercial inventory unexpectedly returned no available rooms")
    if errors and output.exists():
        previous = json.loads(output.read_text(encoding="utf-8"))
        failed_blocks = {re.search(r"(?:block|page) (\d+)$", error)[1] for error in errors
                         if re.search(r"(?:block|page) (\d+)$", error)}
        ids = {room["id"] for room in rows}
        rows.extend(room for room in previous["rooms"] if room["block"] in failed_blocks and room["id"] not in ids)
    rows.sort(key=lambda room: (int(room["block"]), int(room["number"]), int(room["id"])))
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps({"updated": updated, "rooms": rows}, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, output)
    return len(rows)
