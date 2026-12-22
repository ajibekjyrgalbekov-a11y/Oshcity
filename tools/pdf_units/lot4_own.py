"""Чертежи лота 4 (блоки 18, 19, 20, 28, 29, 30, 31) из файла «Лот 4.pdf» — типовой этаж, по блоку и номеру квартиры.

Номера идут по часовой стрелке от лестницы; проверено по порядку площадей в базе (разница до 2 %).
Запуск: OSH_PDF="Лот 4.pdf" python3 lot4_own.py
"""
import json, os
import pymupdf
from PIL import Image, ImageDraw
from shapely.ops import unary_union
import seg, vec

# блок: {№ квартиры: (площадь в базе, комнат, номер выноски на листе)}
UNITS = {
    "18": {1: (80.71, 2, 27), 2: (86.71, 2, 28), 3: (82.10, 2, 26), 4: (79.96, 2, 24), 5: (41.92, 1, 25)},
    "31": {1: (41.92, 1, 1), 2: (79.96, 2, 0), 3: (82.10, 2, 2), 4: (86.71, 2, 4), 5: (80.71, 2, 3)},
    "19": {1: (105.72, 3, 41), 2: (67.24, 2, 40), 3: (73.94, 2, 35), 4: (75.06, 2, 36), 5: (68.47, 2, 37), 6: (67.81, 2, 38), 7: (46.94, 1, 39)},
    "30": {1: (46.94, 1, 15), 2: (67.81, 2, 14), 3: (68.47, 2, 13), 4: (75.06, 2, 12), 5: (73.94, 2, 11), 6: (67.24, 2, 16), 7: (105.72, 3, 17)},
    "29": {1: (49.66, 1, 10), 2: (108.69, 3, 5), 3: (78.34, 2, 9), 4: (76.30, 2, 7), 5: (110.49, 3, 8), 6: (50.32, 1, 6)},
    "28": {1: (49.66, 1, 23), 2: (108.69, 3, 18), 3: (78.34, 2, 22), 4: (76.30, 2, 20), 5: (110.49, 3, 21), 6: (50.32, 1, 19)},
    "20": {1: (49.66, 1, 30), 2: (108.69, 3, 32), 3: (78.34, 2, 31), 4: (76.30, 2, 33), 5: (110.49, 3, 29), 6: (50.32, 1, 34)},
}
OUT = os.path.join(vec.SITE_ROOT, "img", "plans", "new")


def mask_of(A, ui):
    U = A["units"][ui]["P"]
    others = unary_union([u["P"] for k, u in enumerate(A["units"]) if k != ui and u["P"].distance(U) < 30])
    M = U.buffer(8, join_style=2).buffer(-5, join_style=2)
    H = U.convex_hull.buffer(3, join_style=2) if len(getattr(U, "geoms", [U])) > 1 else M
    M = unary_union([M, H]).difference(others.buffer(0.6))
    return unary_union([g for g in getattr(M, "geoms", [M]) if g.intersects(U)])


def render(A, ui, pid):
    M = mask_of(A, ui)
    x0, y0, x1, y1 = M.bounds; x0 -= 6; y0 -= 6; x1 += 6; y1 += 6
    S = min(16, 1100 / max(x1 - x0, y1 - y0))
    pix = vec.doc()[0].get_pixmap(matrix=pymupdf.Matrix(S, S), clip=pymupdf.Rect(x0, y0, x1, y1))
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    m = Image.new("L", im.size, 0); dr = ImageDraw.Draw(m)
    for g in getattr(M, "geoms", [M]):
        dr.polygon([((x - x0) * S, (y - y0) * S) for x, y in g.exterior.coords], fill=255)
    im = Image.composite(im, Image.blend(im, Image.new("RGB", im.size, "white"), .9), m)
    im.save(f"{OUT}/{pid}.webp", quality=86, method=6)
    w, h = im.size
    im.thumbnail((640, 640), Image.Resampling.LANCZOS)
    im.save(f"{OUT}/thumb/{pid}.webp", quality=82, method=6)
    return w, h


def main():
    A = seg.analyze(1)
    path = os.path.join(vec.SITE_ROOT, "data", "plans.json")
    data = json.load(open(path, encoding="utf-8"))
    data["plans"] = [p for p in data["plans"] if not p["id"].startswith("l4own_")]
    for b, us in UNITS.items():
        for n, (area, rooms, i) in us.items():
            c = A["callouts"][i]
            assert c["rooms"] == rooms and abs(c["area"] - area) / area <= 0.021, (b, n, area, c["area"], c["rooms"])
            pid = f"l4own_{b}_{n}"
            w, h = render(A, c["unit"], pid)
            data["plans"].append(dict(id=pid, rooms=rooms, area=c["area"], img=f"img/plans/new/{pid}.webp", thumb=f"img/plans/new/thumb/{pid}.webp", w=w, h=h))
            data["byBlockUnit"].setdefault(b, {})[f"{n}/{area:.2f}/{rooms}"] = {"plan": pid, "typical": True, "maxFloor": 14, "src": "lot4"}
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
