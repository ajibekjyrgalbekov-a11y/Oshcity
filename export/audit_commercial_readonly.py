import base64
import json
import subprocess

from playwright.sync_api import sync_playwright
from export import ci_login

IDS = ["178747", "178748", "178749", "178750", "178751"]
JS = r"""
async () => {
  const fields = Object.fromEntries([...document.querySelectorAll("tr")].map(row =>
    [...row.querySelectorAll("td,th")].slice(0,2).map(e=>e.textContent.trim())).filter(pair=>pair.length===2));
  const attachments = [...document.querySelectorAll("img[src],a[href],iframe[src],object[data],embed[src]")]
    .map(e => ({ tag:e.tagName, label:(e.getAttribute("alt") || e.getAttribute("title") || e.textContent || "").trim().slice(0,90),
                url:e.src || e.href || e.data || "" }))
    .filter(x => /планировк|floor.?plan|layout|\/uploads?\/|\/storage\/|\.pdf(?:[?#]|$)/i.test(x.label+" "+x.url))
    .filter(x => !/logo|avatar|favicon/i.test(x.url))
    .map(x => ({tag:x.tag,label:x.label,path:new URL(x.url,location.href).pathname}));
  return {block:fields["Блок:"],number:fields["№ подьезда:"],area:fields["м2:"],status:fields["Статус:"],attachments};
}
"""

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page()
    if not ci_login(page):
        raise SystemExit("Database authorization unavailable")
    result = {}
    for room in IDS:
        page.goto(f"https://dbbase.kutstroy.kg/kvartiry/{room}", wait_until="domcontentloaded", timeout=20000)
        result[room] = page.evaluate(JS)
    browser.close()

data = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode()
for i in range(0, len(data), 400):
    result = subprocess.run(
        ["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", "export/audit-public.pem",
         "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256"],
        input=data[i:i+400], capture_output=True, check=True,
    )
    print("KUT_AUDIT_SEALED " + base64.b64encode(result.stdout).decode(), flush=True)
