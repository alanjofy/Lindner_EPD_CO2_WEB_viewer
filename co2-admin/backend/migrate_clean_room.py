#!/usr/bin/env python3
"""
Einmalige Migration: clean-room/*.csv -> admin.db. Nur Python-
Standardbibliothek. Portiert das reale Spalten-/Lookup-Verhalten von
clean-room/script.js (field()/canonicalHeader()) statt es neu zu erfinden -
csv.DictReader uebernimmt das robuste Zeilen-/Quote-Parsing (bereits diese
Sitzung gegen dieselben Dateien verifiziert), canonical() bildet exakt
script.js's canonicalHeader() nach: lowercase, jeglicher Whitespace entfernt.

Aufruf (aus co2-admin/):   python -m backend.migrate_clean_room
Idempotent: verweigert den Lauf, wenn bereits Clean-Room-Families existieren
(kein stilles Doppel-Import), matching migrate_data.py's Vorsicht in
Service Hub.
"""
import csv
import hashlib
import re
import sys
from pathlib import Path

from . import db

ROOT = Path(__file__).parent.parent.parent  # repo root
CLEAN_ROOM = ROOT / "clean-room"

MODULE_ID = "clean-room"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]

# scenario-2 (position 2) Spalten-Suffixe, identisch zu clean-room/script.js's
# getScenarioModuleValue(): A1-A3/A4/A5/C1 nutzen ".1", C2/C3/C4/D nutzen "/1".
SCENARIO2_SUFFIX = {
    "A1-A3": ".1", "A4": ".1", "A5": ".1", "C1": ".1",
    "C2": "/1", "C3": "/1", "C4": "/1", "D": "/1",
}


def canonical(header: str) -> str:
    """Identisch zu script.js's canonicalHeader(): lowercase, aller Whitespace entfernt."""
    return re.sub(r"\s+", "", header.strip().lower())


def read_csv_by_canonical(path: Path) -> list[dict]:
    """Liest eine CSV und liefert Zeilen als dict, Keys = canonical(header).
    Leere Zeilen (alle Zellen leer) werden uebersprungen, wie parseCsv()
    es in script.js auch tut."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        rows = list(reader)
    if not rows:
        return []
    headers = [canonical(h) for h in rows[0]]
    out = []
    for row in rows[1:]:
        if not any(cell.strip() for cell in row):
            continue
        record = {}
        for i, h in enumerate(headers):
            record[h] = row[i].strip() if i < len(row) else ""
        out.append(record)
    return out


def parse_gewicht(value: str) -> tuple[float | None, str | None, str | None, str | None]:
    """"34.69 (1000x500)" -> (34.69, "34.69", "kg", "1000x500")
        "45.8 (kg/m2)"    -> (45.8, "45.8", "kg/m2", None)
        "5.07 (584x584)"  -> (5.07, "5.07", "kg", "584x584")

    Returns the raw numeric substring (weight_display) alongside the parsed
    float (weight_value): float("35.70") == 35.7 loses the trailing zero,
    which publish.py needs verbatim to reproduce the original CSV text.
    """
    m = re.match(r"^([\d.]+)\s*(?:\(([^)]*)\))?", value)
    if not m:
        return None, None, None, None
    raw = m.group(1)
    num = float(raw)
    paren = (m.group(2) or "").strip()
    if not paren:
        return num, raw, "kg", None
    if re.search(r"[x×]", paren, re.IGNORECASE) and not re.search(r"kg|m2|m²", paren, re.IGNORECASE):
        return num, raw, "kg", paren  # dimensions, e.g. "1000x500"
    return num, raw, paren, None  # a real unit, e.g. "kg/m2"


def to_number(value: str) -> float | None:
    value = (value or "").strip()
    if not value:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def register_media(conn, kind: str, filename: str, module_id: str = MODULE_ID) -> int | None:
    """Registriert eine bereits vorhandene Datei unter clean-room/ als
    media_assets-Zeile, statt sie zu kopieren - Migration verweist auf die
    reale, bereits live Datei, verschiebt nichts.

    Nimmt die Connection des Aufrufers entgegen statt eine eigene zu oeffnen -
    eine zweite Connection waehrend migrate()'s offener Transaktion fuehrt zu
    'database is locked' (SQLite: ein Schreiber gleichzeitig)."""
    path = CLEAN_ROOM / filename if kind != "epd-pdf" else CLEAN_ROOM / "lca-specific" / filename
    if not path.exists():
        print(f"  WARNUNG: Datei fehlt, ueberspringe Registrierung: {path}")
        return None
    checksum = hashlib.sha256(path.read_bytes()).hexdigest()
    cur = conn.execute(
        """INSERT INTO media_assets (filename, checksum, mime_type, kind, module_id, storage_path, uploaded_by, uploaded_at)
           VALUES (?, ?, ?, ?, ?, ?, 'migration', ?)""",
        (filename, checksum, "application/pdf" if kind == "epd-pdf" else "image/png",
         kind, module_id, str(path), db._now_iso()),
    )
    return cur.lastrowid


def migrate():
    conn = db.get_connection()
    existing = conn.execute(
        "SELECT COUNT(*) FROM product_families WHERE module_id = ?", (MODULE_ID,)
    ).fetchone()[0]
    conn.close()
    if existing:
        raise SystemExit(
            f"Migration abgebrochen: {existing} Clean-Room-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    products = read_csv_by_canonical(CLEAN_ROOM / "products.csv")
    filenames = read_csv_by_canonical(CLEAN_ROOM / "filename.csv")
    scenario_info = read_csv_by_canonical(CLEAN_ROOM / "scenario_info.csv")
    module_info = read_csv_by_canonical(CLEAN_ROOM / "module_info.csv")

    conn = db.get_connection()
    stats = {"families": 0, "types": 0, "scenarios": 0, "impacts": 0, "epds": 0, "images": 0, "descriptions": 0}
    family_ids: dict[str, int] = {}

    try:
        for row in products:
            family_slug = row["produktfamilie"]
            type_slug = row["produkttyp"]

            if family_slug not in family_ids:
                cur = conn.execute(
                    """INSERT INTO product_families (module_id, slug, display_name, status, updated_by, updated_at)
                       VALUES (?, ?, ?, 'published', 'migration', ?)""",
                    (MODULE_ID, family_slug, family_slug, db._now_iso()),
                )
                family_ids[family_slug] = cur.lastrowid
                stats["families"] += 1
            family_id = family_ids[family_slug]

            weight_value, weight_display, weight_unit, dimension_note = parse_gewicht(row.get("gewicht", ""))

            image_asset_id = None
            image_name = row.get("image", "")
            if image_name:
                image_asset_id = register_media(conn, "product-image", image_name)
                if image_asset_id:
                    stats["images"] += 1

            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, declared_unit, weight_value, weight_display, weight_unit, dimension_note,
                    image_asset_id, status, updated_by, updated_at, published_at)
                   VALUES (?, ?, 'kg', ?, ?, ?, ?, ?, 'published', 'migration', ?, ?)""",
                (family_id, type_slug, weight_value, weight_display, weight_unit, dimension_note,
                 image_asset_id, db._now_iso(), db._now_iso()),
            )
            type_id = cur.lastrowid
            stats["types"] += 1

            # Scenario 1: immer, wenn irgendein A1-A3..D-Wert vorhanden ist.
            # Fallback-Name "Recycling" fuer legacy Zeilen ohne "Scenario 1"-
            # Spaltenwert - explizit weggeschrieben, nicht laenger implizit
            # (siehe Backend-Data-Model-Dokument, Scenario Model).
            s1_values = {m: to_number(row.get(canonical(m), "")) for m in EN15804_MODULES}
            if any(v is not None for v in s1_values.values()):
                s1_name = row.get("scenario1") or "Recycling"
                s1_id = conn.execute(
                    """INSERT INTO scenarios (product_type_id, position, name, status)
                       VALUES (?, 1, ?, 'published')""",
                    (type_id, s1_name),
                ).lastrowid
                stats["scenarios"] += 1
                for module_code, value in s1_values.items():
                    if value is not None:
                        conn.execute(
                            """INSERT INTO impact_records (scenario_id, module_code, value)
                               VALUES (?, ?, ?)""",
                            (s1_id, module_code, value),
                        )
                        stats["impacts"] += 1
                info_row = next(
                    (r for r in scenario_info if r["producttype"] == type_slug and r["scenario_name"] == s1_name),
                    None,
                )
                if info_row and info_row.get("description"):
                    conn.execute(
                        """INSERT INTO scenario_i18n (scenario_id, lang, description, status)
                           VALUES (?, 'en', ?, 'reviewed')""",
                        (s1_id, info_row["description"]),
                    )

            # Scenario 2: nur, wenn mindestens eine der .1/"/1"-Spalten
            # tatsaechlich einen Wert hat - kein Fallback-Name ohne echte
            # Daten dahinter (das war genau der in Clean Room gefixte Bug).
            s2_values = {}
            for m in EN15804_MODULES:
                suffix = SCENARIO2_SUFFIX[m]
                col = canonical(m + suffix)
                s2_values[m] = to_number(row.get(col, ""))
            if any(v is not None for v in s2_values.values()):
                s2_name = row.get("scenario2") or "Reuse"
                s2_id = conn.execute(
                    """INSERT INTO scenarios (product_type_id, position, name, status)
                       VALUES (?, 2, ?, 'published')""",
                    (type_id, s2_name),
                ).lastrowid
                stats["scenarios"] += 1
                for module_code, value in s2_values.items():
                    if value is not None:
                        conn.execute(
                            """INSERT INTO impact_records (scenario_id, module_code, value)
                               VALUES (?, ?, ?)""",
                            (s2_id, module_code, value),
                        )
                        stats["impacts"] += 1
                info_row = next(
                    (r for r in scenario_info if r["producttype"] == type_slug and r["scenario_name"] == s2_name),
                    None,
                )
                if info_row and info_row.get("description"):
                    conn.execute(
                        """INSERT INTO scenario_i18n (scenario_id, lang, description, status)
                           VALUES (?, 'en', ?, 'reviewed')""",
                        (s2_id, info_row["description"]),
                    )

            # EPD (filename.csv's lca-specific), many-to-many per design -
            # aber pro Produkt hier max. 1 Datei, also 1:1 in der Praxis.
            fn_row = next(
                (r for r in filenames
                 if r["produktfamilie"] == family_slug and r["produkttyp"] == type_slug),
                None,
            )
            if fn_row and fn_row.get("lca-specific"):
                epd_filename = fn_row["lca-specific"]
                media_id = register_media(conn, "epd-pdf", epd_filename)
                if media_id:
                    epd_id = conn.execute(
                        """INSERT INTO epd_documents (status, media_asset_id, updated_by, updated_at)
                           VALUES ('published', ?, 'migration', ?)""",
                        (media_id, db._now_iso()),
                    ).lastrowid
                    conn.execute(
                        "INSERT INTO epd_product_links (epd_document_id, product_type_id) VALUES (?, ?)",
                        (epd_id, type_id),
                    )
                    stats["epds"] += 1

            # Module descriptions (module_info.csv), 8 Zeilen pro Produkttyp
            for mrow in module_info:
                if mrow["producttype"] != type_slug:
                    continue
                module_code = mrow["module"]
                desc_id = conn.execute(
                    """INSERT INTO module_descriptions (product_type_id, module_code) VALUES (?, ?)""",
                    (type_id, module_code),
                ).lastrowid
                conn.execute(
                    """INSERT INTO module_descriptions_i18n
                       (module_description_id, lang, general, a1, a2, a3, s1, s2, s3, status)
                       VALUES (?, 'en', ?, ?, ?, ?, ?, ?, ?, 'reviewed')""",
                    (desc_id,
                     mrow.get("description_general") or None,
                     mrow.get("description_a1") or None,
                     mrow.get("description_a2") or None,
                     mrow.get("description_a3") or None,
                     mrow.get("description_s1") or None,
                     mrow.get("description_s2") or None,
                     mrow.get("description_s3") or None),
                )
                stats["descriptions"] += 1

        conn.commit()
    finally:
        conn.close()

    print("Migration abgeschlossen:")
    for key, count in stats.items():
        print(f"  {key}: {count}")


if __name__ == "__main__":
    try:
        migrate()
    except SystemExit as e:
        print(str(e))
        sys.exit(1)
