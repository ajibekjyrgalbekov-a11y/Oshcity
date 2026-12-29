"""Сообщение в Telegram, когда в базе появились новые квартиры ЖК «Ош сити». Запускается после export.py.

Секреты GitHub: TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID. Нет токена — тихо выходим.
Нет chat id — бот отвечает номером чата тем, кто ему написал (номер потом вносят в секреты).
export/notified.json помнит, что уже отправлено: если Telegram не ответил, отправим при следующей проверке.
"""
import datetime, json, os, re, sys, time, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIMIT = 3500                     # у Telegram предел 4096 знаков в сообщении


def load(root, path, default):
    try:
        with open(os.path.join(root, path), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def flat_line(item, site):
    i, area, rooms, again = item
    b, p, f, n = i.split("-", 3)
    size = f"{area:g}".replace(".", ",")
    return (f'• Блок {b.replace("_", "/")}, {f} этаж, №{n}: {rooms}-комн., {size} м²' + (" (вернулась в продажу)" if again else "")
            + f"\n{site}/#/kv/{i}")


def blocks_2030(cfg):
    """Блоки со сдачей в 2030 году: у них в config.js нет своих условий (terms), действует baseHandover."""
    if "2030" not in (re.search(r'baseHandover:\s*"([^"]*)"', cfg) or [0, ""])[1]:
        return set()
    part = cfg.split("blocks:", 1)[1].split("layouts:", 1)[0]
    return {b for b, body in re.findall(r'"([\d/]+)"\s*:\s*\{([^}]*)', part) if "terms:" not in body}


def build(root, state, now):
    """→ (список сообщений, новое состояние)"""
    new = load(root, "site/data/new.json", {})
    blocks = load(root, "site/data/index.json", {}).get("blocks", {})
    skipped = load(root, "export/skipped.json", {})
    cfg = open(os.path.join(root, "site", "js", "config.js"), encoding="utf-8").read()
    site = re.search(r'siteUrl:\s*"([^"]*)"', cfg).group(1).rstrip("/")
    day = (now - datetime.timedelta(hours=24)).strftime("%Y-%m-%d %H:%M")
    since = max(state.get("t", now.strftime("%Y-%m-%d 00:00")), day)
    entries = [u for u in new.get("log", []) if u["t"] > since]
    free = new.get("flats", {})
    items, had = [], set()
    for u in entries:                                    # самые свежие сверху; уже ушедшие не шлём
        for a in u["add"]:
            if a[0] in free and a[0] not in had:
                had.add(a[0]); items.append(a)
    first = blocks_2030(cfg)                             # эти квартиры ждут клиенты: отдельным сообщением и первыми
    name = lambda a: a[0].split("-")[0].replace("_", "/")
    if state:                                            # в блоке 2030 года не было свободных, и вышло сразу много
        for b in blocks:
            if b in first and b not in state.get("blocks", []):
                for x in load(root, f'site/data/blocks/{b.replace("/", "_")}.json', {}).get("apartments", []):
                    i = f'{b.replace("/", "_")}-{x["p"]}-{x["f"]}-{x["n"]}'
                    if i not in had:
                        had.add(i); items.append([i, x["a"], x["r"], 0])
    hot = [flat_line(a, site) for a in items if name(a) in first]
    lines = [flat_line(a, site) for a in items if name(a) not in first]
    rest = len(lines)
    if state:                                            # целый блок вышел в продажу
        named = {a[0].split("-")[0].replace("_", "/") for a in items}
        extra = [f"• Блок {b}: {n} кв. вышел в продажу целиком" for b, n in blocks.items()
                 if b not in state.get("blocks", []) and b not in named]
        extra += [f"• Блок {b}: {n} кв., этого блока ещё нет на сайте" for b, n in skipped.items()
                  if b not in state.get("skipped", [])]
        lines = extra + lines
    msgs = []
    if not state:
        msgs.append("✅ Уведомления о новых квартирах включены." + ("" if lines or hot else " Новых квартир пока нет."))
    for mark, title, part in (("🔥", f"СДАЧА 2030 ГОД: {len(hot)} кв.", hot),
                              ("🆕", "Новое в продаже, Ош Сити" + (f": {rest} кв." if rest else ""), lines)):
        if not part:
            continue
        cur = f"{mark} {title}"
        for l in part:
            if len(cur) + len(l) > LIMIT:
                msgs.append(cur); cur = f"{mark} Продолжение"
            cur += "\n\n" + l
        msgs.append(cur)
    t = max([since] + [u["t"] for u in entries])
    return msgs, {"t": t, "blocks": sorted(blocks), "skipped": sorted(skipped)}


def api(token, method, **data):
    """Вызов Telegram; в журнал (он открытый) ни токен, ни номер чата не попадают."""
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{method}", json.dumps(data).encode(),
                                 {"Content-Type": "application/json"})
    why = ""
    for i in range(4):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)["result"]
        except urllib.error.HTTPError as e:
            why = f"HTTP {e.code}"
            if e.code in (400, 401, 403, 404):
                break
        except Exception as e:
            why = type(e).__name__
        time.sleep(3 * (i + 1))
    raise RuntimeError(why)


def find_token(text):
    """Токен из секрета, даже если вместе с ним вставили пробелы, перенос строки или всё сообщение BotFather."""
    m = re.search(r"\d{6,}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])", text) or re.search(r"\d{6,}:[A-Za-z0-9_-]{35}", re.sub(r"\s+", "", text))
    return m.group() if m else ""


def stale(updated, now):
    """Пора ли предупредить: база не читается 2 часа. Одно сообщение на 120-й минуте и одно утром в 10:00."""
    age = (now.replace(tzinfo=None) - datetime.datetime.strptime(updated, "%Y-%m-%d %H:%M")).total_seconds() / 60
    return age >= 120 and (age < 130 and now.hour >= 10 or now.hour == 10 and now.minute < 10)


def main():
    token, chat = (os.environ.get(k, "").strip() for k in ("TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"))
    if not token:
        print("Telegram ещё не подключён"); return
    token = find_token(token)
    if not token:
        print("::warning::Telegram: в секрете TELEGRAM_BOT_TOKEN нет токена вида 123456:ABC..."); return
    try:
        if not chat:
            ids = {u["message"]["chat"]["id"] for u in api(token, "getUpdates")
                   if u.get("message", {}).get("chat", {}).get("type") == "private"}
            for c in ids:
                api(token, "sendMessage", chat_id=c, text=f"Номер вашего чата: {c}\nВнесите его на GitHub в секрет TELEGRAM_CHAT_ID.")
            print("Нет TELEGRAM_CHAT_ID; номер чата отправлен" if ids else "Нет TELEGRAM_CHAT_ID; напишите боту /start"); return
        now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=6)))
        updated = load(ROOT, "site/data/index.json", {}).get("updated", "")
        if updated and stale(updated, now):
            api(token, "sendMessage", chat_id=chat, text=f"⚠️ Не получается проверить базу, последняя удачная проверка: {updated}. "
                "Новые квартиры пока смотрите в базе сами.")
        msgs, state = build(ROOT, load(ROOT, "export/notified.json", {}), now)
        for m in msgs:
            api(token, "sendMessage", chat_id=chat, text=m, disable_web_page_preview=True)
        with open(os.path.join(ROOT, "export", "notified.json"), "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False)
        print(f"Отправлено сообщений: {len(msgs)}")
    except Exception as e:                               # сбой Telegram не мешает обновлению сайта
        print(f"::warning::Telegram: не отправлено ({type(e).__name__}: {e if isinstance(e, RuntimeError) else ''})")


if __name__ == "__main__":
    main()
