"""Resale sheet: the № cell is kept as written, and a failed fetch does not touch the file."""
import importlib.util
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("resale_sheet", root / "export" / "resale_sheet.py")
sheet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sheet)

csv_text = """ЖК,№,Куратор,Блок,Подъезд,Этаж,Кв,Площадь,Комнат,Цена $,Сектор,Состояние
Алтай,007,Айгуль,82,,2,5,"51,41",2,44950,1,ПСО
,12,Бакыт,43,1,5,3,28.66,1,27200,2,ПСО
Алтай Голд,3,Чынара,1,1,8,4,57.04,1,50000,,
"""
rows, error = sheet.parse_table(csv_text)
assert error is None, error
by_no = {a["listNo"]: a for a in rows}
assert by_no["007"]["listNo"] == "007"
assert by_no["007"]["curator"] == "Айгуль"
assert by_no["007"]["project"] == "Алтай"
assert by_no["007"]["a"] == 51.41
assert by_no["12"]["project"] == "Алтай"
assert by_no["3"]["project"] == "Алтай Голд"
assert "41" not in {a["project"] for a in rows}

kept = "\n".join(line for line in csv_text.splitlines() if not line.startswith("Алтай,007,"))
kept = kept.replace(",12,Бакыт", "Алтай,12,Бакыт", 1)
again, error = sheet.parse_table(kept + "\nАлтай,15,Нурлан,10,1,3,2,40.5,2,30000,1,ПСО\n")
assert error is None
numbers = {a["listNo"] for a in again}
assert "007" not in numbers and "15" in numbers and "12" in numbers

bad, error = sheet.parse_table("ЖК,Блок,Цена\nАлтай,1,100")
assert bad is None and error.startswith("unrecognized columns:")
assert "ЖК" in error and "Блок" in error

empty, error = sheet.parse_table("")
assert empty is None and error == "empty response"
login, error = sheet.parse_table("<!doctype html><html>accounts.google.com")
assert login is None

import tempfile
with tempfile.TemporaryDirectory() as tmp:
    data = Path(tmp) / "site" / "data"
    data.mkdir(parents=True)
    original = {"checked": "2026-11-25", "usdRate": 88, "apartments": [{"id": "ki-3", "listNo": "3", "project": "Алтай", "usd": 1}]}
    target = data / "resale.json"
    target.write_text(json.dumps(original), encoding="utf-8")
    def denied():
        raise RuntimeError("sheet requires Google login")
    assert sheet.update_resale(tmp, fetch_text=denied) is False
    assert json.loads(target.read_text())["apartments"][0]["id"] == "ki-3"
    assert sheet.update_resale(tmp, fetch_text=lambda: csv_text) is True
    saved = json.loads(target.read_text())
    assert saved["usdRate"] == 88
    assert {a["listNo"] for a in saved["apartments"]} == {"007", "12", "3"}
    assert any(a["project"] == "Алтай" and a["curator"] == "Айгуль" for a in saved["apartments"])
assert "1-9CoZC4Nk3Msxyr0uBQDEXCWI8XxHGp_h2n_9R9WjPs" in sheet.sheet_url()
assert "1B8ToCHkLitTFpdmGH0Pl67EL7oxfZg7rnG9RLb6j1HI" not in sheet.sheet_url()
print("Resale sheet import keeps the written № and leaves the file alone when the sheet cannot be read")
