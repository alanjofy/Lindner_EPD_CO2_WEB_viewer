#!/usr/bin/env python3
"""
Einmalige Migration: boden/*.csv -> admin.db. Nur Python-Standardbibliothek.
Gleiches Muster wie migrate_clean_room.py, aber fuer Bodens abweichendes
Datenmodell:
  - 3-stufige Produktidentitaet (floortype/producttype/productvariant) statt
    Clean Rooms 2-stufiger (family/type) - siehe publish.py's
    _boden_publish_set() fuer die Publish-seitige Spiegelung.
  - scenario_info_<lang>.csv/module_info_<lang>.csv sind nur nach
    producttype geschluesselt (keine variant-Spalte) - script.js's eigenes
    findEpdRecord()/getScenarioInfo() matchen ebenso nur nach producttype,
    daher schreibt diese Migration dieselben i18n-Inhalte auf JEDE
    variant-Zeile, die denselben producttype teilt (fan-out), statt genau
    einen Treffer zu verlangen.
  - epd.csv (EPD-PDF + Ausstellungsdaten) und pdf_map.csv (separater
    LCA-Bericht-PDF) sind zwei verschiedene Dokumente - siehe db.py's
    'lca-report-pdf' media kind.

Aufruf (aus co2-admin/):   python -m backend.migrate_boden
Idempotent im selben Sinn wie migrate_clean_room.py: verweigert den Lauf,
wenn bereits Boden-Families existieren.
"""
import csv
import sys
from pathlib import Path

from . import csv_parse, db, media

ROOT = Path(__file__).parent.parent.parent  # repo root
BODEN = ROOT / "boden"
MODULE_ID = "boden"
EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]

# EN15804-Modul -> (canonical Spaltenname Position 1, Position 2, Position 3
# oder None) in impacts.csv - identisch zu publish.py's _BODEN_IMPACT_COLUMNS,
# nur schon durch csv_parse.canonical() normalisiert (lowercase, kein
# Whitespace) statt der rohen Header-Strings.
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


def read_epd_rows(path: Path) -> list[dict]:
    """epd.csv's 2nd header column is unnamed - boden/script.js's
    findEpdRecord() never reads it (matches by producttype alone), but it
    does hold real per-row variant text (used below to link each row to its
    correct product_type instead of collapsing to one PDF per producttype -
    see the migrate() docstring comment above the epd.csv loop). Read by
    fixed index instead of canonical() to sidestep the empty-string header
    key that column would otherwise produce."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    out = []
    for row in rows[1:]:
        if not any(c.strip() for c in row):
            continue
        out.append({
            "producttype": row[0].strip(),
            "variant_desc": row[1].strip() if len(row) > 1 else "",
            "pdf": row[2].strip() if len(row) > 2 else "",
            "issue_date": row[3].strip() if len(row) > 3 else "",
            "valid_to": row[4].strip() if len(row) > 4 else "",
            "image": row[5].strip() if len(row) > 5 else "",
        })
    return out


def migrate():
    conn = db.get_connection()
    existing = conn.execute(
        "SELECT COUNT(*) FROM product_families WHERE module_id = ?", (MODULE_ID,)
    ).fetchone()[0]
    conn.close()
    if existing:
        raise SystemExit(
            f"Migration abgebrochen: {existing} Boden-Familie(n) existieren bereits in admin.db. "
            "Kein stiller Doppel-Import - erst leeren, wenn ein sauberer Re-Import gewuenscht ist."
        )

    products = read_csv_by_canonical(BODEN / "product.csv")
    impacts = read_csv_by_canonical(BODEN / "impacts.csv")
    pdf_map = read_csv_by_canonical(BODEN / "pdf_map.csv")
    epd_rows = read_epd_rows(BODEN / "epd.csv")
    scenario_info = {
        "en": read_csv_by_canonical(BODEN / "scenario_info_en.csv"),
        "de": read_csv_by_canonical(BODEN / "scenario_info_de.csv"),
    }
    module_info = {
        "en": read_csv_by_canonical(BODEN / "module_info_en.csv"),
        "de": read_csv_by_canonical(BODEN / "module_info_de.csv"),
    }

    conn = db.get_connection()
    stats = {
        "families": 0, "types": 0, "scenarios": 0, "impacts": 0,
        "epds": 0, "lca_reports": 0, "family_images": 0,
        "scenario_i18n": 0, "module_descriptions": 0,
    }
    family_ids: dict[str, int] = {}
    type_ids: dict[tuple, int] = {}  # (floortype, producttype, productvariant) -> product_type_id

    try:
        for row in products:
            family_slug = row.get("floortype", "").strip()
            type_slug = row.get("producttype", "").strip()
            variant = row.get("productvariant", "").strip()
            if not family_slug or not type_slug:
                print(f"  WARNING: product.csv row skipped - missing floortype/producttype: {row}")
                continue
            if (family_slug, type_slug, variant) in type_ids:
                print(f"  WARNING: product.csv has a duplicate row for {family_slug}/{type_slug}/{variant} - second occurrence skipped.")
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

            layer_thickness = to_number(row.get("layerthickness", ""))
            density = to_number(row.get("density", ""))
            declared_unit = row.get("declaredunit", "")

            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, variant, declared_unit, layer_thickness, density,
                    status, updated_by, updated_at, published_at)
                   VALUES (?, ?, ?, ?, ?, ?, 'published', 'migration', ?, ?)""",
                (family_id, type_slug, variant, declared_unit, layer_thickness, density,
                 db._now_iso(), db._now_iso()),
            )
            type_id = cur.lastrowid
            type_ids[(family_slug, type_slug, variant)] = type_id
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

            # impacts.csv: matched by the same (floortype, producttype,
            # productvariant) triple product.csv uses as its own identity.
            impact_row = next(
                (r for r in impacts
                 if r.get("floortype") == family_slug and r.get("producttype") == type_slug
                 and r.get("productvariant") == variant),
                None,
            )
            if not impact_row:
                print(f"  WARNING: no impacts.csv row for {family_slug}/{type_slug}/{variant}")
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
                        value = to_number(impact_row.get(col, ""))
                        if value is None:
                            continue
                        conn.execute(
                            "INSERT INTO impact_records (scenario_id, module_code, value) VALUES (?, ?, ?)",
                            (scen_by_pos[pos], code, value),
                        )
                        stats["impacts"] += 1

            # pdf_map.csv: same triple, 1:1 - a separate LCA report PDF,
            # distinct from epd.csv's EPD PDF (see module docstring).
            pdf_row = next(
                (r for r in pdf_map
                 if r.get("floortype") == family_slug and r.get("producttype") == type_slug
                 and r.get("productvariant") == variant),
                None,
            )
            if pdf_row and pdf_row.get("pdf"):
                asset_id = register_media(conn, "lca-report-pdf", pdf_row["pdf"])
                if asset_id:
                    conn.execute(
                        "UPDATE product_types SET lca_report_asset_id = ? WHERE id = ?",
                        (asset_id, type_id),
                    )
                    stats["lca_reports"] += 1

        # epd.csv + family image: producttype-scoped (no variant column at
        # all), fans out to every variant-row sharing that producttype -
        # matches boden/script.js's findEpdRecord(), which matches by
        # producttype alone and takes the first hit - a pre-existing
        # limitation of the live frontend (not introduced here): most
        # producttypes share one PDF across every variant, but NORTEC's real
        # data has 15 distinct EPD PDFs, one per variant. epd.csv's 2nd
        # (unnamed) header column happens to hold that exact variant text
        # (case-differs from product.csv's productvariant for some rows,
        # e.g. LIGNA's "Ligna..." vs "LIGNA..."), so each row is linked to
        # its own specific product_type via a case-insensitive (producttype,
        # variant) match where possible - this is more than the current
        # frontend can show today, but avoids silently discarding the other
        # 14 NORTEC EPDs at the DB layer. Falls back to fanning the PDF out
        # to every variant sharing that producttype only when no row-level
        # variant match exists (matches the old, coarser behavior).
        variant_lookup = {
            (ts.lower(), var.lower()): (fam, tid) for (fam, ts, var), tid in type_ids.items()
        }
        producttype_lookup: dict[str, list] = {}
        for (fam, ts, _var), tid in type_ids.items():
            producttype_lookup.setdefault(ts.lower(), []).append((fam, tid))

        family_image_set = set()  # family_id already given a cover image this run
        for row in epd_rows:
            type_slug = row["producttype"]
            if not type_slug:
                continue

            exact = variant_lookup.get((type_slug.lower(), row.get("variant_desc", "").lower()))
            matches = [exact] if exact else producttype_lookup.get(type_slug.lower())
            if not matches:
                print(f"  WARNING: epd.csv producttype '{type_slug}' matches no product.csv row - skipped.")
                continue

            if row["pdf"]:
                epd_asset_id = register_media(conn, "epd-pdf", row["pdf"])
                if epd_asset_id:
                    existing_epd = conn.execute(
                        "SELECT id FROM epd_documents WHERE media_asset_id = ?", (epd_asset_id,)
                    ).fetchone()
                    if existing_epd:
                        epd_id = existing_epd["id"]
                    else:
                        epd_id = conn.execute(
                            """INSERT INTO epd_documents (issue_date, valid_to_date, status, media_asset_id, updated_by, updated_at)
                               VALUES (?, ?, 'published', ?, 'migration', ?)""",
                            (row["issue_date"] or None, row["valid_to"] or None, epd_asset_id, db._now_iso()),
                        ).lastrowid
                    for _fam, tid in matches:
                        conn.execute(
                            "INSERT OR IGNORE INTO epd_product_links (epd_document_id, product_type_id) VALUES (?, ?)",
                            (epd_id, tid),
                        )
                    stats["epds"] += 1

            if row["image"]:
                family_slug = matches[0][0]
                family_id = family_ids[family_slug]
                if family_id not in family_image_set:
                    img_asset_id = register_media(conn, "family-image", row["image"])
                    if img_asset_id:
                        conn.execute(
                            "UPDATE product_families SET image_asset_id = ? WHERE id = ?",
                            (img_asset_id, family_id),
                        )
                        family_image_set.add(family_id)
                        stats["family_images"] += 1

        # scenario_info_<lang>.csv: producttype-scoped - fan out to every
        # matching variant-row's scenario at that position (read-merge-write
        # not needed here, this is a first-time import into empty i18n rows).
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
                    print(f"  WARNING: scenario_info_{lang}.csv producttype '{type_slug}' matches no product.csv row - skipped.")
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

        # module_info_<lang>.csv: same producttype-scoped fan-out pattern.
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
