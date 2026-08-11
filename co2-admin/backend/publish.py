"""
Publishing-Pipeline: admin.db -> die realen clean-room/*.csv-Dateien.
Nur Python-Standardbibliothek. Pivot von Long-Format (impact_records: eine
Zeile je Scenario x EN-15804-Modul) zurueck ins Wide-Format, das
clean-room/script.js tatsaechlich einliest - siehe Backend-Data-Model-
Dokument (§9) fuer die Begruendung des Long-Format-in-der-DB-Entscheids.

SQLite ist die einzige Quelle der Wahrheit - Publish ist eine
Synchronisation, kein blosser Export. Jeder Publish-Lauf:
  1. baut alle 6 Dateien aus dem aktuellen admin.db (build_module_data()),
  2. schreibt sie vollstaendig in ein Staging-Verzeichnis
     (backend/data/publish/<module_id>/, nicht clean-room/),
  3. liest sie von dort zurueck und vergleicht sie Zelle fuer Zelle gegen
     die Daten aus Schritt 1 (Post-Publish-Verification) - schlaegt das
     fehl, wird abgebrochen, clean-room/ bleibt unangetastet und es gibt
     keinen revisions-Eintrag,
  4. erst wenn alle 6 Dateien verifiziert sind, ersetzt jede einzelne per
     os.replace() (atomarer Rename, kein Kopieren+Loeschen) die echte
     Datei in clean-room/,
  5. erst danach wird der revisions-Eintrag geschrieben.
Preview (stage_module()) nutzt exakt denselben Generator (build_module_data()
+ _write_csv_files()), schreibt aber nur nach backend/data/preview/ und
braucht deshalb keine Verification/Promotion - es beruehrt clean-room/
nie und ist kein Publish-Ereignis.
"""
import csv
import json
import os
from pathlib import Path

from . import db, gewicht

ROOT = Path(__file__).parent.parent.parent  # repo root
CLEAN_ROOM = ROOT / "clean-room"
PREVIEW_ROOT = Path(__file__).parent / "data" / "preview"
PUBLISH_STAGING_ROOT = Path(__file__).parent / "data" / "publish"

EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"]

# Narrative content (scenario_info, module_info) is language-specific;
# products.csv/filename.csv are not - see the architecture note on
# _write_csv_files() below. German content doesn't need to be fully
# populated yet (scenario_i18n/module_descriptions_i18n already support
# lang='de' since Pass E), but the publisher always emits both files so
# the shape doesn't need revisiting once DE content exists.
LANGUAGES = ("en", "de")
SCENARIO2_COLUMN = {  # EN15804-Modul -> Spaltenname fuer Scenario-2-Wert
    "A1-A3": "A1-A3.1", "A4": "A4.1", "A5": "A5.1", "C1": "C1.1",
    "C2": "C2/1", "C3": "C3/1", "C4": "C4/1", "D": "D/1",
}

PRODUCTS_HEADER = (
    ["Produktfamilie", "Produkttyp", "Gewicht"]
    + EN15804_MODULES
    + [SCENARIO2_COLUMN[m] for m in EN15804_MODULES]
    + ["Scenario 1", "Scenario 2", "image"]
)
FILENAME_HEADER = ["Produktfamilie", "Produkttyp", "Gewicht", "lca-specific"]
# "position" (1 or 2) is the real identity products.csv establishes for a
# scenario - "scenario_name" alone is NOT a safe match key across
# languages: script.js's own getScenarioInfo() looks up a description by
# the language-independent name from products.csv (see clean-room/
# script.js), so scenario_name here must stay that same canonical string
# in every language file, never a translation. A German admin CAN still
# write a translated name in this column for their own reference when
# editing in Excel - it's read back as an informational label only,
# import matches by position and never uses it as a lookup key.
SCENARIO_INFO_HEADER = ["producttype", "position", "scenario_name", "description"]
MODULE_INFO_HEADER = [
    "producttype", "module", "description_general",
    "description_a1", "description_a2", "description_a3",
    "description_s1", "description_s2", "description_s3",
]

# EPD metadata for the modules whose published set had no home for it.
#
# Ceiling, Clean Room and Wall already publish the EPD DOCUMENT (Ceiling and
# Clean Room via filename.csv's "lca-specific" column, Wall via pdf_map.csv's
# "epd" column - both are fed from epd_documents -> media_assets), but the
# document's issue and validity dates had nowhere to go. Because they were
# unpublished, each of those modules' script.js printed a hardcoded date pair
# instead, which appeared in the dashboard, in ARIA's context and in the PDF
# export while existing in no source of truth at all.
#
# These files carry the dates next to the same document reference, keeping EPD
# metadata separate from the LCA-report map exactly as Boden's epd.csv is
# separate from its pdf_map.csv. Cells stay EMPTY when admin.db has no date -
# publishing must never invent one.
CEILING_EPD_HEADER = ["Produktfamilie", "Produkttyp", "Gewicht", "epd", "Issue date", "Valid to"]
WALL_EPD_HEADER = ["product", "epd", "Issue date", "Valid to"]


def _epd_metadata(conn, product_type_id):
    """(filename, issue_date, valid_to_date) of the EPD document linked to a
    product type, or ("", "", "") when none is linked. Same single-link
    assumption (LIMIT 1) the existing filename.csv/pdf_map.csv queries make."""
    row = conn.execute(
        """SELECT ma.filename, ed.issue_date, ed.valid_to_date
           FROM epd_product_links epl
           JOIN epd_documents ed ON ed.id = epl.epd_document_id
           JOIN media_assets ma ON ma.id = ed.media_asset_id
           WHERE epl.product_type_id = ? LIMIT 1""",
        (product_type_id,),
    ).fetchone()
    if not row:
        return "", "", ""
    return row["filename"] or "", row["issue_date"] or "", row["valid_to_date"] or ""


def _fmt_number(value) -> str:
    """Reproduziert script.js's eigene Zahl-als-Text-Darstellung fuer CSV-
    Zellen: ganzzahlige Floats ohne ".0" (z.B. 0.0 -> "0"), sonst so kurz
    wie moeglich ohne Praezision zu verlieren."""
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return repr(value) if isinstance(value, float) else str(value)


def _write_csv_atomic(path: Path, header: list[str], rows: list[list[str]]):
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")  # Quelle nutzt LF, nicht csv-Modul-Default CRLF
        writer.writerow(header)
        writer.writerows(rows)
    os.replace(tmp, path)  # atomar auf demselben Dateisystem


def build_module_data(module_id: str) -> dict:
    """Liest alles Published fuer ein Modul aus admin.db und gibt die vier
    Zeilenlisten zurueck (noch nicht geschrieben) - getrennt von
    publish_module(), damit Tests/Preview dieselbe Pivot-Logik nutzen
    koennen, ohne echte Dateien anzufassen.

    This is Clean Room's builder specifically (fixed 6-file/2-scenario/
    EN15804-pivot shape) - see MODULE_BUILDERS below for how other modules
    with a different native CSV schema plug in their own builder without
    touching this one."""
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        products_rows, filename_rows, epd_rows = [], [], []
        scenario_info_rows = {lang: [] for lang in LANGUAGES}
        module_info_rows = {lang: [] for lang in LANGUAGES}

        for fam in families:
            types = conn.execute(
                """SELECT * FROM product_types
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for pt in types:
                gewicht_text = gewicht.format(pt["weight_value"], pt["weight_display"], pt["weight_unit"], pt["dimension_note"])

                scenarios = conn.execute(
                    """SELECT * FROM scenarios
                       WHERE product_type_id = ? AND status = 'published' ORDER BY position""",
                    (pt["id"],),
                ).fetchall()
                by_position = {s["position"]: s for s in scenarios}

                def impacts_for(position):
                    s = by_position.get(position)
                    if not s:
                        return {}
                    rows = conn.execute(
                        "SELECT module_code, value FROM impact_records WHERE scenario_id = ?",
                        (s["id"],),
                    ).fetchall()
                    return {r["module_code"]: r["value"] for r in rows}

                s1_impacts = impacts_for(1)
                s2_impacts = impacts_for(2)

                image_name = ""
                if pt["image_asset_id"]:
                    row = conn.execute(
                        "SELECT filename FROM media_assets WHERE id = ?", (pt["image_asset_id"],)
                    ).fetchone()
                    image_name = row["filename"] if row else ""

                products_rows.append(
                    [fam["slug"], pt["slug"], gewicht_text]
                    + [_fmt_number(s1_impacts.get(m)) for m in EN15804_MODULES]
                    + [_fmt_number(s2_impacts.get(m)) for m in EN15804_MODULES]
                    + [
                        by_position[1]["name"] if 1 in by_position else "",
                        by_position[2]["name"] if 2 in by_position else "",
                        image_name,
                    ]
                )

                # filename.csv: erste verlinkte EPD (in der Praxis genau 1 pro Typ heute)
                epd_file, epd_issue, epd_valid = _epd_metadata(conn, pt["id"])
                filename_rows.append([fam["slug"], pt["slug"], gewicht_text, epd_file])
                epd_rows.append([fam["slug"], pt["slug"], gewicht_text, epd_file, epd_issue, epd_valid])

                for s in scenarios:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT name, description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                            (s["id"], lang),
                        ).fetchone()
                        if i18n and (i18n["name"] or i18n["description"]):
                            # scenario_name is the TRANSLATED name when one has
                            # been entered (scenario_i18n.name), falling back to
                            # the language-independent scenarios.name (set by
                            # products.csv) when no translation exists yet -
                            # matches "German content doesn't need to be fully
                            # implemented" for names, same as descriptions.
                            display_name = i18n["name"] or s["name"]
                            description = i18n["description"] or ""
                            scenario_info_rows[lang].append([pt["slug"], str(s["position"]), display_name, description])

                mod_descs = conn.execute(
                    "SELECT * FROM module_descriptions WHERE product_type_id = ? ORDER BY id",
                    (pt["id"],),
                ).fetchall()
                for md in mod_descs:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
                            (md["id"], lang),
                        ).fetchone()
                        if not i18n:
                            continue
                        module_info_rows[lang].append([
                            pt["slug"], md["module_code"],
                            i18n["general"] or "", i18n["a1"] or "", i18n["a2"] or "", i18n["a3"] or "",
                            i18n["s1"] or "", i18n["s2"] or "", i18n["s3"] or "",
                        ])

        return {
            "products": products_rows,
            "filename": filename_rows,
            "epd": epd_rows,
            "scenario_info": scenario_info_rows,
            "module_info": module_info_rows,
        }
    finally:
        conn.close()


def _get_module(module_id: str):
    conn = db.get_connection()
    try:
        return conn.execute("SELECT * FROM modules WHERE id = ?", (module_id,)).fetchone()
    finally:
        conn.close()


def _write_csv_files(files: dict, out_dir: Path) -> None:
    """`files` is the generic {filename: (header, rows)} shape a module
    builder returns (see MODULE_FILE_BUILDERS below) - this function itself
    has no knowledge of which module or which filenames it's writing."""
    out_dir.mkdir(parents=True, exist_ok=True)
    for filename, (header, rows) in files.items():
        _write_csv_atomic(out_dir / filename, header, rows)


GENERATED_CSV_NAMES = (
    "epd.csv",
    "products.csv", "filename.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)

# CSV Manager (Pass K-M) accepts uploads for every generated file - unlike
# the earlier compat-mirror design, there's no ambiguous "which name do I
# upload to" case anymore, so this is just an alias of GENERATED_CSV_NAMES.
UPLOADABLE_CSV_NAMES = GENERATED_CSV_NAMES


def _clean_room_publish_set(module_id: str):
    """Clean Room's builder: converts build_module_data()'s structured dict
    into the generic {filename: (header, rows)} shape, plus the human
    summary line recorded on the revisions row. Unchanged behavior from
    before the registry refactor - just relocated so other modules can
    register their own builder alongside it without forking this logic."""
    data = build_module_data(module_id)
    files = {
        "products.csv": (PRODUCTS_HEADER, data["products"]),
        "filename.csv": (FILENAME_HEADER, data["filename"]),
        "epd.csv": (CEILING_EPD_HEADER, data["epd"]),
        "scenario_info_en.csv": (SCENARIO_INFO_HEADER, data["scenario_info"]["en"]),
        "scenario_info_de.csv": (SCENARIO_INFO_HEADER, data["scenario_info"]["de"]),
        "module_info_en.csv": (MODULE_INFO_HEADER, data["module_info"]["en"]),
        "module_info_de.csv": (MODULE_INFO_HEADER, data["module_info"]["de"]),
    }
    summary = (
        f"{len(data['products'])} product type(s), "
        f"{len(data['scenario_info']['en'])} scenario description(s) (EN)"
        + (f" / {len(data['scenario_info']['de'])} (DE)" if data['scenario_info']['de'] else "")
        + f", {len(data['module_info']['en'])} module description(s) (EN)"
        + (f" / {len(data['module_info']['de'])} (DE)" if data['module_info']['de'] else "")
    )
    return files, summary


# Per-module publish builders: module_id -> (module_id) -> (files, summary),
# files being {filename: (header, rows)}. Each module's native CSV schema
# can differ completely from Clean Room's (different filenames, different
# columns, different scenario counts) - the builder is where that shape is
# decided; everything downstream (staging, verification, atomic promotion,
# revision recording) is generic and reused by every module unchanged.
# Boden's native shape: 3-level product identity (floortype/producttype/
# productvariant, unlike Clean Room's 2-level family/type), impacts split
# into a separate wide-format file with up to 3 scenario positions, and EPD
# metadata (epd.csv) split from the LCA report PDF (pdf_map.csv) - two
# different documents, see db.py's lca_report_asset_id / 'lca-report-pdf'
# media kind. Headers below are copied verbatim from the real committed
# files (including their inconsistent header whitespace, e.g. " A4 " vs
# "A5 ") since Publish's verification step requires an exact match.
BODEN_PRODUCT_HEADER = [
    "floortype", "producttype", "productvariant", "Layer thickness", "Density",
    "declared unit", "Scenario 1", "Scenario 2", "Scenario 3",
]
BODEN_IMPACTS_HEADER = [
    "floortype", "producttype", "productvariant",
    "A1-A3", " A4 ", "A5 ",
    "C1 ", "C1/1 ", "C1/2",
    "C2 ", "C2/1 ", "C2/2",
    "C3 ", "C3/1 ", "C3/2",
    "C4 ", "C4/1", "C4/2",
    " D ", "D/1", "D/2",
    "(A1-C4)", "(A1-C4)/1", "(A1-C4)/2",
]
BODEN_EPD_HEADER = ["producttype", "", "epd ", "Issue date", "Valid to ", "image"]
BODEN_PDF_MAP_HEADER = ["floortype", "producttype", "productvariant", "pdf"]

# module_code -> (position-1 column, position-2 column, position-3 column or
# None). A1-A3/A4/A5 have no /1 /2 suffixed column at all in Boden's file -
# they're scenario-independent, stored under scenario position 1 (which
# always exists for a published type) and read back from there only.
_BODEN_IMPACT_COLUMNS = {
    "A1-A3": ("A1-A3", None, None),
    "A4": (" A4 ", None, None),
    "A5": ("A5 ", None, None),
    "C1": ("C1 ", "C1/1 ", "C1/2"),
    "C2": ("C2 ", "C2/1 ", "C2/2"),
    "C3": ("C3 ", "C3/1 ", "C3/2"),
    "C4": ("C4 ", "C4/1", "C4/2"),
    "D": (" D ", "D/1", "D/2"),
}


def _boden_publish_set(module_id: str):
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug, image_asset_id FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        def asset_filename(asset_id):
            if not asset_id:
                return ""
            row = conn.execute("SELECT filename FROM media_assets WHERE id = ?", (asset_id,)).fetchone()
            return row["filename"] if row else ""

        product_rows, impacts_rows, epd_rows, pdf_map_rows = [], [], [], []
        # scenario_info.csv/module_info.csv are producttype-scoped (no
        # variant column - boden/script.js's getScenarioInfo()/getModuleInfo()
        # match by producttype alone, same as findEpdRecord()), but multiple
        # variant-rows share a producttype and each carries its own copy of
        # this content (written by the same fan-out at import time - see
        # migrate_boden.py). Keyed by (type_slug, position)/(type_slug,
        # module_code) so publish emits exactly one row per producttype,
        # not one per variant.
        scenario_info_seen = {lang: {} for lang in LANGUAGES}
        module_info_seen = {lang: {} for lang in LANGUAGES}

        for fam in families:
            family_image = asset_filename(fam["image_asset_id"])  # image_convention='family' for Boden

            types = conn.execute(
                """SELECT * FROM product_types
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for pt in types:
                scenarios = conn.execute(
                    """SELECT * FROM scenarios
                       WHERE product_type_id = ? AND status = 'published' ORDER BY position""",
                    (pt["id"],),
                ).fetchall()
                by_position = {s["position"]: s for s in scenarios}

                def impacts_for(position):
                    s = by_position.get(position)
                    if not s:
                        return {}
                    rows = conn.execute(
                        "SELECT module_code, value FROM impact_records WHERE scenario_id = ?",
                        (s["id"],),
                    ).fetchall()
                    return {r["module_code"]: r["value"] for r in rows}

                impacts_by_position = {pos: impacts_for(pos) for pos in (1, 2, 3)}

                product_rows.append([
                    fam["slug"], pt["slug"], pt["variant"],
                    _fmt_number(pt["layer_thickness"]), _fmt_number(pt["density"]),
                    pt["declared_unit"],
                    by_position[1]["name"] if 1 in by_position else "",
                    by_position[2]["name"] if 2 in by_position else "",
                    by_position[3]["name"] if 3 in by_position else "",
                ])

                impacts_row = [fam["slug"], pt["slug"], pt["variant"]]
                totals = {1: [], 2: [], 3: []}
                for code in EN15804_MODULES:
                    base_col, pos2_col, pos3_col = _BODEN_IMPACT_COLUMNS[code]
                    value1 = impacts_by_position[1].get(code)
                    impacts_row.append(_fmt_number(value1))
                    if pos2_col is None and pos3_col is None:
                        # Fixed module (A1-A3/A4/A5): no suffixed column of
                        # its own, but it still contributes to every
                        # position's (A1-C4) total, not only position 1's -
                        # missing this was the original bug (totals[2]/[3]
                        # came out short by exactly A1-A3+A4+A5).
                        if code != "D":
                            for pos in (1, 2, 3):
                                totals[pos].append(value1)
                        continue
                    if code != "D":
                        totals[1].append(value1)
                    if pos2_col is not None:
                        value2 = impacts_by_position[2].get(code)
                        impacts_row.append(_fmt_number(value2))
                        if code != "D":
                            totals[2].append(value2)
                    if pos3_col is not None:
                        value3 = impacts_by_position[3].get(code)
                        impacts_row.append(_fmt_number(value3))
                        if code != "D":
                            totals[3].append(value3)
                for pos in (1, 2, 3):
                    if pos not in by_position or any(v is None for v in totals[pos]):
                        impacts_row.append("")
                    else:
                        # round() clears binary float summation noise (e.g.
                        # 5.139000000000005) that _fmt_number()'s repr()
                        # would otherwise print raw - 6dp is far finer than
                        # the source data's own precision (3 sig figs).
                        impacts_row.append(_fmt_number(round(sum(totals[pos]), 6)))
                impacts_rows.append(impacts_row)

                epd_row = conn.execute(
                    """SELECT ed.issue_date, ed.valid_to_date, ma.filename
                       FROM epd_product_links epl
                       JOIN epd_documents ed ON ed.id = epl.epd_document_id
                       JOIN media_assets ma ON ma.id = ed.media_asset_id
                       WHERE epl.product_type_id = ? LIMIT 1""",
                    (pt["id"],),
                ).fetchone()
                epd_rows.append([
                    pt["slug"], pt["variant"],
                    epd_row["filename"] if epd_row else "",
                    epd_row["issue_date"] if epd_row else "",
                    epd_row["valid_to_date"] if epd_row else "",
                    family_image,
                ])

                pdf_map_rows.append([
                    fam["slug"], pt["slug"], pt["variant"],
                    asset_filename(pt["lca_report_asset_id"]),
                ])

                for s in scenarios:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT name, description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                            (s["id"], lang),
                        ).fetchone()
                        if i18n and (i18n["name"] or i18n["description"]):
                            display_name = i18n["name"] or s["name"]
                            description = i18n["description"] or ""
                            key = (pt["slug"], s["position"])
                            if key not in scenario_info_seen[lang]:
                                scenario_info_seen[lang][key] = [pt["slug"], str(s["position"]), display_name, description]

                mod_descs = conn.execute(
                    "SELECT * FROM module_descriptions WHERE product_type_id = ? ORDER BY id",
                    (pt["id"],),
                ).fetchall()
                for md in mod_descs:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
                            (md["id"], lang),
                        ).fetchone()
                        if not i18n:
                            continue
                        key = (pt["slug"], md["module_code"])
                        if key not in module_info_seen[lang]:
                            module_info_seen[lang][key] = [
                                pt["slug"], md["module_code"],
                                i18n["general"] or "", i18n["a1"] or "", i18n["a2"] or "", i18n["a3"] or "",
                                i18n["s1"] or "", i18n["s2"] or "", i18n["s3"] or "",
                            ]

        scenario_info_rows = {lang: list(scenario_info_seen[lang].values()) for lang in LANGUAGES}
        module_info_rows = {lang: list(module_info_seen[lang].values()) for lang in LANGUAGES}

        files = {
            "product.csv": (BODEN_PRODUCT_HEADER, product_rows),
            "epd.csv": (BODEN_EPD_HEADER, epd_rows),
            "impacts.csv": (BODEN_IMPACTS_HEADER, impacts_rows),
            "pdf_map.csv": (BODEN_PDF_MAP_HEADER, pdf_map_rows),
            "scenario_info_en.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["en"]),
            "scenario_info_de.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["de"]),
            "module_info_en.csv": (MODULE_INFO_HEADER, module_info_rows["en"]),
            "module_info_de.csv": (MODULE_INFO_HEADER, module_info_rows["de"]),
        }
        summary = (
            f"{len(product_rows)} product variant(s), "
            f"{len(scenario_info_rows['en'])} scenario description(s) (EN)"
            + (f" / {len(scenario_info_rows['de'])} (DE)" if scenario_info_rows['de'] else "")
            + f", {len(module_info_rows['en'])} module description(s) (EN)"
            + (f" / {len(module_info_rows['de'])} (DE)" if module_info_rows['de'] else "")
        )
        return files, summary
    finally:
        conn.close()


BODEN_CSV_NAMES = (
    "product.csv", "epd.csv", "impacts.csv", "pdf_map.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)


# Ceiling's native shape is much closer to Clean Room's than Boden's -
# filename.csv/scenario_info_<lang>.csv/module_info_<lang>.csv are byte-
# identical headers to Clean Room's (see CEILING_CSV_NAMES below reusing
# FILENAME_HEADER/SCENARIO_INFO_HEADER/MODULE_INFO_HEADER directly). The
# real differences: (1) 3-level product identity (family/type/Gewicht, not
# family/type - Gewicht is both the display weight AND the row-discriminating
# key, e.g. "LMD-B 100" has 4 distinct Gewicht rows), matched via
# product_types.variant same as Boden; (2) products.csv has no Scenario
# 1/2/image columns at all - scenario names/images are not products.csv's
# concern here; (3) only A1-A3/A4/A5/C1 are truly scenario-independent -
# unlike Boden, C1 does NOT vary by scenario for Ceiling either (no "C1/1"
# column), only C2/C3/C4/D do; (4) always exactly 2 scenarios (Ceiling's
# script.js hardcodes the Recycling/Reuse fallback, matching the position
# 1/2 convention already used for scenario_info.csv); (5) images are a pure
# frontend naming convention (`${family}.png`), never a CSV/DB concern.
CEILING_PRODUCTS_HEADER = [
    "Produktfamilie", "Produkttyp", "Gewicht",
    "A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D",
    "C2/1", "C3/1", "C4/1", "D/1",
]
CEILING_FIXED_MODULES = ("A1-A3", "A4", "A5", "C1")
CEILING_SCENARIO_MODULES = ("C2", "C3", "C4", "D")


def _ceiling_publish_set(module_id: str):
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        product_rows, filename_rows, epd_rows = [], [], []
        scenario_info_seen = {lang: {} for lang in LANGUAGES}
        module_info_seen = {lang: {} for lang in LANGUAGES}

        for fam in families:
            types = conn.execute(
                """SELECT * FROM product_types
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for pt in types:
                gewicht_text = gewicht.format(pt["weight_value"], pt["weight_display"], pt["weight_unit"], pt["dimension_note"])

                scenarios = conn.execute(
                    """SELECT * FROM scenarios
                       WHERE product_type_id = ? AND status = 'published' ORDER BY position""",
                    (pt["id"],),
                ).fetchall()
                by_position = {s["position"]: s for s in scenarios}

                def impacts_for(position):
                    s = by_position.get(position)
                    if not s:
                        return {}
                    rows = conn.execute(
                        "SELECT module_code, value FROM impact_records WHERE scenario_id = ?",
                        (s["id"],),
                    ).fetchall()
                    return {r["module_code"]: r["value"] for r in rows}

                s1_impacts = impacts_for(1)
                s2_impacts = impacts_for(2)

                row = [fam["slug"], pt["slug"], gewicht_text]
                row += [_fmt_number(s1_impacts.get(m)) for m in CEILING_FIXED_MODULES]
                row += [_fmt_number(s1_impacts.get(m)) for m in CEILING_SCENARIO_MODULES]
                row += [_fmt_number(s2_impacts.get(m)) for m in CEILING_SCENARIO_MODULES]
                product_rows.append(row)

                epd_file, epd_issue, epd_valid = _epd_metadata(conn, pt["id"])
                filename_rows.append([fam["slug"], pt["slug"], gewicht_text, epd_file])
                epd_rows.append([fam["slug"], pt["slug"], gewicht_text, epd_file, epd_issue, epd_valid])

                # scenario_info/module_info are producttype-scoped (no
                # Gewicht column) - many Gewicht-variant rows share one
                # producttype, so dedupe to one row per (producttype,
                # position)/(producttype, module_code), same as Boden.
                for s in scenarios:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT name, description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                            (s["id"], lang),
                        ).fetchone()
                        if i18n and (i18n["name"] or i18n["description"]):
                            display_name = i18n["name"] or s["name"]
                            description = i18n["description"] or ""
                            key = (pt["slug"], s["position"])
                            if key not in scenario_info_seen[lang]:
                                scenario_info_seen[lang][key] = [pt["slug"], str(s["position"]), display_name, description]

                mod_descs = conn.execute(
                    "SELECT * FROM module_descriptions WHERE product_type_id = ? ORDER BY id",
                    (pt["id"],),
                ).fetchall()
                for md in mod_descs:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
                            (md["id"], lang),
                        ).fetchone()
                        if not i18n:
                            continue
                        key = (pt["slug"], md["module_code"])
                        if key not in module_info_seen[lang]:
                            module_info_seen[lang][key] = [
                                pt["slug"], md["module_code"],
                                i18n["general"] or "", i18n["a1"] or "", i18n["a2"] or "", i18n["a3"] or "",
                                i18n["s1"] or "", i18n["s2"] or "", i18n["s3"] or "",
                            ]

        scenario_info_rows = {lang: list(scenario_info_seen[lang].values()) for lang in LANGUAGES}
        module_info_rows = {lang: list(module_info_seen[lang].values()) for lang in LANGUAGES}

        files = {
            "products.csv": (CEILING_PRODUCTS_HEADER, product_rows),
            "filename.csv": (FILENAME_HEADER, filename_rows),
            "epd.csv": (CEILING_EPD_HEADER, epd_rows),
            "scenario_info_en.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["en"]),
            "scenario_info_de.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["de"]),
            "module_info_en.csv": (MODULE_INFO_HEADER, module_info_rows["en"]),
            "module_info_de.csv": (MODULE_INFO_HEADER, module_info_rows["de"]),
        }
        summary = (
            f"{len(product_rows)} product variant(s), "
            f"{len(scenario_info_rows['en'])} scenario description(s) (EN)"
            + (f" / {len(scenario_info_rows['de'])} (DE)" if scenario_info_rows['de'] else "")
            + f", {len(module_info_rows['en'])} module description(s) (EN)"
            + (f" / {len(module_info_rows['de'])} (DE)" if module_info_rows['de'] else "")
        )
        return files, summary
    finally:
        conn.close()


CEILING_CSV_NAMES = (
    "products.csv", "filename.csv", "epd.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)


# Wall's identity is 2-level (type=family, product=type - genuinely no
# 3rd dimension, unlike Boden/Ceiling), matching Clean Room, but its impact
# columns are Boden's exact shape (A1-A3/A4/A5 fixed, C1/C2/C3/C4/D vary by
# up to 3 scenario positions) split across two files: types.csv (identity +
# scenario names + Grammage/dU/Layer-thickness + the "lca" per-product
# report PDF + per-type "image") and results.csv (impacts only, keyed by
# "product" alone - unambiguous, no family collision in the real data).
# pdf_map.csv holds the real EPD PDF (shared across several products, e.g.
# one EPD for 6 different Glass-partition-wall products) - the same dual-
# PDF-kind split as Boden's epd.csv/pdf_map.csv, just with the two files'
# roles swapped in naming (see db.MODULES_SEED's wall row fix above).
WALL_TYPES_HEADER = [
    "type", "product", "Scenario 1", "Scenario 2", "Scenario 3", "lca",
    "Grammage  (kg/m2)", "dU (m2)", "Layer thickness (mm) ", "image",
]
WALL_RESULTS_HEADER = [
    "product",
    "A1-A3", " A4 ", "A5 ",
    "C1 ", "C1/1 ", "C1/2",
    "C2 ", "C2/1 ", "C2/2",
    "C3 ", "C3/1 ", "C3/2",
    "C4 ", "C4/1", "C4/2",
    " D ", "D/1", "D/2",
    "(A1-C4)", "(A1-C4)/1", "(A1-C4)/2",
]
WALL_PDF_MAP_HEADER = ["product", "epd"]
_WALL_IMPACT_COLUMNS = _BODEN_IMPACT_COLUMNS  # identical shape/split


def _wall_publish_set(module_id: str):
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        def asset_filename(asset_id):
            if not asset_id:
                return ""
            row = conn.execute("SELECT filename FROM media_assets WHERE id = ?", (asset_id,)).fetchone()
            return row["filename"] if row else ""

        types_rows, results_rows, pdf_map_rows, epd_rows = [], [], [], []
        scenario_info_rows = {lang: [] for lang in LANGUAGES}
        module_info_rows = {lang: [] for lang in LANGUAGES}

        for fam in families:
            types = conn.execute(
                """SELECT * FROM product_types
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for pt in types:
                scenarios = conn.execute(
                    """SELECT * FROM scenarios
                       WHERE product_type_id = ? AND status = 'published' ORDER BY position""",
                    (pt["id"],),
                ).fetchall()
                by_position = {s["position"]: s for s in scenarios}

                def impacts_for(position):
                    s = by_position.get(position)
                    if not s:
                        return {}
                    rows = conn.execute(
                        "SELECT module_code, value FROM impact_records WHERE scenario_id = ?",
                        (s["id"],),
                    ).fetchall()
                    return {r["module_code"]: r["value"] for r in rows}

                impacts_by_position = {pos: impacts_for(pos) for pos in (1, 2, 3)}

                types_rows.append([
                    fam["slug"], pt["slug"],
                    by_position[1]["name"] if 1 in by_position else "",
                    by_position[2]["name"] if 2 in by_position else "",
                    by_position[3]["name"] if 3 in by_position else "",
                    asset_filename(pt["lca_report_asset_id"]),
                    _fmt_number(pt["density"]), pt["declared_unit"], _fmt_number(pt["layer_thickness"]),
                    asset_filename(pt["image_asset_id"]),
                ])

                results_row = [pt["slug"]]
                totals = {1: [], 2: [], 3: []}
                for code in EN15804_MODULES:
                    base_col, pos2_col, pos3_col = _WALL_IMPACT_COLUMNS[code]
                    value1 = impacts_by_position[1].get(code)
                    results_row.append(_fmt_number(value1))
                    if pos2_col is None and pos3_col is None:
                        if code != "D":
                            for pos in (1, 2, 3):
                                totals[pos].append(value1)
                        continue
                    if code != "D":
                        totals[1].append(value1)
                    if pos2_col is not None:
                        value2 = impacts_by_position[2].get(code)
                        results_row.append(_fmt_number(value2))
                        if code != "D":
                            totals[2].append(value2)
                    if pos3_col is not None:
                        value3 = impacts_by_position[3].get(code)
                        results_row.append(_fmt_number(value3))
                        if code != "D":
                            totals[3].append(value3)
                for pos in (1, 2, 3):
                    if pos not in by_position or any(v is None for v in totals[pos]):
                        results_row.append("")
                    else:
                        results_row.append(_fmt_number(round(sum(totals[pos]), 6)))
                results_rows.append(results_row)

                epd_row = conn.execute(
                    """SELECT ma.filename FROM epd_product_links epl
                       JOIN epd_documents ed ON ed.id = epl.epd_document_id
                       JOIN media_assets ma ON ma.id = ed.media_asset_id
                       WHERE epl.product_type_id = ? LIMIT 1""",
                    (pt["id"],),
                ).fetchone()
                if epd_row:
                    pdf_map_rows.append([pt["slug"], epd_row["filename"]])
                    epd_file, epd_issue, epd_valid = _epd_metadata(conn, pt["id"])
                    epd_rows.append([pt["slug"], epd_file, epd_issue, epd_valid])

                for s in scenarios:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT name, description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                            (s["id"], lang),
                        ).fetchone()
                        if i18n and (i18n["name"] or i18n["description"]):
                            display_name = i18n["name"] or s["name"]
                            description = i18n["description"] or ""
                            scenario_info_rows[lang].append([pt["slug"], str(s["position"]), display_name, description])

                mod_descs = conn.execute(
                    "SELECT * FROM module_descriptions WHERE product_type_id = ? ORDER BY id",
                    (pt["id"],),
                ).fetchall()
                for md in mod_descs:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
                            (md["id"], lang),
                        ).fetchone()
                        if not i18n:
                            continue
                        module_info_rows[lang].append([
                            pt["slug"], md["module_code"],
                            i18n["general"] or "", i18n["a1"] or "", i18n["a2"] or "", i18n["a3"] or "",
                            i18n["s1"] or "", i18n["s2"] or "", i18n["s3"] or "",
                        ])

        files = {
            "types.csv": (WALL_TYPES_HEADER, types_rows),
            "results.csv": (WALL_RESULTS_HEADER, results_rows),
            "pdf_map.csv": (WALL_PDF_MAP_HEADER, pdf_map_rows),
            "epd.csv": (WALL_EPD_HEADER, epd_rows),
            "scenario_info_en.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["en"]),
            "scenario_info_de.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["de"]),
            "module_info_en.csv": (MODULE_INFO_HEADER, module_info_rows["en"]),
            "module_info_de.csv": (MODULE_INFO_HEADER, module_info_rows["de"]),
        }
        summary = (
            f"{len(types_rows)} product(s), "
            f"{len(scenario_info_rows['en'])} scenario description(s) (EN)"
            + (f" / {len(scenario_info_rows['de'])} (DE)" if scenario_info_rows['de'] else "")
            + f", {len(module_info_rows['en'])} module description(s) (EN)"
            + (f" / {len(module_info_rows['de'])} (DE)" if module_info_rows['de'] else "")
        )
        return files, summary
    finally:
        conn.close()


WALL_CSV_NAMES = (
    "types.csv", "results.csv", "pdf_map.csv", "epd.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)


# Stutzen is architecturally different from every other module:
# data_source_type='modeled', not 'declared' - there is no impacts/results
# CSV at all. EN15804 values are computed CLIENT-SIDE at runtime from
# typesTable.csv's own "Wt of installation kit (kg)" column via a weight-
# based linear formula (stutzen/pedestal-engine.js's calculate()) - the
# published CSV only needs to carry the weight itself, same as the live
# source file already does. Nothing for publish.py to compute: no
# impact_records are stored or read for stutzen's scenarios at all, so
# editing weight through the admin UI can never leave a stale impact
# number behind (the whole point of 'modeled' vs 'declared' - there's
# no derived number to go stale). EPD and product image are both
# hardcoded global constants in script.js (COMMON_EPD_FILE/
# COMMON_IMAGE_FILE), not per-product - no CSV column, no DB modeling
# needed for either.
STUTZEN_TYPES_HEADER = ["classification", "Pedestal type", "Variant", "Wt of installation kit (kg)", "pdf"]


def _stutzen_publish_set(module_id: str):
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        def asset_filename(asset_id):
            if not asset_id:
                return ""
            row = conn.execute("SELECT filename FROM media_assets WHERE id = ?", (asset_id,)).fetchone()
            return row["filename"] if row else ""

        types_rows = []
        scenario_info_seen = {lang: {} for lang in LANGUAGES}
        module_info_seen = {lang: {} for lang in LANGUAGES}

        for fam in families:
            types = conn.execute(
                """SELECT * FROM product_types
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for pt in types:
                types_rows.append([
                    fam["slug"], pt["slug"], pt["variant"],
                    _fmt_number(pt["weight_value"]),
                    asset_filename(pt["lca_report_asset_id"]),
                ])

                scenario = conn.execute(
                    """SELECT * FROM scenarios
                       WHERE product_type_id = ? AND position = 1 AND status = 'published'""",
                    (pt["id"],),
                ).fetchone()
                if not scenario:
                    continue

                for lang in LANGUAGES:
                    i18n = conn.execute(
                        "SELECT name, description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                        (scenario["id"], lang),
                    ).fetchone()
                    # "ALL" sentinel, not pt["slug"] - stutzen/script.js's
                    # getScenarioInfoRow() hardcodes producttype === "all"
                    # literally, matching regardless of which pedestal is
                    # selected. Every product_type shares one narrative
                    # source, so this key collapses all 100 variants to a
                    # single emitted row instead of fanning out.
                    if i18n and (i18n["name"] or i18n["description"]):
                        display_name = i18n["name"] or scenario["name"]
                        description = i18n["description"] or ""
                        key = "ALL"
                        if key not in scenario_info_seen[lang]:
                            scenario_info_seen[lang][key] = ["ALL", "1", display_name, description]

                mod_descs = conn.execute(
                    "SELECT * FROM module_descriptions WHERE product_type_id = ? ORDER BY id",
                    (pt["id"],),
                ).fetchall()
                for md in mod_descs:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
                            (md["id"], lang),
                        ).fetchone()
                        if not i18n:
                            continue
                        # Same "ALL" sentinel reasoning - getModuleInfo()/
                        # getModuleScenarioDesc() match by module code
                        # alone, no producttype check at all.
                        key = md["module_code"]
                        if key not in module_info_seen[lang]:
                            module_info_seen[lang][key] = [
                                "ALL", md["module_code"],
                                i18n["general"] or "", i18n["a1"] or "", i18n["a2"] or "", i18n["a3"] or "",
                                i18n["s1"] or "", i18n["s2"] or "", i18n["s3"] or "",
                            ]

        scenario_info_rows = {lang: list(scenario_info_seen[lang].values()) for lang in LANGUAGES}
        module_info_rows = {lang: list(module_info_seen[lang].values()) for lang in LANGUAGES}

        files = {
            "typesTable.csv": (STUTZEN_TYPES_HEADER, types_rows),
            "scenario_info_en.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["en"]),
            "scenario_info_de.csv": (SCENARIO_INFO_HEADER, scenario_info_rows["de"]),
            "module_info_en.csv": (MODULE_INFO_HEADER, module_info_rows["en"]),
            "module_info_de.csv": (MODULE_INFO_HEADER, module_info_rows["de"]),
        }
        summary = (
            f"{len(types_rows)} pedestal variant(s), "
            f"{len(scenario_info_rows['en'])} scenario description(s) (EN)"
            + (f" / {len(scenario_info_rows['de'])} (DE)" if scenario_info_rows['de'] else "")
            + f", {len(module_info_rows['en'])} module description(s) (EN)"
            + (f" / {len(module_info_rows['de'])} (DE)" if module_info_rows['de'] else "")
        )
        return files, summary
    finally:
        conn.close()


STUTZEN_CSV_NAMES = (
    "typesTable.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)


# Competitor is publish-only for now (see the module rollout notes - no
# CRUD/UI, plain pass-through columns on competitor_products instead of
# the media_assets/scenarios machinery every other module uses). A single
# shared cross-module comparison dataset, not owned by one product
# catalog: "division" is the family (Floor Panels/Floor Pedestals/Metal
# Ceilings/Partition Wall Systems, corresponding to Boden/Stutzen/Ceiling/
# Wall respectively), "competitor" is the brand. Same Boden-shaped impact
# columns (A1-A3/A4/A5 fixed, C1/C2/C3/C4/D vary by up to 3 positions),
# split the same way: competitor_product.csv (identity + scenario names +
# Layer thickness/Density/declared unit) and floor_comparison_impacts.csv
# (impacts only, plus a "No of scenarios" column absent everywhere else -
# a simple count of populated Scenario N names).
COMPETITOR_PRODUCT_HEADER = [
    "division", "product_family", "competitor", "productvariant_comparable",
    "Layer thickness", "Density", "declared unit",
    "Scenario 1", "Scenario 2", "Scenario 3",
]
COMPETITOR_IMPACTS_HEADER = [
    "division", "product_family", "producttype_comparable", "productvariant_comparable",
    "Scenario 1", "Scenario 2", "Scenario 3", "No of scenarios",
    "A1-A3", " A4 ", "A5 ",
    "C1 ", "C1/1 ", "C1/2",
    "C2 ", "C2/1 ", "C2/2",
    "C3 ", "C3/1 ", "C3/2",
    "C4 ", "C4/1", "C4/2",
    " D ", "D/1", "D/2",
    "(A1-C4)", "(A1-C4)/1", "(A1-C4)/2",
]
COMPETITOR_EPD_HEADER = ["division", "product_family", "competitor", "epd", "Issue date", "Valid to", "image"]
COMPETITOR_PDF_MAP_HEADER = ["division", "product_family", "competitor", "productvariant_comparable", "pdf"]
_COMPETITOR_IMPACT_COLUMNS = _BODEN_IMPACT_COLUMNS  # identical shape/split


def _competitor_publish_set(module_id: str):
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        product_rows, impacts_rows, pdf_map_rows = [], [], []
        # competitor_epd.csv is scoped per (division, product_family,
        # competitor) brand-group, not per individual product - 25 real
        # rows cover 29 products (several variants share one EPD) -
        # dedupe by that key instead of emitting once per product.
        epd_seen = {}

        for fam in families:
            products = conn.execute(
                """SELECT * FROM competitor_products
                   WHERE family_id = ? AND status = 'published' ORDER BY id""",
                (fam["id"],),
            ).fetchall()

            for cp in products:
                scenario_names = [cp["scenario_1_name"], cp["scenario_2_name"], cp["scenario_3_name"]]
                product_rows.append([
                    fam["slug"], cp["product_family"], cp["competitor_brand"], cp["product_name"],
                    _fmt_number(cp["layer_thickness"]), _fmt_number(cp["density"]), cp["declared_unit"],
                    scenario_names[0] or "", scenario_names[1] or "", scenario_names[2] or "",
                ])

                impacts_by_position = {}
                for pos in (1, 2, 3):
                    rows = conn.execute(
                        "SELECT module_code, value FROM competitor_impact_records WHERE competitor_product_id = ? AND scenario_position = ?",
                        (cp["id"], pos),
                    ).fetchall()
                    impacts_by_position[pos] = {r["module_code"]: r["value"] for r in rows}

                impacts_row = [fam["slug"], cp["product_family"], cp["competitor_brand"], cp["product_name"]]
                impacts_row += [scenario_names[0] or "", scenario_names[1] or "", scenario_names[2] or ""]
                impacts_row.append(str(sum(1 for n in scenario_names if n)))
                for code in EN15804_MODULES:
                    base_col, pos2_col, pos3_col = _COMPETITOR_IMPACT_COLUMNS[code]
                    impacts_row.append(_fmt_number(impacts_by_position[1].get(code)))
                    if pos2_col is None and pos3_col is None:
                        continue
                    if pos2_col is not None:
                        impacts_row.append(_fmt_number(impacts_by_position[2].get(code)))
                    if pos3_col is not None:
                        impacts_row.append(_fmt_number(impacts_by_position[3].get(code)))
                # (A1-C4) stored verbatim from the source, not re-derived -
                # see db.py's a1c4_total_1/2/3 comment for why.
                a1c4_totals = [cp["a1c4_total_1"], cp["a1c4_total_2"], cp["a1c4_total_3"]]
                for pos in (1, 2, 3):
                    if not scenario_names[pos - 1]:
                        impacts_row.append("")
                    else:
                        impacts_row.append(_fmt_number(a1c4_totals[pos - 1]))
                impacts_rows.append(impacts_row)

                if cp["epd_pdf_filename"]:
                    epd_key = (fam["slug"], cp["product_family"], cp["competitor_brand"])
                    if epd_key not in epd_seen:
                        epd_seen[epd_key] = [
                            fam["slug"], cp["product_family"], cp["competitor_brand"],
                            cp["epd_pdf_filename"], cp["epd_issue_date"] or "", cp["epd_valid_to"] or "",
                            cp["image_filename"] or "",
                        ]
                if cp["lca_report_filename"]:
                    pdf_map_rows.append([
                        fam["slug"], cp["product_family"], cp["competitor_brand"], cp["product_name"],
                        cp["lca_report_filename"],
                    ])

        files = {
            "competitor_product.csv": (COMPETITOR_PRODUCT_HEADER, product_rows),
            "floor_comparison_impacts.csv": (COMPETITOR_IMPACTS_HEADER, impacts_rows),
            "competitor_epd.csv": (COMPETITOR_EPD_HEADER, list(epd_seen.values())),
            "competitor_pdf_map.csv": (COMPETITOR_PDF_MAP_HEADER, pdf_map_rows),
        }
        summary = f"{len(product_rows)} competitor product(s) across {len(families)} division(s)"
        return files, summary
    finally:
        conn.close()


COMPETITOR_CSV_NAMES = (
    "competitor_product.csv", "floor_comparison_impacts.csv",
    "competitor_epd.csv", "competitor_pdf_map.csv",
)


MODULE_FILE_BUILDERS = {
    "clean-room": _clean_room_publish_set,
    "boden": _boden_publish_set,
    "ceiling": _ceiling_publish_set,
    "wall": _wall_publish_set,
    "stutzen": _stutzen_publish_set,
    "competitor": _competitor_publish_set,
}

# module_id -> the filenames that module's builder produces, so routes that
# need to validate/whitelist a requested CSV filename (Preview, CSV Manager
# view/download) can do so without hardcoding Clean Room's names.
MODULE_CSV_NAMES = {
    "clean-room": GENERATED_CSV_NAMES,
    "boden": BODEN_CSV_NAMES,
    "ceiling": CEILING_CSV_NAMES,
    "wall": WALL_CSV_NAMES,
    "stutzen": STUTZEN_CSV_NAMES,
    "competitor": COMPETITOR_CSV_NAMES,
}


def csv_names_for_module(module_id: str) -> tuple:
    return MODULE_CSV_NAMES.get(module_id, ())


def _builder_for(module_id: str):
    builder = MODULE_FILE_BUILDERS.get(module_id)
    if not builder:
        raise ValueError(f"No publish builder registered for module '{module_id}' yet.")
    return builder


class PublishVerificationError(Exception):
    """Raised when a freshly-staged CSV, read back and parsed, doesn't
    exactly match the in-memory data it was generated from. The write+
    read round trip must be lossless (catches encoding bugs, csv-writer/
    reader mismatches, a truncated or half-written file) or Publish must
    fail loudly instead of ever letting clean-room/ end up silently wrong."""


def _read_csv_raw(path: Path) -> tuple[list[str], list[list[str]]]:
    """Same shape build_module_data() produces before writing: (header,
    rows), all cells as plain strings. Used by verification and by the
    CSV Manager's view/staged-view endpoints (server.py)."""
    with path.open(encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))
    return (rows[0] if rows else [], rows[1:])


def _verify_staged_files(staging_dir: Path, files: dict) -> None:
    """Reads back every file just written to the staging directory and
    compares it, cell for cell, against `files` - the exact in-memory
    structure the module's builder produced moments earlier in this same
    call. Compared against that in-memory snapshot rather than a second
    live SQLite query: admin.db is read through short-lived, unshared
    connections (no transaction spans a whole publish call), so a second
    read could race a concurrent edit and would verify "does the file
    match SQLite *right now*" rather than "did the write survive intact,"
    which is the actual failure class this check exists to catch."""
    for filename, (expected_header, expected_rows) in files.items():
        path = staging_dir / filename
        if not path.is_file():
            raise PublishVerificationError(f"{filename}: was not written to the staging directory.")
        actual_header, actual_rows = _read_csv_raw(path)
        if actual_header != expected_header:
            raise PublishVerificationError(
                f"{filename}: header mismatch after write - expected {expected_header}, got {actual_header}."
            )
        if actual_rows != expected_rows:
            raise PublishVerificationError(
                f"{filename}: {len(actual_rows)} row(s) read back vs {len(expected_rows)} expected - "
                f"file content does not match the data generated from admin.db."
            )


def stage_module(module_id: str) -> Path:
    """Schreibt die generierten CSVs in ein Staging-Verzeichnis statt in die
    echten Modul-CSVs - fuer die Preview-Route (Pass H). Beruehrt weder die
    echten Dateien noch die revisions-Tabelle: Staging ist kein
    Publish-Ereignis."""
    if not _get_module(module_id):
        raise ValueError(f"Unknown module: {module_id}")
    files, _summary = _builder_for(module_id)(module_id)
    out_dir = PREVIEW_ROOT / module_id
    _write_csv_files(files, out_dir)
    return out_dir


def publish_module(module_id: str, published_by: str) -> dict:
    """Synchronizes the module's real output directory to admin.db's
    current state - see the module docstring for the full
    stage/verify/promote/record sequence. Raises PublishVerificationError
    (leaving the real directory and revisions untouched) if the staged
    files don't reproduce the data they were generated from."""
    module = _get_module(module_id)
    if not module:
        raise ValueError(f"Unknown module: {module_id}")

    files, summary = _builder_for(module_id)(module_id)

    staging_dir = PUBLISH_STAGING_ROOT / module_id
    _write_csv_files(files, staging_dir)  # same generator stage_module() (Preview) uses
    _verify_staged_files(staging_dir, files)  # read back + compare BEFORE the real dir is touched

    real_dir = ROOT / module["output_path"]
    real_dir.mkdir(parents=True, exist_ok=True)
    for filename in files:
        os.replace(staging_dir / filename, real_dir / filename)  # atomic rename, one file at a time

    conn = db.get_connection()
    try:
        conn.execute(
            """INSERT INTO revisions (module_id, published_by, published_at, summary, snapshot_path)
               VALUES (?, ?, ?, ?, ?)""",
            (module_id, published_by, db._now_iso(), summary, str(real_dir)),
        )
        conn.commit()
    finally:
        conn.close()

    return {"module_id": module_id, "summary": summary, "files": list(files)}


# ════════════════════════════════════════════════════════════════════
# ARIA MODULE MANIFEST
# ════════════════════════════════════════════════════════════════════
#
# platform/services/compass-knowledge.js (ARIA's retrieval layer) used to carry
# a literal registry of the seven modules: their directories, file names,
# identity columns and impact-column conventions. Adding a module therefore
# meant editing ARIA, even though every fact it serves already comes from the
# published CSVs.
#
# The manifest moves that registration here, next to the builders that create
# those very files, and ARIA reads it at runtime. It describes STRUCTURE ONLY -
# where a module's files are and which columns carry identity. It contains no
# product, family, scenario or impact data: ARIA still reads all of that from
# the CSVs, so there is no second catalogue to keep in sync.
#
# "impactConvention" names a reader that lives in ARIA's code, because the four
# EN 15804 column layouts are genuinely different datasets, not a formatting
# choice - see the warnings in boden/floor-engine.js and ceiling/script.js
# against unifying them. The manifest selects one; it never merges them.
#
# Column matching is expressed as [source_column, target_column] pairs so a
# module whose two files name the same identity differently (competitor:
# "competitor" vs "producttype_comparable") needs no special case.
MANIFEST_PATH = ROOT / "platform" / "data" / "compass-manifest.json"

MODULE_MANIFEST = {
    "boden": {
        "label": {"en": "Floor Panels", "de": "Doppelböden"},
        "parser": "plain",
        "narrative": True,
        "impactConvention": "floor",
        "files": {"products": "product.csv", "impacts": "impacts.csv",
                  "epd": "epd.csv", "lca": "pdf_map.csv"},
        "identity": {"family": ["floortype"], "type": "producttype", "variant": "productvariant"},
        "specs": {"Layer thickness": "Layer thickness", "Density": "Density",
                  "Declared unit": "declared unit"},
        "scenarioNameColumns": ["Scenario 1", "Scenario 2", "Scenario 3"],
        "impacts": {"join": "file", "match": [["floortype", "floortype"],
                                              ["producttype", "producttype"],
                                              ["productvariant", "productvariant"]]},
        # epd.csv's second column has no header name but carries the variant.
        "epd": {"source": "file",
                "match": [["producttype", "producttype"], ["productvariant", ""]],
                "fallbackToFirstTypeRow": True,
                "columns": {"file": "epd", "issue": "Issue date",
                            "validTo": "Valid to", "image": "image"}},
        "lca": {"source": "file", "match": [["floortype", "floortype"],
                                            ["producttype", "producttype"],
                                            ["productvariant", "productvariant"]],
                "column": "pdf"},
    },
    "wall": {
        "label": {"en": "Partition Wall Systems", "de": "Trennwandsysteme"},
        "parser": "plain",
        "narrative": True,
        "impactConvention": "floor",
        "files": {"products": "types.csv", "impacts": "results.csv",
                  "epd": "pdf_map.csv", "epdMeta": "epd.csv"},
        "identity": {"family": ["type"], "type": "product", "variant": None},
        "specs": {"Grammage": "Grammage  (kg/m2)", "Declared unit": "dU (m2)",
                  "Layer thickness": "Layer thickness (mm)"},
        "scenarioNameColumns": ["Scenario 1", "Scenario 2", "Scenario 3"],
        "impacts": {"join": "file", "match": [["product", "product"]]},
        "epd": {"source": "file", "match": [["product", "product"]],
                "metaMatch": [["product", "product"]],
                "columns": {"file": "epd", "issue": "Issue date", "validTo": "Valid to"}},
        "lca": {"source": "product-row", "column": "lca"},
        "image": {"source": "product-row", "column": "image"},
    },
    "ceiling": {
        "label": {"en": "Metal Ceilings", "de": "Metalldecken"},
        "parser": "unique-headers",
        "narrative": True,
        "impactConvention": "ceiling",
        "files": {"products": "products.csv", "lca": "filename.csv", "epd": "epd.csv"},
        "identity": {"family": ["Produktfamilie"], "type": "Produkttyp", "variant": "Gewicht"},
        "specs": {"Weight": "Gewicht"},
        "scenarioNameColumns": None,
        # Every ceiling product has this same fixed pair - ceiling/script.js's
        # getAvailableScenarios() hardcodes it too. Structure must not depend on
        # whether the narrative file has been translated yet.
        "scenarioFallback": [{"position": 1, "name": "Recycling"},
                             {"position": 2, "name": "Reuse"}],
        "impacts": {"join": "same-row"},
        "epd": {"source": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                            ["Produkttyp", "Produkttyp"],
                                            ["Gewicht", "Gewicht"]],
                "columns": {"file": "epd", "issue": "Issue date", "validTo": "Valid to"}},
        "lca": {"source": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                            ["Produkttyp", "Produkttyp"],
                                            ["Gewicht", "Gewicht"]],
                "column": "lca-specific"},
    },
    "clean-room": {
        "label": {"en": "Clean Room", "de": "Reinraum"},
        "parser": "unique-headers",
        "narrative": True,
        "impactConvention": "clean-room",
        "files": {"products": "products.csv", "lca": "filename.csv", "epd": "epd.csv"},
        "identity": {"family": ["Produktfamilie"], "type": "Produkttyp", "variant": "Gewicht"},
        "specs": {"Weight": "Gewicht"},
        "scenarioNameColumns": ["Scenario 1", "Scenario 2"],
        "impacts": {"join": "same-row"},
        "epd": {"source": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                            ["Produkttyp", "Produkttyp"],
                                            ["Gewicht", "Gewicht"]],
                "columns": {"file": "epd", "issue": "Issue date", "validTo": "Valid to"}},
        "lca": {"source": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                            ["Produkttyp", "Produkttyp"],
                                            ["Gewicht", "Gewicht"]],
                "column": "lca-specific"},
        "image": {"source": "product-row", "column": "image"},
    },
    "stutzen": {
        "label": {"en": "Floor Pedestals", "de": "Bodenstützen"},
        "parser": "plain",
        "narrative": True,
        # data_source_type='modeled': there is no impacts CSV at all, values are
        # computed from the installation-kit weight by stutzen/pedestal-engine.js.
        "impactConvention": "modeled",
        "files": {"products": "typesTable.csv"},
        "identity": {"family": ["classification"], "type": "Pedestal type", "variant": "Variant"},
        "specs": {"Weight of installation kit": "Wt of installation kit (kg)"},
        "scenarioNameColumns": None,
        "scenarioFallback": [{"position": 1, "name": "95% Recycling · 5% landfilling"}],
        # Narrative rows are authored once for the whole module under "ALL".
        "narrativeKey": "ALL",
        "impacts": {"join": "same-row"},
        "lca": {"source": "product-row", "column": "pdf"},
    },
    "other": {
        "label": {"en": "Other Products", "de": "Weitere Produkte"},
        # impacts.csv repeats the headers "D" and "D/1"; the deduplicating
        # parser keeps the first (published) occurrence.
        "parser": "unique-headers",
        "narrative": True,
        "impactConvention": "floor",
        "files": {"products": "products.csv", "impacts": "impacts.csv",
                  "epd": "epd.csv", "lca": "filename.csv"},
        "identity": {"family": ["Produktfamilie"], "type": "Produkttyp", "variant": "Produktvariante"},
        "specs": {"Layer thickness": "Layer thickness", "Density": "Density",
                  "Dimensions": "Dimensions", "Declared unit": "declared unit"},
        "scenarioNameColumns": ["Scenario 1", "Scenario 2", "Scenario 3"],
        "impacts": {"join": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                              ["Produkttyp", "Produkttyp"],
                                              ["Produktvariante", "Produktvariante"]]},
        "epd": {"source": "file", "match": [["Produkttyp", "producttype"]],
                "columns": {"file": "epd", "issue": "Issue date", "validTo": "Valid to",
                            "image": "image", "declarationNumber": "declaration_number",
                            "declaredUnitBasis": "declared_unit_basis"}},
        "lca": {"source": "file", "match": [["Produktfamilie", "Produktfamilie"],
                                            ["Produkttyp", "Produkttyp"],
                                            ["Produktvariante", "Produktvariante"]],
                "column": "lca-specific"},
    },
    "competitor": {
        "label": {"en": "Competitor Comparison", "de": "Wettbewerbsvergleich"},
        "parser": "plain",
        # Competitor rows carry no per-scenario narrative content by design -
        # see platform/localization/csv-language.js, which excludes this module.
        "narrative": False,
        "impactConvention": "floor",
        "files": {"products": "competitor_product.csv",
                  "impacts": "floor_comparison_impacts.csv",
                  "epd": "competitor_epd.csv", "lca": "competitor_pdf_map.csv"},
        "identity": {"family": ["division", "product_family"], "familySeparator": " / ",
                     "type": "competitor", "variant": "productvariant_comparable"},
        "specs": {"Layer thickness": "Layer thickness", "Density": "Density",
                  "Declared unit": "declared unit"},
        "scenarioNameColumns": ["Scenario 1", "Scenario 2", "Scenario 3"],
        "impacts": {"join": "file", "match": [["division", "division"],
                                              ["product_family", "product_family"],
                                              ["competitor", "producttype_comparable"],
                                              ["productvariant_comparable", "productvariant_comparable"]]},
        "epd": {"source": "file", "match": [["division", "division"],
                                            ["product_family", "product_family"],
                                            ["competitor", "competitor"]],
                "columns": {"file": "epd", "issue": "Issue date", "validTo": "Valid to",
                            "image": "image"}},
        "lca": {"source": "file", "match": [["division", "division"],
                                            ["product_family", "product_family"],
                                            ["competitor", "competitor"],
                                            ["productvariant_comparable", "productvariant_comparable"]],
                "column": "pdf"},
    },
}


def build_manifest() -> dict:
    """Assemble the ARIA module manifest from admin.db's modules table (the
    authoritative module list and output paths) joined with the structural
    description above. Structure only - no product data."""
    conn = db.get_connection()
    try:
        rows = conn.execute("SELECT id, name, output_path FROM modules ORDER BY id").fetchall()
    finally:
        conn.close()

    modules = []
    for row in rows:
        spec = MODULE_MANIFEST.get(row["id"])
        if not spec:
            # A module row with no structural description cannot be served -
            # surfaced rather than silently skipped.
            modules.append({"id": row["id"], "path": "/" + row["output_path"],
                            "unsupported": "no entry in publish.MODULE_MANIFEST"})
            continue
        entry = {"id": row["id"], "path": "/" + row["output_path"]}
        entry.update(spec)
        entry.setdefault("label", {"en": row["name"], "de": row["name"]})
        modules.append(entry)

    return {
        "generatedBy": "co2-admin/backend/publish.py build_manifest()",
        "source": "admin.db modules table + publish.MODULE_MANIFEST",
        "note": "Structure only. Product, family, scenario and impact data stay in the published CSVs.",
        "impactConventions": ["floor", "ceiling", "clean-room", "modeled"],
        "modules": modules,
    }


def write_manifest() -> str:
    """Write the manifest to platform/data/compass-manifest.json."""
    manifest = build_manifest()
    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = MANIFEST_PATH.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, MANIFEST_PATH)
    return str(MANIFEST_PATH)


if __name__ == "__main__":  # python -m backend.publish -> regenerate the manifest
    print("manifest written:", write_manifest())
