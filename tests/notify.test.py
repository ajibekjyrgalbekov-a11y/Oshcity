import datetime, json, os, shutil, sys, tempfile
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(R, "export"))
import notify
t = tempfile.mkdtemp(); os.makedirs(t + "/site/data"); os.makedirs(t + "/site/js"); os.makedirs(t + "/export")
shutil.copy(R + "/site/js/config.js", t + "/site/js")
now = datetime.datetime(2026, 12, 29, 16, 0)
def put(p, d): json.dump(d, open(t + "/" + p, "w"))
put("site/data/index.json", {"blocks": {"45": 3, "152": 9}})
put("site/data/new.json", {"flats": {"45-1-14-7": ["2026-12-29 15:49", 0]}, "log": [
    {"t": "2026-12-29 15:49", "add": [["45-1-14-7", 45.32, 1, 0]], "gone": [["56-1-3-2", 108.69, 3, 0]]},
    {"t": "2026-12-29 13:46", "add": [["56-1-3-2", 108.69, 3, 1]], "gone": []}]})
m, s = notify.build(t, {}, now)
assert len(m) == 2 and "45,32" in m[1] and "Блок 56" not in m[1], m        # ушедшая не отправляется
assert notify.build(t, s, now)[0] == []                                       # повтора нет
m, _ = notify.build(t, {"t": "2026-12-29 13:46", "blocks": ["45"], "skipped": []}, now)
assert len(m) == 1 and "Блок 45" in m[0], m
os.makedirs(t + "/site/data/blocks"); put("site/data/blocks/152.json", {"b": "152", "apartments": [{"p": 1, "f": 5, "n": 3, "a": 57.31, "r": 2}]})
m, _ = notify.build(t, {"t": "2026-12-29 13:46", "blocks": ["45"], "skipped": []}, now)
assert len(m) == 2 and m[0].startswith("🔥 СДАЧА 2030") and "Блок 152, 5 этаж" in m[0] and "152" not in m[1], m   # 2030 — первым и отдельно
put("site/data/index.json", {"blocks": {"45": 3, "152": 9, "60": 7}})
m, _ = notify.build(t, s, now)
assert m == ["🆕 Новое в продаже, Ош Сити\n\n• Блок 60: 7 кв. вышел в продажу целиком"], m
put("site/data/index.json", {"blocks": {"45": 3, "152": 9}})
put("export/skipped.json", {"200": 40})
assert "Блок 200" in notify.build(t, s, now)[0][0]
k = "1234567890:" + "Ab_-9" * 7                                               # выдуманный токен
for x in (k, k[:30] + "\n" + k[30:], "API:\n" + k + "\nKeep your token", "HTTP API: " + k): assert notify.find_token(x) == k, x
assert notify.find_token("Baaase_bot") == ""
d = lambda h, m: datetime.datetime(2026, 12, 29, h, m)
assert notify.stale("2026-12-29 13:00", d(15, 4)) and not notify.stale("2026-12-29 13:00", d(15, 14)) and not notify.stale("2026-12-29 14:00", d(15, 4))
assert not notify.stale("2026-12-28 20:58", d(8, 5)) and notify.stale("2026-12-29 01:00", d(3, 4)) and notify.stale("2026-12-28 20:58", d(10, 5))
print("OK"); print(m[-1])
