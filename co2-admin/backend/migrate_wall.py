#!/usr/bin/env python3
"""
Einmalige Migration: wall/*.csv -> admin.db. Nur Python-Standardbibliothek.
Wall ist naeher an Clean Room als an Boden/Ceiling in einer Hinsicht und
naeher an Boden in einer anderen:
  - Produktidentitaet ist echt 2-stufig (type=family, product=type) - keine
    dritte Dimension noetig, product_types.variant bleibt leer.
  - Impact-Spalten sind exakt Bodens Form (A1-A3/A4/A5 fix, C1/C2/C3/C4/D
    variieren nach bis zu 3 Szenario-Positionen), aber aufgeteilt auf
    types.csv (Identitaet + Szenario-Namen + Grammage/dU/Layer-thickness +
    "lca"-PDF + "image") und results.csv (nur Impacts, geschluesselt allein
    nach "product" - eindeutig in den echten Daten, keine Kollision).
  - Zwei verschiedene PDF-Arten wie bei Boden: types.csv's "lca"-Spalte ist
    der pro-Produkt LCA-Bericht (kind='lca-report-pdf', Ordner wall/report/),
    pdf_map.csv's "epd"-Spalte ist das echte EPD-Dokument (kind='epd-pdf',
    Ordner wall/epd/, oft dasselbe PDF fuer mehrere Produkte einer Gruppe).

Aufruf (aus co2-admin/):   python -m backend.migrate_wall
Idempotent im selben Sinn wie migrate_clean_room.py: verweigert den Lauf,
wenn bereits Wall-Families existieren.
"""
import re
import sys
from pathlib import Path

from . import csv_parse, db, media

ROOT = Path(__file__).parent.parent.parent  # repo root
WALL = ROOT / "wall"
MODULE_ID = "wall"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]


def clean_key(value: str) -> str:
    """Matches wall/script.js's own cleanKeyText(): lowercase, every run of
    whitespace collapsed to one space, trimmed. Needed because types.csv's
    "product" text uses U+00A0 (non-breaking space) between words for the
    6 Glass-partition-wall products (e.g. "Lindner\\xa0Life\\xa0Stereo\\xa0125"),
    while scenario_info_en.csv/module_info_en.csv use plain spaces for the
    same product names - a real cross-file encoding drift in the source
    data that the live frontend already tolerates via cleanKeyText(), so
    the migration must match it the same way rather than a raw ==, or it
    silently drops every Glass-partition product's narrative content."""
    return re.sub(r"\s+", " ", (value or "").strip()).lower()

IMPACT_COLUMNS = {
    "A1-A3": ("a1-a3", None, None),
    "A4": ("a4", None, None),
    "A5": ("a5", None, None),
    "C1": ("c1", "c1/1", "c1/2"),
    "C2": ("c2", "c2/1", "c2/2"),
    "C3": ("c3", "c3/1", "c3/2"),
    "C4": ("c4", "c4/1", "c4/2"),
    "D": ("d", "d/1", "d/2"),
}

canonical = csv_parse.canonical
read_csv_by_canonical = csv_parse.read_csv_by_canonical


def to_number(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def register_media(conn, kind: str, filename: str):
    if not filename:
        return None
    try:
        return media.register(conn, MODULE_ID, kind, filename, "migration")
    except media.FileNotOnDiskError:
        path = media.resolve_path(conn, MODULE_ID, kind, filename)
        print(f"  WARNING: file missing, skipping registration: {path}")
        return None


def migrate():
    conn = db.get_connection()
    existing = conn.execute(
        "SELECT COUNT(*) FROM product_families WHERE module_id = ?", (MODULE_ID,)
    ).fetchone()[0]
    conn.close()
    if existing:
        raise SystemExit(
            f"Migration abgebrochen: {existing} Wall-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    types = read_csv_by_canonical(WALL / "types.csv")
    results = read_csv_by_canonical(WALL / "results.csv")
    pdf_map = read_csv_by_canonical(WALL / "pdf_map.csv")
    scenario_info = {
        "en": read_csv_by_canonical(WALL / "scenario_info_en.csv"),
        "de": read_csv_by_canonical(WALL / "scenario_info_de.csv"),
    }
    module_info = {
        "en": read_csv_by_canonical(WALL / "module_info_en.csv"),
        "de": read_csv_by_canonical(WALL / "module_info_de.csv"),
    }

    conn = db.get_connection()
    stats = {
        "families": 0, "types": 0, "scenarios": 0, "impacts": 0,
        "epds": 0, "lca_reports": 0, "images": 0,
        "scenario_i18n": 0, "module_descriptions": 0,
    }
    family_ids: dict[str, int] = {}
    type_ids: dict[str, int] = {}  # raw product name (types.csv's own text) -> product_type_id
    type_ids_by_clean_key: dict[str, int] = {}  # clean_key(product name) -> product_type_id

    try:
        for row in types:
            family_slug = row.get("type", "").strip()
            type_slug = row.get("product", "").strip()
            if not family_slug or not type_slug:
                print(f"  WARNING: types.csv row skipped - missing type/product: {row}")
                continue
            if type_slug in type_ids:
                print(f"  WARNING: types.csv has a duplicate product '{type_slug}' - second occurrence skipped.")
                continue

            if family_slug not in family_ids:
                cur = conn.execute(
                    """INSERT INTO product_families (module_id, slug, display_name, status, updated_by, updated_at)
                       VALUES (?, ?, ?, 'published', 'migration', ?)""",
                    (MODULE_ID, family_slug, family_slug, db._now_iso()),
                )
                family_ids[family_slug] = cur.lastrowid
                stats["families"] += 1
            family_id = family_ids[family_slug]

            image_asset_id = None
            image_name = row.get("image", "").strip()
            if image_name:
                image_asset_id = register_media(conn, "product-image", image_name)
                if image_asset_id:
                    stats["images"] += 1

            lca_asset_id = register_media(conn, "lca-report-pdf", row.get("lca", "").strip())
            if lca_asset_id:
                stats["lca_reports"] += 1

            # canonical() strips ALL whitespace, so "Grammage  (kg/m2)"
            # (double space) and "dU (m2)"/"Layer thickness (mm) " all
            # collapse predictably - resolved directly below instead of
            # guessing at which raw spacing survived.
            density = to_number(row.get(canonical("Grammage  (kg/m2)"), ""))
            declared_unit = row.get(canonical("dU (m2)"), "").strip()
            layer_thickness = to_number(row.get(canonical("Layer thickness (mm) "), ""))

            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, declared_unit, layer_thickness, density, image_asset_id,
                    lca_report_asset_id, status, updated_by, updated_at, published_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 'migration', ?, ?)""",
                (family_id, type_slug, declared_unit, layer_thickness, density, image_asset_id,
                 lca_asset_id, db._now_iso(), db._now_iso()),
            )
            type_id = cur.lastrowid
            type_ids[type_slug] = type_id
            type_ids_by_clean_key[clean_key(type_slug)] = type_id
            stats["types"] += 1

            for pos in (1, 2, 3):
                name = row.get(f"scenario{pos}", "").strip()
                if not name:
                    continue
                conn.execute(
                    "INSERT INTO scenarios (product_type_id, position, name, status) VALUES (?, ?, ?, 'published')",
                    (type_id, pos, name),
                )
                stats["scenarios"] += 1

            # results.csv: matched by "product" alone - unambiguous in the
            # real data (12 rows, 12 unique product names).
            result_row = next((r for r in results if r.get("product") == type_slug), None)
            if not result_row:
                print(f"  WARNING: no results.csv row for '{type_slug}'")
            else:
                scen_by_pos = {
                    r["position"]: r["id"]
                    for r in conn.execute(
                        "SELECT id, position FROM scenarios WHERE product_type_id = ?", (type_id,)
                    ).fetchall()
                }
                for code in EN15804_MODULES:
                    col1, col2, col3 = IMPACT_COLUMNS[code]
                    for pos, col in ((1, col1), (2, col2), (3, col3)):
                        if col is None or pos not in scen_by_pos:
                            continue
                        value = to_number(result_row.get(col, ""))
                        if value is None:
                            continue
                        conn.execute(
                            "INSERT INTO impact_records (scenario_id, module_code, value) VALUES (?, ?, ?)",
                            (scen_by_pos[pos], code, value),
                        )
                        stats["impacts"] += 1

            # pdf_map.csv: also matched by "product" alone - the real EPD
            # document, often shared across several products in one group.
            pdf_row = next((r for r in pdf_map if r.get("product") == type_slug), None)
            if pdf_row and pdf_row.get("epd"):
                epd_asset_id = register_media(conn, "epd-pdf", pdf_row["epd"])
                if epd_asset_id:
                    existing_epd = conn.execute(
                        "SELECT id FROM epd_documents WHERE media_asset_id = ?", (epd_asset_id,)
                    ).fetchone()
                    if existing_epd:
                        epd_id = existing_epd["id"]
                    else:
                        epd_id = conn.execute(
                            """INSERT INTO epd_documents (status, media_asset_id, updated_by, updated_at)
                               VALUES ('published', ?, 'migration', ?)""",
                            (epd_asset_id, db._now_iso()),
                        ).lastrowid
                    conn.execute(
                        "INSERT OR IGNORE INTO epd_product_links (epd_document_id, product_type_id) VALUES (?, ?)",
                        (epd_id, type_id),
                    )
                    stats["epds"] += 1

        # scenario_info_<lang>.csv / module_info_<lang>.csv: producttype-
        # scoped, 1:1 with product here (no fan-out needed - Wall's
        # identity is already 2-level, "producttype" IS the unique key).
        for lang in ("en", "de"):
            for row in scenario_info[lang]:
                type_slug = row.get("producttype", "").strip()
                position_text = row.get("position", "").strip()
                name = (row.get("scenario_name") or "").strip()
                description = (row.get("description") or "").strip()
                if not type_slug or not position_text or (not name and not description):
                    continue
                try:
                    position = int(position_text)
                except ValueError:
                    print(f"  WARNING: scenario_info_{lang}.csv - '{position_text}' on '{type_slug}' is not a valid position, skipped.")
                    continue
                type_id = type_ids_by_clean_key.get(clean_key(type_slug))
                if not type_id:
                    print(f"  WARNING: scenario_info_{lang}.csv producttype '{type_slug}' matches no types.csv row - skipped.")
                    continue
                scen = conn.execute(
                    "SELECT id FROM scenarios WHERE product_type_id = ? AND position = ?", (type_id, position)
                ).fetchone()
                if not scen:
                    continue
                conn.execute(
                    """INSERT INTO scenario_i18n (scenario_id, lang, name, description, status)
                       VALUES (?, ?, ?, ?, 'reviewed')
                       ON CONFLICT (scenario_id, lang) DO UPDATE SET
                         name = excluded.name, description = excluded.description, status = excluded.status""",
                    (scen["id"], lang, name or None, description or None),
                )
                stats["scenario_i18n"] += 1

        for lang in ("en", "de"):
            for row in module_info[lang]:
                type_slug = row.get("producttype", "").strip()
                module_code = row.get("module", "").strip()
                if not type_slug or module_code not in EN15804_MODULES:
                    continue
                type_id = type_ids_by_clean_key.get(clean_key(type_slug))
                if not type_id:
                    print(f"  WARNING: module_info_{lang}.csv producttype '{type_slug}' matches no types.csv row - skipped.")
                    continue
                existing_desc = conn.execute(
                    "SELECT id FROM module_descriptions WHERE product_type_id = ? AND module_code = ?",
                    (type_id, module_code),
                ).fetchone()
                desc_id = existing_desc["id"] if existing_desc else conn.execute(
                    "INSERT INTO module_descriptions (product_type_id, module_code) VALUES (?, ?)",
                    (type_id, module_code),
                ).lastrowid
                conn.execute(
                    """INSERT INTO module_descriptions_i18n
                       (module_description_id, lang, general, a1, a2, a3, s1, s2, s3, status)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reviewed')
                       ON CONFLICT (module_description_id, lang) DO UPDATE SET
                         general=excluded.general, a1=excluded.a1, a2=excluded.a2, a3=excluded.a3,
                         s1=excluded.s1, s2=excluded.s2, s3=excluded.s3, status=excluded.status""",
                    (desc_id, lang,
                     row.get("description_general") or None, row.get("description_a1") or None,
                     row.get("description_a2") or None, row.get("description_a3") or None,
                     row.get("description_s1") or None, row.get("description_s2") or None,
                     row.get("description_s3") or None),
                )
                stats["module_descriptions"] += 1

        conn.commit()
    finally:
        conn.close()

    print("Migration complete:")
    for key, count in stats.items():
        print(f"  {key}: {count}")


if __name__ == "__main__":
    try:
        migrate()
    except SystemExit as e:
        print(str(e))
        sys.exit(1)
