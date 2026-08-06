#!/usr/bin/env python3
"""
Einmalige Migration: competitor/*.csv -> admin.db. Nur Python-Standardbibliothek.
Publish-only fuer diesen Durchgang - keine CRUD/UI (siehe Rollout-Notizen):
  - "division" ist die Family (Floor Panels/Floor Pedestals/Metal Ceilings/
    Partition Wall Systems, module_id='competitor'), "competitor" ist die
    Marke. competitor_products hat keine eigene i18n/scenarios-Tabelle -
    Szenario-Namen liegen flach auf der Zeile selbst (scenario_1_name/2/3),
    EPD/Bild/LCA-Bericht sind reine Text-Spalten statt media_assets-
    Registrierungen, da (Stand jetzt) keine einzige der referenzierten
    PDF/Bild-Dateien tatsaechlich im Repo liegt (siehe WARNUNGs-Ausgabe).
  - competitor_epd.csv ist pro (division, product_family, competitor)
    geschluesselt (25 Zeilen fuer 29 Produkte - mehrere Varianten teilen
    sich ein EPD), competitor_pdf_map.csv ist 1:1 pro Produkt (29 Zeilen).
  - floor_comparison_impacts.csv nutzt "producttype_comparable" wo
    competitor_product.csv "competitor" schreibt - derselbe Wert, nur
    anders benannt zwischen den beiden Dateien (kein Tippfehler-Fix
    noetig, nur beim Matchen beruecksichtigen).

Aufruf (aus co2-admin/):   python -m backend.migrate_competitor
Idempotent im selben Sinn wie migrate_clean_room.py: verweigert den Lauf,
wenn bereits Competitor-Families existieren.
"""
import re
import sys
from pathlib import Path

from . import csv_parse, db

ROOT = Path(__file__).parent.parent.parent  # repo root
COMPETITOR = ROOT / "competitor"
MODULE_ID = "competitor"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]


def clean_key(value: str) -> str:
    """Matches competitor_script.js's own normalizeText()/cleanKeyText():
    lowercase, every run of whitespace (including U+00A0 non-breaking
    space) collapsed to one space, trimmed. floor_comparison_impacts.csv's
    productvariant_comparable uses NBSP between words for several rows
    while competitor_product.csv uses plain spaces for the same names -
    same cross-file encoding drift already found and fixed for Wall."""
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


def migrate():
    conn = db.get_connection()
    existing = conn.execute(
        "SELECT COUNT(*) FROM product_families WHERE module_id = ?", (MODULE_ID,)
    ).fetchone()[0]
    conn.close()
    if existing:
        raise SystemExit(
            f"Migration abgebrochen: {existing} Competitor-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    products = read_csv_by_canonical(COMPETITOR / "competitor_product.csv")
    impacts = read_csv_by_canonical(COMPETITOR / "floor_comparison_impacts.csv")
    epd_rows = read_csv_by_canonical(COMPETITOR / "competitor_epd.csv")
    pdf_map = read_csv_by_canonical(COMPETITOR / "competitor_pdf_map.csv")

    conn = db.get_connection()
    stats = {"families": 0, "products": 0, "impacts": 0, "epd_matches": 0, "pdf_matches": 0}
    missing_assets = 0
    family_ids: dict[str, int] = {}

    try:
        for row in products:
            division = row.get("division", "").strip()
            product_family = row.get("product_family", "").strip()
            competitor = row.get("competitor", "").strip()
            variant = row.get("productvariant_comparable", "").strip()
            if not division or not variant:
                print(f"  WARNING: competitor_product.csv row skipped - missing division/productvariant_comparable: {row}")
                continue

            if division not in family_ids:
                cur = conn.execute(
                    """INSERT INTO product_families (module_id, slug, display_name, status, updated_by, updated_at)
                       VALUES (?, ?, ?, 'published', 'migration', ?)""",
                    (MODULE_ID, division, division, db._now_iso()),
                )
                family_ids[division] = cur.lastrowid
                stats["families"] += 1
            family_id = family_ids[division]

            layer_thickness = to_number(row.get("layerthickness", ""))
            density = to_number(row.get("density", ""))
            declared_unit = row.get("declaredunit", "")
            scenario_names = [row.get(f"scenario{i}", "").strip() or None for i in (1, 2, 3)]

            epd_row = next(
                (r for r in epd_rows
                 if clean_key(r.get("division")) == clean_key(division)
                 and clean_key(r.get("product_family")) == clean_key(product_family)
                 and clean_key(r.get("competitor")) == clean_key(competitor)),
                None,
            )
            pdf_row = next(
                (r for r in pdf_map
                 if clean_key(r.get("division")) == clean_key(division)
                 and clean_key(r.get("product_family")) == clean_key(product_family)
                 and clean_key(r.get("competitor")) == clean_key(competitor)
                 and clean_key(r.get("productvariant_comparable")) == clean_key(variant)),
                None,
            )
            if not epd_row:
                missing_assets += 1
            if not pdf_row:
                missing_assets += 1

            # floor_comparison_impacts.csv: matched on the same identity,
            # but its 3rd column is "producttype_comparable" where
            # competitor_product.csv calls it "competitor" - same value.
            impact_row = next(
                (r for r in impacts
                 if clean_key(r.get("division")) == clean_key(division)
                 and clean_key(r.get("product_family")) == clean_key(product_family)
                 and clean_key(r.get("producttype_comparable")) == clean_key(competitor)
                 and clean_key(r.get("productvariant_comparable")) == clean_key(variant)),
                None,
            )
            # (A1-C4) is stored verbatim, not re-derived at publish time -
            # see db.py's _migrate_schema() comment on a1c4_total_1/2/3.
            a1c4_cols = ("(a1-c4)", "(a1-c4)/1", "(a1-c4)/2")
            a1c4_totals = [to_number(impact_row.get(c, "")) if impact_row else None for c in a1c4_cols]

            cur = conn.execute(
                """INSERT INTO competitor_products
                   (family_id, product_family, competitor_brand, product_name, declared_unit,
                    layer_thickness, density, scenario_1_name, scenario_2_name, scenario_3_name,
                    epd_pdf_filename, epd_issue_date, epd_valid_to, image_filename, lca_report_filename,
                    a1c4_total_1, a1c4_total_2, a1c4_total_3, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')""",
                (family_id, product_family, competitor, variant, declared_unit, layer_thickness, density,
                 scenario_names[0], scenario_names[1], scenario_names[2],
                 (epd_row.get("epd") or None) if epd_row else None,
                 (epd_row.get("issuedate") or None) if epd_row else None,
                 (epd_row.get("validto") or None) if epd_row else None,
                 (epd_row.get("image") or None) if epd_row else None,
                 (pdf_row.get("pdf") or None) if pdf_row else None,
                 a1c4_totals[0], a1c4_totals[1], a1c4_totals[2]),
            )
            competitor_product_id = cur.lastrowid
            stats["products"] += 1
            if epd_row:
                stats["epd_matches"] += 1
            if pdf_row:
                stats["pdf_matches"] += 1

            if not impact_row:
                print(f"  WARNING: no floor_comparison_impacts.csv row for {division}/{product_family}/{competitor}/{variant}")
                continue

            for position, name in enumerate(scenario_names, start=1):
                if not name:
                    continue
                for code in EN15804_MODULES:
                    col1, col2, col3 = IMPACT_COLUMNS[code]
                    col = {1: col1, 2: col2, 3: col3}[position]
                    if col is None:
                        continue
                    value = to_number(impact_row.get(col, ""))
                    if value is None:
                        continue
                    conn.execute(
                        """INSERT INTO competitor_impact_records
                           (competitor_product_id, scenario_position, module_code, value)
                           VALUES (?, ?, ?, ?)
                           ON CONFLICT (competitor_product_id, scenario_position, module_code)
                           DO UPDATE SET value = excluded.value""",
                        (competitor_product_id, position, code, value),
                    )
                    stats["impacts"] += 1

        conn.commit()
    finally:
        conn.close()

    print("Migration complete:")
    for key, count in stats.items():
        print(f"  {key}: {count}")
    print(f"  missing PDF/image references (files not on disk, not registered): {missing_assets}")


if __name__ == "__main__":
    try:
        migrate()
    except SystemExit as e:
        print(str(e))
        sys.exit(1)
