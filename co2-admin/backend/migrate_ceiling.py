#!/usr/bin/env python3
"""
Einmalige Migration: ceiling/*.csv -> admin.db. Nur Python-Standardbibliothek.
Gleiches Muster wie migrate_clean_room.py/migrate_boden.py. Ceiling ist naeher
an Clean Room als an Boden:
  - filename.csv/scenario_info_<lang>.csv/module_info_<lang>.csv sind
    byte-identisch im Schema zu Clean Room - direkt uebernommen.
  - products.csv hat aber eine 3-stufige Identitaet (Produktfamilie/
    Produkttyp/Gewicht statt nur family/type) - Gewicht ist hier sowohl
    Anzeige-Gewicht als auch die zeilenunterscheidende Variante (z.B. hat
    "LMD-B 100" vier verschiedene Gewicht-Zeilen) - gespeichert in
    product_types.variant, gleiches Schema wie bei Boden.
  - Nur A1-A3/A4/A5/C1 sind wirklich szenariounabhaengig (kein "C1/1"), nur
    C2/C3/C4/D variieren nach Szenario - anders als Boden (dort nur
    A1-A3/A4/A5 fix).
  - Bilder sind eine reine Frontend-Namenskonvention (`${family}.png`),
    keine CSV-Spalte, keine media_assets-Registrierung noetig.

Aufruf (aus co2-admin/):   python -m backend.migrate_ceiling
Idempotent im selben Sinn wie migrate_clean_room.py: verweigert den Lauf,
wenn bereits Ceiling-Families existieren.
"""
import sys
from pathlib import Path

from . import csv_parse, db, gewicht, media

ROOT = Path(__file__).parent.parent.parent  # repo root
CEILING = ROOT / "ceiling"
MODULE_ID = "ceiling"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]
FIXED_MODULES = ("A1-A3", "A4", "A5", "C1")
SCENARIO_MODULES = ("C2", "C3", "C4", "D")
SCENARIO2_SUFFIX = {"C2": "/1", "C3": "/1", "C4": "/1", "D": "/1"}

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
            f"Migration abgebrochen: {existing} Ceiling-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    products = read_csv_by_canonical(CEILING / "products.csv")
    filenames = read_csv_by_canonical(CEILING / "filename.csv")
    scenario_info = {
        "en": read_csv_by_canonical(CEILING / "scenario_info_en.csv"),
        "de": read_csv_by_canonical(CEILING / "scenario_info_de.csv"),
    }
    module_info = {
        "en": read_csv_by_canonical(CEILING / "module_info_en.csv"),
        "de": read_csv_by_canonical(CEILING / "module_info_de.csv"),
    }

    conn = db.get_connection()
    stats = {
        "families": 0, "types": 0, "scenarios": 0, "impacts": 0, "epds": 0,
        "scenario_i18n": 0, "module_descriptions": 0,
    }
    family_ids: dict[str, int] = {}
    type_ids: dict[tuple, int] = {}  # (family, producttype, gewicht) -> product_type_id

    try:
        for row in products:
            family_slug = row.get("produktfamilie", "").strip()
            type_slug = row.get("produkttyp", "").strip()
            gewicht_text = row.get("gewicht", "").strip()
            if not family_slug or not type_slug:
                print(f"  WARNING: products.csv row skipped - missing Produktfamilie/Produkttyp: {row}")
                continue
            if (family_slug, type_slug, gewicht_text) in type_ids:
                print(f"  WARNING: products.csv has a duplicate row for {family_slug}/{type_slug}/{gewicht_text} - second occurrence skipped.")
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

            weight_value, weight_display, weight_unit, dimension_note = gewicht.parse(gewicht_text)
            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit,
                    dimension_note, status, updated_by, updated_at, published_at)
                   VALUES (?, ?, ?, 'kg', ?, ?, ?, ?, 'published', 'migration', ?, ?)""",
                (family_id, type_slug, gewicht_text, weight_value, weight_display, weight_unit,
                 dimension_note, db._now_iso(), db._now_iso()),
            )
            type_id = cur.lastrowid
            type_ids[(family_slug, type_slug, gewicht_text)] = type_id
            stats["types"] += 1

            # Always exactly 2 scenarios (Recycling/Reuse fallback names,
            # matching ceiling/script.js's hardcoded getAvailableScenarios()) -
            # both positions always get a scenario row since A1-A3/A4/A5/C1
            # (fixed) always have data; script.js's own scenarioDisplayName()
            # overrides the fallback name from scenario_info.csv when present.
            fixed_values = {m: to_number(row.get(canonical(m), "")) for m in FIXED_MODULES}
            for position, default_name in ((1, "Recycling"), (2, "Reuse")):
                if position == 1:
                    scenario_values = {m: to_number(row.get(canonical(m), "")) for m in SCENARIO_MODULES}
                else:
                    scenario_values = {
                        m: to_number(row.get(canonical(m + SCENARIO2_SUFFIX[m]), ""))
                        for m in SCENARIO_MODULES
                    }
                sid = conn.execute(
                    "INSERT INTO scenarios (product_type_id, position, name, status) VALUES (?, ?, ?, 'published')",
                    (type_id, position, default_name),
                ).lastrowid
                stats["scenarios"] += 1
                values = {**fixed_values, **scenario_values} if position == 1 else scenario_values
                for module_code, value in values.items():
                    if value is None:
                        continue
                    conn.execute(
                        "INSERT INTO impact_records (scenario_id, module_code, value) VALUES (?, ?, ?)",
                        (sid, module_code, value),
                    )
                    stats["impacts"] += 1

            # filename.csv: same 3-level identity, 1:1 with products.csv.
            fn_row = next(
                (r for r in filenames
                 if r.get("produktfamilie") == family_slug and r.get("produkttyp") == type_slug
                 and r.get("gewicht") == gewicht_text),
                None,
            )
            if fn_row and fn_row.get("lca-specific"):
                epd_filename = fn_row["lca-specific"]
                media_id = register_media(conn, "epd-pdf", epd_filename)
                if media_id:
                    existing_epd = conn.execute(
                        "SELECT id FROM epd_documents WHERE media_asset_id = ?", (media_id,)
                    ).fetchone()
                    if existing_epd:
                        epd_id = existing_epd["id"]
                    else:
                        epd_id = conn.execute(
                            """INSERT INTO epd_documents (status, media_asset_id, updated_by, updated_at)
                               VALUES ('published', ?, 'migration', ?)""",
                            (media_id, db._now_iso()),
                        ).lastrowid
                    conn.execute(
                        "INSERT OR IGNORE INTO epd_product_links (epd_document_id, product_type_id) VALUES (?, ?)",
                        (epd_id, type_id),
                    )
                    stats["epds"] += 1

        # scenario_info_<lang>.csv / module_info_<lang>.csv: producttype-
        # scoped (no Gewicht column) - fan out to every Gewicht-variant row
        # sharing that producttype, same pattern as Boden.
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
                matches = [tid for (_fam, ts, _var), tid in type_ids.items() if ts == type_slug]
                if not matches:
                    print(f"  WARNING: scenario_info_{lang}.csv producttype '{type_slug}' matches no products.csv row - skipped.")
                for tid in matches:
                    scen = conn.execute(
                        "SELECT id FROM scenarios WHERE product_type_id = ? AND position = ?", (tid, position)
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
                matches = [tid for (_fam, ts, _var), tid in type_ids.items() if ts == type_slug]
                for tid in matches:
                    existing_desc = conn.execute(
                        "SELECT id FROM module_descriptions WHERE product_type_id = ? AND module_code = ?",
                        (tid, module_code),
                    ).fetchone()
                    desc_id = existing_desc["id"] if existing_desc else conn.execute(
                        "INSERT INTO module_descriptions (product_type_id, module_code) VALUES (?, ?)",
                        (tid, module_code),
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
