"""Новые квартиры в продаже: site/data/new.json — {id: [когда появилась, 1 если раньше уже продавалась]} за 30 дней.
Блок, который впервые попал на сайт целиком, новыми квартирами не считается (это расширение списка, а не новинки)."""
import json, os
from datetime import datetime, timedelta

DAYS = 30
fid = lambda a: f'{a["b"].replace("/", "_")}-{a["p"]}-{a["f"]}-{a["n"]}'


def update(old_ids, rows, updated, state, seen):
    """old_ids — что продавалось до обновления; state — прежний new.json; seen — все id, что когда-либо были. → (новый state, новый seen)"""
    cur = {fid(a) for a in rows if a["s"] == "free"}
    blk = lambda i: i.split("-")[0]
    size = {}
    for i in cur:
        size[blk(i)] = size.get(blk(i), 0) + 1
    old_blocks, seen_blocks = {blk(i) for i in old_ids}, {blk(i) for i in seen}
    out = {i: v for i, v in state.items() if i in cur}
    if old_ids:                                   # первый запуск — сравнивать не с чем
        for i in cur - set(old_ids):
            out.pop(i, None)
            if blk(i) in old_blocks or (blk(i) in seen_blocks and size[blk(i)] <= 3):
                out[i] = [updated, 1 if i in seen else 0]
    edge = (datetime.strptime(updated, "%Y-%m-%d %H:%M") - timedelta(days=DAYS)).strftime("%Y-%m-%d %H:%M")
    return {i: v for i, v in sorted(out.items(), key=lambda x: (x[1][0], x[0]), reverse=True) if v[0] >= edge}, sorted(set(seen) | set(old_ids) | cur)


def _load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write(root, old_ids, rows, updated):
    new_path, seen_path = os.path.join(root, "site", "data", "new.json"), os.path.join(root, "export", "seen.json")
    state, seen = update(old_ids, rows, updated, _load(new_path, {}).get("flats", {}), _load(seen_path, []))
    for path, data in ((new_path, {"updated": updated, "flats": state}), (seen_path, seen)):
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(path + ".tmp", path)
    return state
