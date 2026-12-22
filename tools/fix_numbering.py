"""Нумерация квартир на этаже: №1 — слева от лестницы (если выйти из неё), дальше по часовой стрелке.
Правило подтвердил менеджер 22.12.2026; угловые блоки и лот 4 совпадают с ним и по площадям.
Скрипт ставит чертежи правильной стороны там, где площади у пары квартир одинаковые и раньше сторона была выбрана наугад.
"""
import json, os
PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data", "plans.json")
data = json.load(open(PATH, encoding="utf-8"))
plans = {p["id"]: p for p in data["plans"]}
U = data["byBlockUnit"]
changed = []


def put(b, key, pid):
    n, a, r = key.split("/")
    p = plans[pid]
    assert p["rooms"] == int(r) and abs(p["area"] - float(a)) / float(a) <= 0.03, (b, key, pid)
    e = U[b][key]
    if e["plan"] != pid:
        changed.append((b, key, e["plan"], pid))
        e.update(plan=pid, typical=True, src="numbering")
        d = abs(p["area"] - float(a))
        e.pop("tol", None)
        if d > 2: e["tol"] = round(d + 0.01, 2)


# прямые шестиквартирные секции: чертёж такой же секции из лота 4
for b in "44 46 49 51 54 56 59 61 82 83 102 114 115 128 129 133".split():
    for key in U.get(b, {}):
        put(b, key, f"l4own_28_{key.split('/')[0]}")
# секции на 9 квартир: блоки 6, 14, 15. У №5 своя планировка, чертежа пока нет
SIDE = {1: "5081m", 2: "5417m", 3: "5329m", 4: "5080m", 6: "5080", 7: "5329", 8: "5417", 9: "5081"}
for b in ("6", "14", "15"):
    if U[b].pop("5/50.80/1", None): changed.append((b, "5/50.80/1", "-", "убран"))
    for key in U[b]:
        put(b, key, "pdf02_b14_" + SIDE[int(key.split("/")[0])])
for b, key, pid in [
    ("70", "6/51.17/1", "verified22_64_5117"), ("71", "6/51.06/1", "verified22_64_5117"), ("136", "6/51.17/1", "verified22_64_5117"),
    ("94", "4/77.75/2", "verified22_67_7775"), ("112", "4/77.75/2", "verified22_67_7775"),
    ("84", "1/105.72/3", "pdf08_b52_10587"), ("84", "1/105.87/3", "pdf08_b52_10587"),
    ("62", "1/105.87/3", "l4own_19_1"), ("62", "4/73.59/2", "l4own_19_4"), ("62", "5/67.30/2", "l4own_19_5"),
    ("58", "4/73.59/2", "l4own_30_4"), ("58", "5/72.77/2", "l4own_30_5"),
    ("57", "6/67.81/2", "pdf08_b52_6838"), ("87", "2/106.05/3", "pdf16_b103_10838"),
]:
    put(b, key, pid)
with open(PATH, "w", encoding="utf-8") as f:
    f.write(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
print("изменено записей:", len(changed))
json.dump(changed, open("/tmp/changed.json", "w"))
