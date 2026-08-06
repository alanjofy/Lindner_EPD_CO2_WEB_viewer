#!/usr/bin/env python3
"""
Einmalige Migration: stutzen/*.csv -> admin.db. Nur Python-Standardbibliothek.
Stutzen ist architektonisch anders als jedes andere Modul:
  - data_source_type='modeled', nicht 'declared' - es gibt gar keine
    impacts/results-Datei. EN15804-Werte werden CLIENT-SEITIG aus dem
    Gewicht per linearer Formel berechnet (pedestal-engine.js), nicht aus
    einer Datei gelesen. Diese Migration schreibt daher NIE impact_records
    fuer Stutzen - nur weight_value wird gespeichert, genau wie es
    typesTable.csv selbst schon tut.
  - Genau 1 globales Szenario ("ALL"-Sentinel in scenario_info.csv/
    module_info.csv statt eines echten producttype) - jeder Pedestal-
    Varianten-Typ bekommt trotzdem seine EIGENE scenarios-Zeile (Position 1)
    fuer die geteilte Name/Beschreibung, matching wie jedes andere Modul
    scenario_i18n nutzt.
  - EPD und Produktbild sind hartcodierte globale Konstanten in script.js
    (COMMON_EPD_FILE/COMMON_IMAGE_FILE), nicht pro Produkt - keine
    CSV-Spalte, keine DB-Modellierung noetig.
  - 3-stufige Identitaet (classification/Pedestal type/Variant), gleiches
    Schema wie Boden/Ceiling (product_types.variant).

Aufruf (aus co2-admin/):   python -m backend.migrate_stutzen
Idempotent im selben Sinn wie migrate_clean_room.py: verweigert den Lauf,
wenn bereits Stutzen-Families existieren.
"""
import sys
from pathlib import Path

from . import csv_parse, db, media

ROOT = Path(__file__).parent.parent.parent  # repo root
STUTZEN = ROOT / "stutzen"
MODULE_ID = "stutzen"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]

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
            f"Migration abgebrochen: {existing} Stutzen-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    types = read_csv_by_canonical(STUTZEN / "typesTable.csv")
    # Global "ALL"-scoped narrative content - single row/8 rows shared by
    # every pedestal variant, same fan-out pattern as Boden/Ceiling/Wall's
    # producttype-scoped content, except the key is the literal sentinel
    # "ALL" rather than a real producttype.
    scenario_info = {
        "en": read_csv_by_canonical(STUTZEN / "scenario_info_en.csv"),
        "de": read_csv_by_canonical(STUTZEN / "scenario_info_de.csv"),
    }
    module_info = {
        "en": read_csv_by_canonical(STUTZEN / "module_info_en.csv"),
        "de": read_csv_by_canonical(STUTZEN / "module_info_de.csv"),
    }

    global_scenario_name = {}
    global_scenario_desc = {}
    for lang in ("en", "de"):
        row = next((r for r in scenario_info[lang] if r.get("producttype", "").strip() == "ALL"), None)
        global_scenario_name[lang] = (row.get("scenario_name") or "").strip() if row else ""
        global_scenario_desc[lang] = (row.get("description") or "").strip() if row else ""

    global_module_rows = {
        lang: [r for r in module_info[lang] if r.get("producttype", "").strip() == "ALL"]
        for lang in ("en", "de")
    }

    conn = db.get_connection()
    stats = {
        "families": 0, "types": 0, "scenarios": 0, "scenario_i18n": 0,
        "lca_reports": 0, "module_descriptions": 0,
    }
    family_ids: dict[str, int] = {}

    try:
        for row in types:
            family_slug = row.get("classification", "").strip()
            type_slug = row.get("pedestaltype", "").strip()
            variant = row.get("variant", "").strip()
            if not family_slug or not type_slug:
                print(f"  WARNING: typesTable.csv row skipped - missing classification/Pedestal type: {row}")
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

            weight_value = to_number(row.get(canonical("Wt of installation kit (kg)"), ""))
            lca_asset_id = register_media(conn, "lca-report-pdf", row.get("pdf", "").strip())
            if lca_asset_id:
                stats["lca_reports"] += 1

            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, variant, declared_unit, weight_value, weight_unit,
                    lca_report_asset_id, status, updated_by, updated_at, published_at)
                   VALUES (?, ?, ?, 'kg', ?, 'kg', ?, 'published', 'migration', ?, ?)""",
                (family_id, type_slug, variant, weight_value, lca_asset_id, db._now_iso(), db._now_iso()),
            )
            type_id = cur.lastrowid
            stats["types"] += 1

            # Always exactly 1 scenario (position 1) - no impact_records:
            # values are computed client-side from weight_value, never
            # stored (see module docstring).
            sid = conn.execute(
                "INSERT INTO scenarios (product_type_id, position, name, status) VALUES (?, 1, ?, 'published')",
                (type_id, global_scenario_name["en"] or "95% Recycling · 5% landfilling"),
            ).lastrowid
            stats["scenarios"] += 1

            for lang in ("en", "de"):
                if not (global_scenario_name[lang] or global_scenario_desc[lang]):
                    continue
                conn.execute(
                    """INSERT INTO scenario_i18n (scenario_id, lang, name, description, status)
                       VALUES (?, ?, ?, ?, 'reviewed')
                       ON CONFLICT (scenario_id, lang) DO UPDATE SET
                         name = excluded.name, description = excluded.description, status = excluded.status""",
                    (sid, lang, global_scenario_name[lang] or None, global_scenario_desc[lang] or None),
                )
                stats["scenario_i18n"] += 1

            for lang in ("en", "de"):
                for mrow in global_module_rows[lang]:
                    module_code = mrow.get("module", "").strip()
                    if module_code not in EN15804_MODULES:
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
                         mrow.get("description_general") or None, mrow.get("description_a1") or None,
                         mrow.get("description_a2") or None, mrow.get("description_a3") or None,
                         mrow.get("description_s1") or None, mrow.get("description_s2") or None,
                         mrow.get("description_s3") or None),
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
