"""Здоровье сайта и бота по данным репозитория (ничего не меняет): python -X utf8 tools/health.py
Для ежедневного агента. Каждая строка начинается с OK, СБОЙ или ВНИМАНИЕ; в конце — сводка за сутки."""
import datetime, glob, json, os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
sys.path.insert(0, os.path.join(ROOT, "export"))
import export as X, notify

now = X.now_local().replace(tzinfo=None)
load = lambda p: json.load(open(p, encoding="utf-8"))
say = lambda ok, text, bad="СБОЙ": print(("OK" if ok else bad) + ": " + text)

idx, new = load("site/data/index.json"), load("site/data/new.json")
blocks, day = idx["blocks"], now - datetime.timedelta(hours=24)
stamp = lambda s: datetime.datetime.strptime(s, "%Y-%m-%d %H:%M")

# 1. Таймер и база: данные сохраняются минимум раз в час, поэтому перерыв больше 100 минут — остановка
age = (now - stamp(idx["updated"])).total_seconds() / 60
say(age < 100, f"последнее сохранение квартир {idx['updated']} ({age:.0f} мин назад)")
out = subprocess.run(["git", "log", "--since=26 hours ago", "--format=%ct", "--", "site/data/index.json"], capture_output=True, text=True).stdout.split()
ts = sorted(datetime.datetime.fromtimestamp(int(t), X.BISHKEK).replace(tzinfo=None) for t in out)
gaps = [(a, b) for a, b in zip(ts, ts[1:]) if b >= day and (b - a).total_seconds() > 6000]
say(len(ts) > 1 and not gaps, "перерывы за сутки: " + ("; ".join(f"{a:%d.%m %H:%M}–{b:%d.%m %H:%M}" for a, b in gaps) or "нет"), "ВНИМАНИЕ")

# 2. Бот: всё найденное должно быть отмечено отправленным
sent = load("export/notified.json")["t"]
wait = [u["t"] for u in new["log"] if u["add"] and u["t"] > sent]
say(not wait, f"сообщения в Telegram отправлены по {sent}" + (f", ждут отправки: {wait}" if wait else ""))

# 3. Данные сайта сходятся между собой
flats = {}
for f in glob.glob("site/data/blocks/*.json"):
    d = load(f); flats[d["b"]] = d["apartments"]
total = sum(blocks.values())
say({b: len(a) for b, a in flats.items()} == blocks, f"квартиры по блокам сходятся: {total} свободных, {len(blocks)} блоков")
ids = {f'{b.replace("/", "_")}-{a["p"]}-{a["f"]}-{a["n"]}.html' for b, l in flats.items() for a in l}
kv = set(os.listdir("site/kv"))
say(ids == kv, f"страниц квартир {len(kv)}, не хватает {len(ids - kv)}, лишних {len(kv - ids)}")
odd = [f"{b}: {a}" for b, l in flats.items() for a in l if not (15 < a["a"] < 400 and 1 <= a["r"] <= 6)]
say(not odd, "странных площадей или комнат нет" if not odd else f"странные квартиры: {odd[:5]}", "ВНИМАНИЕ")

# 4. Сводка за сутки
adds = [(u["t"], a) for u in new["log"] if stamp(u["t"]) >= day for a in u["add"]]
gone = [(u["t"], a) for u in new["log"] if stamp(u["t"]) >= day for a in u["gone"]]
hot = notify.blocks_2030(open("site/js/config.js", encoding="utf-8").read())
name = lambda i: i.split("-")[0].replace("_", "/")
show = lambda i, area, r: "блок {}, {} этаж, №{}".format(name(i), *i.split("-")[2:4]) + f", {r}-комн., {area} м²"
print(f"СВОДКА за 24 часа: появилось {len(adds)}, ушло {len(gone)}, сейчас свободно {total}")
print("Появились в 2030 году:", "; ".join(f"{t} {show(*a[:3])}" for t, a in adds if name(a[0]) in hot) or "нет")
print("Сейчас свободны в 2030 году:", "; ".join(show(f'{b.replace("/", "_")}-{a["p"]}-{a["f"]}-{a["n"]}', a["a"], a["r"]) for b in sorted(hot) for a in flats.get(b, [])) or "нет")
