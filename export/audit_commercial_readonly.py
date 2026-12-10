import base64
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
import json
import re
import subprocess
from urllib.parse import urljoin, urlsplit
from urllib.request import urlopen

from playwright.sync_api import sync_playwright
from export import ci_login


def fetch_json(path):
    with urlopen("https://ajibekoshcity.com/data/" + path, timeout=20) as response:
        return json.load(response)


inventory = fetch_json("commercial.json")
manifest = fetch_json("commercial-plans.json")
already_matched = set(manifest) | {str(value) for value in range(178747, 178752)}
rooms = [room for room in inventory["rooms"] if room["id"] not in already_matched]
JS = r"""
async (rooms) => {
  const results = [];
  for (let start=0; start<rooms.length; start+=8) {
    const batch = await Promise.all(rooms.slice(start,start+8).map(async room => {
      try {
        const response = await fetch("/kvartiry/" + room.id, { signal:AbortSignal.timeout(12000) });
        if (!response.ok || !new URL(response.url).pathname.startsWith("/kvartiry/")) return {id:room.id,error:"card unavailable"};
        const doc = new DOMParser().parseFromString(await response.text(),"text/html");
        const fields = new Map([...doc.querySelectorAll("tr")].map(row =>
          [...row.querySelectorAll("td,th")].slice(0,2).map(c=>c.textContent.replace(/\s+/g," ").trim())));
        const block = fields.get("Блок:"), area = Number((fields.get("м2:") || "").replace(",","."));
        const status = fields.get("Статус:");
        const number = fields.get("№ подьезда:");
        if (block !== room.block || area !== room.area || number !== room.number)
          return {id:room.id, error:"block, unit or area mismatch", block, area, number};
        const assets = new Map();
        for (const node of doc.querySelectorAll("img[src],a[href],iframe[src],object[data],embed[src],source[src],[data-src]")) {
          const raw = node.getAttribute("src") || node.getAttribute("href") || node.getAttribute("data") || node.getAttribute("data-src");
          if (!raw || raw.startsWith("data:") || raw.startsWith("#")) continue;
          const url = new URL(raw,response.url);
          if (!["dbbase.kutstroy.kg","base.kutstroy.kg"].includes(url.hostname)) continue;
          const label = (node.getAttribute("alt") || node.getAttribute("title") || node.textContent || "").trim().slice(0,70);
          const path = url.pathname;
          const planHint = /планировк|floor.?plan|layout|черт[её]ж/i.test(label+" "+path);
          const media = /\.(?:pdf|png|jpe?g|webp|dwg|svg)(?:$|\/)/i.test(path);
          const staticUi = /(?:logo|zast\.jpg|avatar|favicon|sprite|\/icons?\/)/i.test(path);
          if ((planHint || media) && !staticUi) assets.set(url.origin + path,{url:url.origin+path,label, tag:node.tagName});
        }
        return {id:room.id, status, assets:[...assets.values()]};
      } catch { return {id:room.id,error:"card request failed"}; }
    }));
    results.push(...batch);
  }
  return results;
}
"""


class CardAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag not in {"img", "a", "iframe", "object", "embed", "source"}:
            return
        value = a.get("src") or a.get("href") or a.get("data") or a.get("data-src") or ""
        if not value or value.startswith(("#", "data:")):
            return
        url = urlsplit(urljoin("https://base.kutstroy.kg/", value))
        if url.hostname not in {"dbbase.kutstroy.kg", "base.kutstroy.kg"}:
            return
        label = (a.get("alt") or a.get("title") or "")[:70]
        if not re.search(r".(?:pdf|png|jpe?g|webp|svg)$|планировк|floor.?plan|layout|черт[её]ж", url.path + " " + label, re.I):
            return
        if re.search(r"logo|zast.jpg|avatar|favicon|sprite|/icons?/", url.path, re.I):
            return
        clean_url = f"{url.scheme}://{url.netloc}{url.path}"
        self.assets[clean_url] = {"url": clean_url, "label": label, "tag": tag}


def custom_card(room):
    try:
        with urlopen("https://base.kutstroy.kg/custom-card/" + room["id"], timeout=12) as response:
            if not urlsplit(response.url).path.startswith("/custom-card/"):
                return {"id": room["id"], "error": "custom card redirected"}
            parser = CardAssets()
            parser.feed(response.read(1_500_000).decode("utf8", "replace"))
            return {"id": room["id"], "assets": list(parser.assets.values())}
    except OSError:
        return {"id": room["id"], "error": "custom card unavailable"}


with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    page = browser.new_page()
    if not ci_login(page):
        raise SystemExit("Database authorization unavailable")
    details = page.evaluate(JS, rooms)
    browser.close()

with ThreadPoolExecutor(max_workers=8) as pool:
    custom = list(pool.map(custom_card, rooms))

payload = json.dumps({
    "total": len(rooms), "inventory_updated": inventory["updated"],
    "detailErrors": [row for row in details if "error" in row],
    "statuses": {status: sum(r.get("status") == status for r in details)
                 for status in sorted({r["status"] for r in details if r.get("status")})},
    "detailAssets": [row for row in details if row.get("assets")],
    "linkedErrors": [row for row in custom if "error" in row],
    "linkedAssets": [row for row in custom if row.get("assets")],
}, ensure_ascii=False, separators=(",", ":")).encode()
for i in range(0, len(payload), 400):
    result = subprocess.run(
        ["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", "export/audit-public.pem",
         "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256"],
        input=payload[i:i+400], capture_output=True, check=True,
    )
    print("KUT_AUDIT_SEALED " + base64.b64encode(result.stdout).decode(), flush=True)
