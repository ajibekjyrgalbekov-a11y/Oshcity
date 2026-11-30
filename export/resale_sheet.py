"""Перепродажа из листа «Кут Инвест» той же Google-таблицы, что кабинет администратора.

Список на сайте заменяется тем, что в листе: строка есть — квартира на сайте,
строки нет — квартиры нет, строка вернулась — квартира возвращается.
Номер берётся из колонки № как написан в ячейке, без перенумерации.
Если таблица не открылась или ответ пустой, прежний site/data/resale.json не трогаем.
"""
import csv, io, json, os, re, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Та же книга, что google/admin/Admin.gs (кабинет читает её по этому id).
DEFAULT_SHEET_ID = "1B8ToCHkLitTFpdmGH0Pl67EL7oxfZg7rnG9RLb6j1HI"
DEFAULT_TAB = "Кут Инвест"
BISHKEK = timezone(timedelta(hours=6))

# Точное имя колонки после нормализации. «Номер квартиры» сюда не входит.
ALIASES = {
    "listNo": {"№", "№ п/п", "№ п п", "номер в списке", "номер списка", "№ в списке", "№ списка"},
    "curator": {"куратор", "фио куратора", "куратор фио"},
    "project": {"жк", "комплекс", "объект", "проект", "жилой комплекс", "название жк"},
    "block": {"блок"},
    "entrance": {"подъезд"},
    "floor": {"этаж"},
    "unit": {"кв", "квартира", "номер квартиры", "№ кв", "№ квартиры"},
    "area": {"площадь", "м2", "м²", "площадь м2", "площадь, м2", "площадь м²"},
    "rooms": {"комнат", "комнаты", "кол-во комнат", "количество комнат"},
    "usd": {"цена $", "цена,$", "usd", "цена usd", "стоимость $", "цена в $", "цена ($)", "цена долл"},
    "sector": {"сектор"},
    "finish": {"состояние", "ремонт", "отделка", "состояние квартиры"},
}
REQUIRED = ("listNo", "curator", "project", "area", "rooms", "usd")


def _norm(value):
    text = str(value or "").replace("\ufeff", "").replace("ё", "е").replace("Ё", "Е")
    text = text.replace(".", " ").replace(":", " ").replace(",", " ")
    return re.sub(r"\s+", " ", text).strip().lower()


def column_map(headers):
    """Индексы колонок или список недостающих обязательных полей и сами заголовки."""
    found = {}
    for index, header in enumerate(headers):
        name = _norm(header)
        if not name:
            continue
        for field, names in ALIASES.items():
            if field not in found and name in names:
                found[field] = index
    missing = [field for field in REQUIRED if field not in found]
    return found, missing


def _cell(row, index):
    if index is None or index >= len(row):
        return ""
    return str(row[index]).strip()


def _number(text):
    raw = str(text or "").replace("\u00a0", "").replace(" ", "").replace("$", "")
    if not raw:
        return None
    if re.fullmatch(r"\d{1,3}(,\d{3})+", raw):
        raw = raw.replace(",", "")
    elif "," in raw and "." not in raw:
        raw = raw.replace(",", ".")
    raw = raw.replace(",", "")
    try:
        return float(raw)
    except ValueError:
        return None


def _int_cell(text):
    value = _number(text)
    if value is None:
        return None
    return int(value)


def parse_table(text):
    """Вернуть (квартиры, ошибка). Ошибка None — список можно публиковать, даже пустой."""
    if text is None or not str(text).strip():
        return None, "empty response"
    sample = str(text).lstrip()[:400].lower()
    if sample.startswith("<!doctype") or sample.startswith("<html") or "accounts.google.com" in sample:
        return None, "sheet is not a table"
    rows = list(csv.reader(io.StringIO(str(text))))
    header_at = None
    found = {}
    for index, row in enumerate(rows[:15]):
        mapping, missing = column_map(row)
        if not missing:
            header_at, found = index, mapping
            break
    if header_at is None:
        headers = next((row for row in rows if any(str(c).strip() for c in row)), [])
        return None, "unrecognized columns: " + " | ".join(str(c).strip() for c in headers if str(c).strip())
    apartments = []
    used = set()
    project = ""
    skipped = 0
    for offset, row in enumerate(rows[header_at + 1:], start=header_at + 2):
        if not any(str(c).strip() for c in row):
            continue
        name = _cell(row, found["project"])
        if name:
            project = name
        list_no = _cell(row, found["listNo"])
        area = _number(_cell(row, found["area"]))
        rooms = _int_cell(_cell(row, found["rooms"]))
        usd = _number(_cell(row, found["usd"]))
        if not list_no and area is None and usd is None:
            continue
        if not (list_no and project and area and area > 0 and rooms in (1, 2, 3) and usd and usd > 0):
            skipped += 1
            continue
        base = "ki-" + re.sub(r"[^\w\-]+", "-", list_no, flags=re.UNICODE).strip("-")
        offer_id = base
        n = 2
        while offer_id in used:
            offer_id = f"{base}-{n}"
            n += 1
        used.add(offer_id)
        block = _int_cell(_cell(row, found.get("block")))
        entrance = _int_cell(_cell(row, found.get("entrance")))
        floor = _int_cell(_cell(row, found.get("floor")))
        unit = _int_cell(_cell(row, found.get("unit")))
        sector = _int_cell(_cell(row, found.get("sector")))
        finish = _cell(row, found.get("finish")) or None
        apartments.append({
            "id": offer_id,
            "sourceRow": offset,
            "listNo": list_no,
            "curator": _cell(row, found["curator"]),
            "project": project,
            "b": block,
            "p": entrance,
            "f": floor,
            "n": unit,
            "a": area,
            "r": rooms,
            "usd": int(usd) if usd == int(usd) else usd,
            "sector": sector,
            "finish": finish,
        })
    if not apartments and skipped:
        return None, f"no complete rows ({skipped} skipped)"
    return apartments, None


def sheet_url():
    explicit = os.environ.get("KUT_SHEET_URL", "").strip()
    if explicit:
        return explicit
    sheet_id = os.environ.get("KUT_SHEET_ID", "").strip() or DEFAULT_SHEET_ID
    tab = os.environ.get("KUT_SHEET_TAB", "").strip() or DEFAULT_TAB
    return f"https://docs.google.com/spreadsheets/d/{sheet_id}/gviz/tq?tqx=out:csv&sheet={urllib.request.quote(tab)}"


def fetch_sheet(url=None):
    target = url or sheet_url()
    request = urllib.request.Request(target, headers={"User-Agent": "OshCityUpdater/1.0"})
    with urllib.request.urlopen(request, timeout=45) as response:
        final = response.geturl()
        body = response.read()
    if "accounts.google.com" in final:
        raise RuntimeError("sheet requires Google login")
    text = body.decode("utf-8-sig", errors="replace")
    if not text.strip():
        raise RuntimeError("empty response")
    return text


def update_resale(root, fetch_text=None):
    """Записать site/data/resale.json. False — прежний файл оставлен, исключение не бросаем."""
    root = Path(root)
    path = root / "site" / "data" / "resale.json"
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    try:
        text = fetch_text() if fetch_text else fetch_sheet()
        apartments, error = parse_table(text)
        if error:
            print(f"::warning::Resale list kept: {error}", flush=True)
            return False
    except Exception as exc:
        print(f"::warning::Resale list kept: {type(exc).__name__}: {exc}", flush=True)
        return False
    checked = datetime.now(BISHKEK).strftime("%Y-%m-%d")
    payload = {
        "checked": checked,
        "usdRate": previous.get("usdRate", 88),
        "apartments": apartments,
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"::notice::Resale offers from Кут Инвест: {len(apartments)}", flush=True)
    return True
