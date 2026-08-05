"""
Publishing-Pipeline: admin.db -> die realen clean-room/*.csv-Dateien.
Nur Python-Standardbibliothek. Pivot von Long-Format (impact_records: eine
Zeile je Scenario x EN-15804-Modul) zurueck ins Wide-Format, das
clean-room/script.js tatsaechlich einliest - siehe Backend-Data-Model-
Dokument (§9) fuer die Begruendung des Long-Format-in-der-DB-Entscheids.

Schreibt atomar (temp-Datei + os.replace) - ein fehlgeschlagener Publish
laesst die zuletzt veroeffentlichten CSVs unveraendert.
"""
import csv
import os
from pathlib import Path

from . import db, gewicht

ROOT = Path(__file__).parent.parent.parent  # repo root
CLEAN_ROOM = ROOT / "clean-room"
PREVIEW_ROOT = Path(__file__).parent / "data" / "preview"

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
SCENARIO_INFO_HEADER = ["producttype", "scenario_name", "description"]
MODULE_INFO_HEADER = [
    "producttype", "module", "description_general",
    "description_a1", "description_a2", "description_a3",
    "description_s1", "description_s2", "description_s3",
]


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
    koennen, ohne echte Dateien anzufassen."""
    conn = db.get_connection()
    try:
        families = conn.execute(
            """SELECT id, slug FROM product_families
               WHERE module_id = ? AND status = 'published' ORDER BY id""",
            (module_id,),
        ).fetchall()

        products_rows, filename_rows = [], []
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
                epd_row = conn.execute(
                    """SELECT ma.filename FROM epd_product_links epl
                       JOIN epd_documents ed ON ed.id = epl.epd_document_id
                       JOIN media_assets ma ON ma.id = ed.media_asset_id
                       WHERE epl.product_type_id = ? LIMIT 1""",
                    (pt["id"],),
                ).fetchone()
                filename_rows.append([fam["slug"], pt["slug"], gewicht_text, epd_row["filename"] if epd_row else ""])

                for s in scenarios:
                    for lang in LANGUAGES:
                        i18n = conn.execute(
                            "SELECT description FROM scenario_i18n WHERE scenario_id = ? AND lang = ?",
                            (s["id"], lang),
                        ).fetchone()
                        if i18n and i18n["description"]:
                            scenario_info_rows[lang].append([pt["slug"], s["name"], i18n["description"]])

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


def _write_csv_files(data: dict, out_dir: Path) -> None:
    """products.csv/filename.csv stay language-independent (no i18n data
    involved). Narrative content is split one file per language -
    scenario_info_<lang>.csv, module_info_<lang>.csv - so a future German
    rollout is a data problem, not a publisher redesign.

    scenario_info.csv/module_info.csv (unsuffixed) are ALSO written, as
    plain copies of the English content: clean-room/script.js still does
    fetchCsv("scenario_info.csv")/fetchCsv("module_info.csv") by that
    exact name (with a silent .catch(() => []) fallback - a rename
    without this compatibility copy wouldn't crash the live app, it would
    just make every scenario/module description quietly disappear). Drop
    these two once script.js is taught to fetch the per-language files
    directly; nothing else depends on them."""
    out_dir.mkdir(parents=True, exist_ok=True)
    _write_csv_atomic(out_dir / "products.csv", PRODUCTS_HEADER, data["products"])
    _write_csv_atomic(out_dir / "filename.csv", FILENAME_HEADER, data["filename"])
    for lang in LANGUAGES:
        _write_csv_atomic(out_dir / f"scenario_info_{lang}.csv", SCENARIO_INFO_HEADER, data["scenario_info"][lang])
        _write_csv_atomic(out_dir / f"module_info_{lang}.csv", MODULE_INFO_HEADER, data["module_info"][lang])
    _write_csv_atomic(out_dir / "scenario_info.csv", SCENARIO_INFO_HEADER, data["scenario_info"]["en"])
    _write_csv_atomic(out_dir / "module_info.csv", MODULE_INFO_HEADER, data["module_info"]["en"])


GENERATED_CSV_NAMES = (
    "products.csv", "filename.csv",
    "scenario_info.csv", "module_info.csv",
    "scenario_info_en.csv", "scenario_info_de.csv",
    "module_info_en.csv", "module_info_de.csv",
)

# Subset of GENERATED_CSV_NAMES that Upload/Compare/Import (Pass K-M) accept.
# scenario_info.csv/module_info.csv are excluded: they're compatibility
# mirrors of the _en files (see _write_csv_files() above), not independent
# data - uploading to them would be ambiguous with uploading to _en.csv.
UPLOADABLE_CSV_NAMES = tuple(
    n for n in GENERATED_CSV_NAMES if n not in ("scenario_info.csv", "module_info.csv")
)


def stage_module(module_id: str) -> Path:
    """Schreibt die generierten CSVs in ein Staging-Verzeichnis statt in die
    echten clean-room/*.csv - fuer die Preview-Route (Pass H). Beruehrt
    weder die echten Dateien noch die revisions-Tabelle: Staging ist kein
    Publish-Ereignis."""
    if not _get_module(module_id):
        raise ValueError(f"Unknown module: {module_id}")
    data = build_module_data(module_id)
    out_dir = PREVIEW_ROOT / module_id
    _write_csv_files(data, out_dir)
    return out_dir


def publish_module(module_id: str, published_by: str) -> dict:
    module = _get_module(module_id)
    if not module:
        raise ValueError(f"Unknown module: {module_id}")

    data = build_module_data(module_id)
    out_dir = ROOT / module["output_path"]
    _write_csv_files(data, out_dir)

    summary = (
        f"{len(data['products'])} product type(s), "
        f"{len(data['scenario_info']['en'])} scenario description(s) (EN)"
        + (f" / {len(data['scenario_info']['de'])} (DE)" if data['scenario_info']['de'] else "")
        + f", {len(data['module_info']['en'])} module description(s) (EN)"
        + (f" / {len(data['module_info']['de'])} (DE)" if data['module_info']['de'] else "")
    )
    conn = db.get_connection()
    try:
        conn.execute(
            """INSERT INTO revisions (module_id, published_by, published_at, summary, snapshot_path)
               VALUES (?, ?, ?, ?, ?)""",
            (module_id, published_by, db._now_iso(), summary, str(out_dir)),
        )
        conn.commit()
    finally:
        conn.close()

    return {"module_id": module_id, "summary": summary, "files": list(GENERATED_CSV_NAMES)}
