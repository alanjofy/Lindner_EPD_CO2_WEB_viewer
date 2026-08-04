"""
Gewicht-Spalte (clean-room/products.csv): "34.69 (1000x500)" <-> die
zerlegten Felder in product_types (weight_value, weight_display,
weight_unit, dimension_note). Eine gemeinsame Stelle fuer parse/format,
genutzt von migrate_clean_room.py, publish.py und der Product-Types-CRUD-
Route in server.py - vorher parse_gewicht() in migrate_clean_room.py und
das Gegenstueck in publish.py dupliziert.
"""
import re


def parse(value: str) -> tuple[float | None, str | None, str | None, str | None]:
    """"34.69 (1000x500)" -> (34.69, "34.69", "kg", "1000x500")
        "45.8 (kg/m2)"    -> (45.8, "45.8", "kg/m2", None)
        "5.07 (584x584)"  -> (5.07, "5.07", "kg", "584x584")

    weight_display ist die rohe Ziffernfolge aus dem Text: float("35.70")
    == 35.7 verliert die nachgestellte Null, die publish.py brauchen
    wuerde, um den Original-CSV-Text wiederherzustellen.
    """
    m = re.match(r"^([\d.]+)\s*(?:\(([^)]*)\))?", value or "")
    if not m:
        return None, None, None, None
    raw = m.group(1)
    num = float(raw)
    paren = (m.group(2) or "").strip()
    if not paren:
        return num, raw, "kg", None
    if re.search(r"[x×]", paren, re.IGNORECASE) and not re.search(r"kg|m2|m²", paren, re.IGNORECASE):
        return num, raw, "kg", paren  # Abmessungen, z.B. "1000x500"
    return num, raw, paren, None  # eine echte Einheit, z.B. "kg/m2"


def _fmt_number(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def format(weight_value, weight_display, weight_unit, dimension_note) -> str:
    """Kehrt parse() um. weight_display hat Vorrang (siehe oben); ohne ihn
    (z.B. Zeilen, die direkt ueber CRUD statt Migration entstanden sind)
    wird weight_value formatiert."""
    if weight_value is None:
        return ""
    num = weight_display if weight_display else _fmt_number(weight_value)
    if dimension_note:
        return f"{num} ({dimension_note})"
    if weight_unit and weight_unit != "kg":
        return f"{num} ({weight_unit})"
    return num
