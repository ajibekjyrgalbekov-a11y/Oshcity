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
  const project = await get("/object/49");
  const paths = new Map();
  for (const link of project.querySelectorAll('a[href*="/object/49/"]')) {
    const block = link.textContent.trim();
    const path = new URL(link.getAttribute("href"), location.origin).pathname;
    if (/^\/object\/49\/\d+$/.test(path) && blocks.includes(block)) paths.set(block, path);
  }
  if (paths.size !== blocks.length) throw new Error("Commercial block directory is incomplete");
  const candidates = (await batch([...paths], async ([block, path]) => {
    const doc = await get(path);
    if (!doc.querySelector('select[name="fstatus"], input[name="fname"]')) throw new Error("Invalid commercial block page");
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
  if (!candidates.length) throw new Error("No commercial rooms recognized");
  return (await batch(candidates, async (room) => {
    const doc = await get("/kvartiry/" + room.id);
    const fields = new Map([...doc.querySelectorAll("tr")].map(row =>
      [...row.querySelectorAll("td,th")].slice(0, 2).map(cell => cell.textContent.replace(/\s+/g, " ").trim())));
    const status = fields.get("Статус:");
    if (!status || fields.get("Блок:") !== room.block) throw new Error("Commercial room detail did not match the block");
    return /^не\s+продан$/i.test(status) ? room : null;
  })).filter(Boolean);
}
"""


def export_commercial(page, root, updated):
    root = Path(root)
    source = (root / "site/js/app.js").read_text(encoding="utf-8")
    match = re.search(r"\bconst commercialBlocks = (\{[^\n]+\});", source)
    blocks = json.loads(match[1].replace("'", '"'))
    rows = page.evaluate(SCRAPE, list(blocks))
    output = root / "site/data/commercial.json"
    if not rows and output.exists() and json.loads(output.read_text(encoding="utf-8")).get("rooms"):
        raise ValueError("Commercial inventory unexpectedly returned no available rooms")
    rows.sort(key=lambda room: (int(room["block"]), int(room["number"]), int(room["id"])))
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps({"updated": updated, "rooms": rows}, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, output)
    return len(rows)
