"""Ежедневная выгрузка свободных квартир из базы dbbase.kutstroy.kg в site/data/apartments.json.

Пароль нигде не хранится: скрипт использует отдельный профиль Chrome (папка export/profile),
в котором вы один раз входите в базу с галочкой «Запомнить меня».

    python export/export.py --login   # один раз: откроется окно Chrome, войдите в базу и закройте окно
    python export/export.py           # выгрузка на этом компьютере (профиль Chrome)
    python export/export.py --ci      # выгрузка в облаке GitHub: вход по секретам BASE_EMAIL / BASE_PASSWORD

На сайт попадают только свободные квартиры, разложенные по файлам блоков (site/data/blocks/*.json),
и сколько свободных в каждом блоке (site/data/index.json) — без общего итога.
ФИО покупателей и кураторов не выгружаются.
"""
import json, os, re, sys, glob, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROFILE = os.path.join(ROOT, "export", "profile")
OUT = os.path.join(ROOT, "export", "apartments.json")           # полный список — только у вас, в git не попадает
SITE_DATA = os.path.join(ROOT, "site", "data")
CONFIG_JS = os.path.join(ROOT, "site", "js", "config.js")
BASE = "https://dbbase.kutstroy.kg"
OBJECT_PAGE = BASE + "/object/49/6013"          # любой блок ЖК «Ош сити»; поиск идёт по всем блокам

# Выполняется внутри страницы базы (вы уже вошли): статус 1 = не продан, 3 = бронь; комнаты 1..6
SCRAPE_JS = r"""
async (blocks) => {
  const mine = new Set(blocks);
  const res = {};
  const skipped = {};   // свободные квартиры в блоках, которых нет в config.js
  let matched = 0, form = false;
  for (const st of [1, 3]) for (let r = 1; r <= 6; r++) {
    const url = `/object/49/6013?fname=&fstatus=${st}&fcurator=0&fetaj=0&froom=${r}&blokradio=1`;
    let response;
    try { response = await fetch(url); }
    catch (e) { return {ok:false, error:'fetch', rows:[], matched, form, login:false}; }
    if (!response.ok) return {ok:false, status:response.status, rows:[], matched, form, login:false};
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (doc.querySelector('input[name="password"]')) return {ok:false, login:true, rows:[], matched, form};
    if (doc.querySelector('input[name="fname"], select[name="fstatus"], input[name="froom"]')) form = true;
    for (const raw of doc.body.textContent.split('\n')) {
      const l = raw.trim().replace(/\s+/g, ' ');
      const m = l.match(/^(\S+)-б, (\d+)-под, (-?\d+)-этаж, (\d+)-кв, \(\s*([\d.]+) м2\)$/);
      if (!m) continue;
      matched++;
      const b = m[1].replace('\\', '/');
      if (!mine.has(b)) { if (st === 1) skipped[b] = (skipped[b] || 0) + 1; continue; }
      res[[b, m[2], m[3], m[4]].join('|')] = { b, p: +m[2], f: +m[3], n: +m[4], a: +m[5], r, s: st === 1 ? 'free' : 'booked' };
    }
  }
  return {ok:true, rows:Object.values(res), skipped, matched, form, login:false};
}
"""


BISHKEK = datetime.timezone(datetime.timedelta(hours=6))   # Кыргызстан, UTC+6 без перехода на летнее время


def now_local():
    return datetime.datetime.now(BISHKEK)


def my_blocks():
    src = open(CONFIG_JS, encoding="utf-8").read()
    part = src.split("blocks:", 1)[1].split("layouts:", 1)[0]
    return re.findall(r'"([\d/]+)"\s*:\s*\{', part)


def log(msg):
    line = f"{now_local():%Y-%m-%d %H:%M:%S} {msg}"
    print(line)
    with open(os.path.join(ROOT, "export", "log.txt"), "a", encoding="utf-8") as f:
        f.write(line + "\n")


def js_object(src, key):
    """Простой JS-объект из config.js (как terms: {...}) → dict: вырезаем по скобкам, ключи берём в кавычки."""
    i = src.find(key)
    if i < 0:
        return {}
    j = src.index("{", i)
    depth = 0
    for k in range(j, len(src)):
        depth += {"{": 1, "}": -1}.get(src[k], 0)
        if depth == 0:
            break
    body = re.sub(r"//[^\n]*", "", src[j:k + 1])
    body = re.sub(r"([{,\s])([A-Za-z_]\w*)\s*:", r'\1"\2":', body)
    body = re.sub(r",\s*([}\]])", r"\1", body)
    return json.loads(body)


def site_config():
    """Нужное из site/js/config.js: адрес сайта, цены, рассрочка, тип блоков, планировки."""
    src = open(CONFIG_JS, encoding="utf-8").read()
    cfg = {
        "site": re.search(r'siteUrl:\s*"([^"]*)"', src).group(1),
        "rules": [(int(a), int(b)) for a, b in re.findall(r"maxFloor:\s*(\d+),\s*price:\s*(\d+)", src)],
        "down": int(re.search(r"downPayment:\s*(\d+)", src).group(1)),
        "months": int(re.search(r"months:\s*(\d+)", src).group(1)),
        "types": dict(re.findall(r'"([\d/]+)":\s*\{\s*lot:\s*"\d+",\s*type:\s*"(\w*)"', src)),
        "blockTerms": dict(re.findall(r'"([\d/]+)":\s*\{[^}]*?terms:\s*"(\w+)"', src)),
        "baseHandover": (re.search(r'baseHandover:\s*"([^"]*)"', src) or [0, ""])[1],
        "usdRate": int((re.search(r"usdRate:\s*(\d+)", src) or [0, "88"])[1]),
        "terms": js_object(src, "terms:"),
        "layouts": {},
    }
    for t in ("k", "s", "l5"):
        m = re.search(t + r":\s*\{([^}]*)\}", src.split("layouts:", 1)[1])
        cfg["layouts"][t] = dict(re.findall(r'"?([\d.]+)"?:\s*"(\w+)"', m.group(1)))
    return cfg


def quote(a, cfg):
    """Тот же расчёт, что в site/js/calc.js (целые сомы). → (цена, в месяц, только_наличные, цена_в_$, срок_сдачи, взнос, месяцев)"""
    tid = cfg.get("blockTerms", {}).get(a["b"])
    t = cfg.get("terms", {}).get(tid) if tid else None
    if t and t.get("ask"):          # цена по запросу
        return 0, 0, True, 0, t.get("handover", ""), 0, 0
    area_h = round(a["a"] * 100)
    if not t:
        ppm = next((p for mx, p in cfg["rules"] if a["f"] <= mx), cfg["rules"][-1][1])
        total = round(area_h * ppm / 100)
        rest = max(total - cfg["down"], 0)
        return total, rest // cfg["months"], False, 0, cfg.get("baseHandover", ""), cfg["down"], cfg["months"]
    rate = cfg["usdRate"]
    co = t.get("cashOnly")
    plans = sorted(t.get("plans") or [], key=lambda x: x["down"])
    can = bool(plans) and not (co and a.get("r", 0) <= co["maxRooms"] and a["f"] <= co["maxFloor"])
    if not can:
        usd = t["cashUsd"]
        return round(area_h * usd * rate / 100), 0, True, round(area_h * usd / 100), t.get("handover", ""), 0, 0
    pl = dict(plans[0])
    pl["usd"] = (t.get("roomUsd") or {}).get(str(a.get("r")), pl["usd"])   # своя цена по числу комнат
    total = round(area_h * pl["usd"] * rate / 100)
    rest = max(total - pl["down"], 0)
    return total, rest // t["months"], False, round(area_h * pl["usd"] / 100), t.get("handover", ""), pl["down"], t["months"]


def fmt(n):
    return f"{n:,}".replace(",", " ")


SHARE_TMPL = """<!doctype html><html lang="ky"><head><meta charset="utf-8">
<title>{title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:type" content="website"><meta property="og:site_name" content="Osh City · Ажибек">
<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}">
<meta property="og:image" content="{img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="{url}"><meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url={target}"><script>location.replace({target_js});</script>
</head><body><a href="{target}">{title}</a></body></html>
"""
ROOMS_KG = {1: "1 бөлмөлүү", 2: "2 бөлмөлүү", 3: "3 бөлмөлүү", 4: "4 бөлмөлүү"}


def write_share_pages(free_rows, kv_dir=None):
    """site/kv/<id>.html — у каждой свободной квартиры своя ссылка с превью для WhatsApp/Telegram."""
    cfg = site_config()
    base = cfg["site"].rstrip("/") + "/"
    kv = kv_dir or os.path.join(SITE_DATA, "..", "kv")
    os.makedirs(kv, exist_ok=True)
    keep = set()
    for a in free_rows:
        fid = f'{a["b"].replace("/", "_")}-{a["p"]}-{a["f"]}-{a["n"]}'
        t = cfg["types"].get(a["b"], "k")
        key = f'{a["a"]:.2f}' if t == "k" else str(a["n"])
        lay = cfg["layouts"].get(t, {}).get(key) if t else None
        total, monthly, cash, total_usd, handover, down, months = quote(a, cfg)
        area = f'{a["a"]:.2f}'.rstrip("0").rstrip(".").replace(".", ",")
        hv = f" Тапшыруу: {handover}." if handover else ""
        if cash and not total:
            title = f'{ROOMS_KG.get(a["r"], "")} батир {area} м² · {a["f"]}-кабат'
            desc = f'Osh City, {a["b"]}-блок. Баасын жана шарттарын менеджерден тактаңыз.{hv} Менеджер Ажибек.'
        elif cash:
            title = f'{ROOMS_KG.get(a["r"], "")} батир {area} м² · {a["f"]}-кабат — {fmt(total)} сом'
            desc = f'Osh City, {a["b"]}-блок. Накталай төлөм: {fmt(total)} сом (${fmt(total_usd)}).{hv} Менеджер Ажибек.'
        else:
            title = f'{ROOMS_KG.get(a["r"], "")} батир {area} м² · {a["f"]}-кабат — {fmt(monthly)} сом/ай'
            desc = f'Osh City, {a["b"]}-блок. Бөлүп төлөө пайызсыз, {months} айга, баштапкы төлөм {fmt(down)} сомдон.{hv} Менеджер Ажибек.'
        img = base + f"img/og/{lay or 'main'}.jpg"
        target = base + f"#/kv/{fid}"
        html = SHARE_TMPL.format(title=title, desc=desc, img=img, url=base + f"kv/{fid}.html", target=target, target_js=json.dumps(target))
        fn = fid + ".html"; keep.add(fn)
        path = os.path.join(kv, fn)
        if not os.path.exists(path) or open(path, encoding="utf-8").read() != html:
            with open(path, "w", encoding="utf-8") as f:
                f.write(html)
    for fn in os.listdir(kv):          # проданные — убираем; 404.html отправит такую ссылку на сайт
        if fn.endswith(".html") and fn not in keep:
            os.remove(os.path.join(kv, fn))


def write_site_data(rows, updated, site_data=None):
    """Публичные файлы сайта: по одному файлу на блок, только свободные квартиры."""
    site_data = site_data or SITE_DATA
    blocks_dir = os.path.join(site_data, "blocks")
    os.makedirs(blocks_dir, exist_ok=True)
    by_block = {}
    for a in rows:
        if a["s"] == "free":
            by_block.setdefault(a["b"], []).append({k: a[k] for k in ("p", "f", "n", "a", "r", "new") if k in a})
    wanted = set()
    for b, items in by_block.items():
        fn = b.replace("/", "_") + ".json"
        wanted.add(fn)
        with open(os.path.join(blocks_dir, fn), "w", encoding="utf-8") as f:
            json.dump({"b": b, "apartments": items}, f, ensure_ascii=False, separators=(",", ":"))
    for fn in os.listdir(blocks_dir):                     # блоки, где всё продано
        if fn.endswith(".json") and fn not in wanted:
            os.remove(os.path.join(blocks_dir, fn))
    with open(os.path.join(site_data, "index.json"), "w", encoding="utf-8") as f:
        order = sorted(by_block, key=lambda b: (int(re.match(r"\d+", b).group()), b))
        json.dump({"updated": updated, "blocks": {b: len(by_block[b]) for b in order}},
                  f, ensure_ascii=False, separators=(",", ":"))
    kv_dir = os.path.normpath(os.path.join(site_data, "..", "kv"))
    write_share_pages([a for a in rows if a["s"] == "free"], kv_dir)


def _playwright():
    from playwright.sync_api import sync_playwright
    return sync_playwright()


def login():
    with _playwright() as p:
        ctx = p.chromium.launch_persistent_context(PROFILE, channel="chrome", headless=False, no_viewport=True)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(BASE + "/login")
        print("Войдите в базу в открывшемся окне (отметьте «Запомнить меня»), затем закройте окно Chrome.")
        try:
            page.wait_for_event("close", timeout=0)
        except Exception:
            pass
        ctx.close()


def ci_login(page):
    """Облачный вход: логин и пароль только из переменных окружения (секреты GitHub), никогда не из файлов."""
    email, password = os.environ.get("BASE_EMAIL", ""), os.environ.get("BASE_PASSWORD", "")
    if not email or not password:
        log("ОШИБКА: не заданы секреты BASE_EMAIL / BASE_PASSWORD в настройках репозитория.")
        return False
    page.goto(BASE + "/login", wait_until="networkidle", timeout=60000)
    page.fill('input[name="email"]', email)
    page.fill('input[name="password"]', password)
    box = page.locator('input[type="checkbox"]')
    if box.count():
        box.first.check()
    page.click('button[type="submit"]')
    try:
        page.wait_for_url(lambda u: "/login" not in u, timeout=45000)
    except Exception:
        log("ОШИБКА: база не приняла логин/пароль из секретов (или страница входа изменилась).")
        return False
    return True


def previous_rows():
    """Прошлый список: полный файл на этом компьютере, а в облаке — свободные квартиры из файлов сайта."""
    if os.path.exists(OUT):
        return json.load(open(OUT, encoding="utf-8")).get("apartments", [])
    rows = []
    for fn in glob.glob(os.path.join(SITE_DATA, "blocks", "*.json")):
        d = json.load(open(fn, encoding="utf-8"))
        rows += [dict(a, b=d["b"], s="free") for a in d.get("apartments", [])]
    return rows


def side_data_fresh(minutes=55):
    """При запуске таймером Бишкек и коммерцию обновляем раз в час, чтобы новые квартиры Оша находились быстрее."""
    if os.environ.get("AUTO") != "true":
        return False
    try:
        stamp = json.load(open(os.path.join(SITE_DATA, "commercial.json"), encoding="utf-8"))["updated"]
        t = datetime.datetime.strptime(stamp, "%Y-%m-%d %H:%M").replace(tzinfo=BISHKEK)
        return datetime.timedelta(0) <= now_local() - t < datetime.timedelta(minutes=minutes)
    except (OSError, ValueError, KeyError, TypeError):
        return False


def export_installments(ci=False):
    """Обновить Ош и Бишкек из базы. True — запись сделана (или список Оша сознательно оставлен)."""
    blocks = my_blocks()
    if ci and not (os.environ.get("BASE_EMAIL") and os.environ.get("BASE_PASSWORD")):
        log("ОШИБКА: не заданы секреты BASE_EMAIL / BASE_PASSWORD в настройках репозитория.")
        return False
    with _playwright() as p:
        if ci:
            browser = p.chromium.launch(headless=True, channel=os.environ.get("BROWSER_CHANNEL") or None)
            ctx = browser.new_context()
            page = ctx.new_page()
            if not ci_login(page):
                browser.close()
                return False
        else:
            ctx = p.chromium.launch_persistent_context(PROFILE, channel="chrome", headless=True)
            page = ctx.new_page()
        page.goto(OBJECT_PAGE, wait_until="domcontentloaded", timeout=60000)
        if "/login" in page.url:
            ctx.close()
            log("ОШИБКА: вход в базу истёк." + ("" if ci else " Запустите: python export/export.py --login"))
            return False
        payload = page.evaluate(SCRAPE_JS, blocks)
        from projects import export_projects, fetch_failed
        quick = side_data_fresh()
        try:
            if not quick:
                export_projects(page, ROOT, now_local().strftime("%Y-%m-%d %H:%M"))
        except Exception as exc:
            # Один сбой записи файла не должен отменять уже собранный список Оша.
            print(f"::warning::Bishkek export stopped: {type(exc).__name__}: {str(exc)[:1500]}", flush=True)
        try:
            if not quick:
                from commercial import export_commercial
                count = export_commercial(page, ROOT, now_local().strftime("%Y-%m-%d %H:%M"))
                log(f"Commercial rooms available: {count}")
        except Exception as exc:
            print(f"::warning::Commercial inventory retained: {type(exc).__name__}: {str(exc)[:500]}", flush=True)
        ctx.close()

    if fetch_failed(payload):
        why = "вход не выполнен" if isinstance(payload, dict) and payload.get("login") else "страница без карточек квартир или ошибка запроса"
        log(f"ПРЕДУПРЕЖДЕНИЕ: Ош сити не обновлён ({why}). Прежний список сохранён.")
        print(f"::warning::Osh City fetch failed; previous apartments kept", flush=True)
        return True
    rows = payload.get("rows") or []
    skipped = payload.get("skipped") or {}
    with open(os.path.join(ROOT, "export", "skipped.json"), "w", encoding="utf-8") as f:   # для notify.py, в git не попадает
        json.dump(skipped, f, ensure_ascii=False)
    if skipped:
        text = ", ".join(f"{b} ({n})" for b, n in sorted(skipped.items()))
        log(f"ПРЕДУПРЕЖДЕНИЕ: есть свободные квартиры в блоках, которых нет в config.js: {text}")
        print(f"::warning::Blocks missing from config.js with free flats: {text}", flush=True)

    rows.sort(key=lambda a: (int(re.match(r"\d+", a["b"]).group()), a["b"], a["p"], a["f"], a["n"]))
    free = sum(a["s"] == "free" for a in rows)

    prev = previous_rows()
    key = lambda a: (a["b"], a["p"], a["f"], a["n"])
    old_free = {key(a) for a in prev if a["s"] == "free"}
    if prev:
        for a in rows:
            if a["s"] == "free" and key(a) not in old_free:
                a["new"] = True
    sold = len(old_free - {key(a) for a in rows if a["s"] == "free"})
    data = {"updated": now_local().strftime("%Y-%m-%d %H:%M"), "apartments": rows}
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    try:                                       # раздел «Новые в продаже»; сбой не мешает обновлению
        import fresh
        fresh.write(ROOT, prev, rows, data["updated"])
    except Exception as exc:
        print(f"::warning::new.json not updated: {type(exc).__name__}: {str(exc)[:300]}", flush=True)
    write_site_data(rows, data["updated"])
    log(f"OK: свободных {free}, бронь {len(rows) - free}, ушло с продажи {sold}, новых {sum(1 for a in rows if a.get('new'))}")
    return True


def export(ci=False):
    """Кнопка обновляет только рассрочку из базы. Перепродажа не читается и не меняется."""
    try:
        saved = export_installments(ci)
    except Exception as exc:
        print(f"::warning::Installment export stopped: {type(exc).__name__}: {str(exc)[:1500]}", flush=True)
        saved = False
    return 0 if saved else 2


if __name__ == "__main__":
    if "--login" in sys.argv:
        login()
    else:
        sys.exit(export(ci="--ci" in sys.argv))
