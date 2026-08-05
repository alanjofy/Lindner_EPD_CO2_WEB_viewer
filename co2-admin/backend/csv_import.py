"""
CSV Manager: Upload/Compare/Import (Passes K-M). This module owns the
staging area and structural validation (Pass K). Compare (Pass L) and the
real DB-write import (Pass M) land here too, on top of the same staged
files, without the upload route needing to change.
"""
import os
from pathlib import Path

from . import csv_parse, db, gewicht, media, publish

UPLOAD_DIR = Path(__file__).parent / "data" / "uploads"

# Canonical (lowercase, whitespace-stripped) column names a file must have
# to even be worth staging - matches script.js's own canonicalHeader() key
# space, same as migrate_clean_room.py's real-column assumptions.
#
# Keyed by module_id first: each module can have a completely different
# native CSV filename/column set (see publish.py's MODULE_FILE_BUILDERS
# docstring) - this dict only defines Clean Room's shape today, other
# modules register their own REQUIRED_COLUMNS/FILE_SPEC/IMPORTERS entry
# under their module_id once their adapter is built.
MODULE_REQUIRED_COLUMNS = {
    "clean-room": {
        "products.csv": {"produktfamilie", "produkttyp", "gewicht"},
        "filename.csv": {"produktfamilie", "produkttyp"},
        "scenario_info_en.csv": {"producttype", "position", "scenario_name"},
        "scenario_info_de.csv": {"producttype", "position", "scenario_name"},
        "module_info_en.csv": {"producttype", "module"},
        "module_info_de.csv": {"producttype", "module"},
    },
}


class UnsupportedFilenameError(Exception):
    """filename isn't one of publish.UPLOADABLE_CSV_NAMES."""


class CsvStructureError(Exception):
    """File is empty, undecodable, or missing a required column."""


class NoStagedUploadError(Exception):
    """compare()/import_upload() called before stage_upload() ever ran for this file."""


# Row identity + column source per uploadable file, all derived from
# publish.py's own header/row-list constants so Compare reads exactly the
# same shape Publish would write - no separate CSV-text round trip.
# data_key is either a top-level build_module_data() key, or (key, lang)
# for the two narrative files that are now split by language.
#
# Clean Room only, same reasoning as MODULE_REQUIRED_COLUMNS above - this
# is keyed to build_module_data()'s dict shape, which is Clean Room's
# builder specifically (see publish.py). A module with its own builder
# needs its own FILE_SPEC (or a different Compare strategy) registered
# under MODULE_FILE_SPEC[module_id].
_CLEAN_ROOM_FILE_SPEC = {
    "products.csv": {
        "header": publish.PRODUCTS_HEADER, "key": ("produktfamilie", "produkttyp"), "data_key": "products",
    },
    "filename.csv": {
        "header": publish.FILENAME_HEADER, "key": ("produktfamilie", "produkttyp"), "data_key": "filename",
    },
    "scenario_info_en.csv": {
        "header": publish.SCENARIO_INFO_HEADER, "key": ("producttype", "position"),
        "data_key": ("scenario_info", "en"),
    },
    "scenario_info_de.csv": {
        "header": publish.SCENARIO_INFO_HEADER, "key": ("producttype", "position"),
        "data_key": ("scenario_info", "de"),
    },
    "module_info_en.csv": {
        "header": publish.MODULE_INFO_HEADER, "key": ("producttype", "module"),
        "data_key": ("module_info", "en"),
    },
    "module_info_de.csv": {
        "header": publish.MODULE_INFO_HEADER, "key": ("producttype", "module"),
        "data_key": ("module_info", "de"),
    },
}

MODULE_FILE_SPEC = {
    "clean-room": _CLEAN_ROOM_FILE_SPEC,
}


def upload_path(module_id: str, filename: str) -> Path:
    return UPLOAD_DIR / module_id / filename


def stage_upload(module_id: str, filename: str, raw_bytes: bytes) -> dict:
    """Validates into a temp file first, only replacing the real staged
    file (upload_path()) once structure checks pass. Writing straight to
    the real staged path and validating after would let a rejected upload
    clobber the last good staged file with garbage - Compare/Import
    (Pass L/M) read from upload_path(), so that file has to stay the last
    successfully-validated upload, not whatever was POSTed most recently."""
    if filename not in publish.csv_names_for_module(module_id):
        raise UnsupportedFilenameError(f"'{filename}' is not an uploadable CSV name for module '{module_id}'.")

    path = upload_path(module_id, filename)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(raw_bytes)

    try:
        header = csv_parse.read_header(tmp)
    except UnicodeDecodeError as e:
        tmp.unlink(missing_ok=True)
        raise CsvStructureError(f"Could not decode file as UTF-8: {e}") from e
    if not header:
        tmp.unlink(missing_ok=True)
        raise CsvStructureError("File is empty or has no header row.")

    missing = MODULE_REQUIRED_COLUMNS.get(module_id, {}).get(filename, set()) - set(header)
    if missing:
        tmp.unlink(missing_ok=True)
        raise CsvStructureError(f"Missing required column(s): {', '.join(sorted(missing))}")

    rows = csv_parse.read_csv_by_canonical(tmp)
    os.replace(tmp, path)
    return {"filename": filename, "header": header, "row_count": len(rows)}


def _current_rows(module_id: str, filename: str) -> dict:
    """The DB's current would-be-published rows for one file, as
    {key_tuple: {canonical_column: value}} - built straight from
    publish.build_module_data()'s row lists (already the exact strings
    Publish would write), not by generating and re-parsing a CSV."""
    spec = MODULE_FILE_SPEC[module_id][filename]
    canonical_header = [csv_parse.canonical(h) for h in spec["header"]]
    key_cols = spec["key"]

    data = publish.build_module_data(module_id)
    dk = spec["data_key"]
    rows = data[dk] if isinstance(dk, str) else data[dk[0]][dk[1]]

    out = {}
    for row in rows:
        d = dict(zip(canonical_header, row))
        key = tuple(d.get(k, "") for k in key_cols)
        out[key] = d
    return out


def compare(module_id: str, filename: str) -> dict:
    """Diffs the staged upload for `filename` against what the database
    would currently publish. Never touches admin.db or the staged file -
    read-only, safe to call repeatedly while iterating on an upload."""
    if filename not in MODULE_FILE_SPEC.get(module_id, {}):
        raise UnsupportedFilenameError(f"'{filename}' is not an uploadable CSV name for module '{module_id}'.")
    upload_file = upload_path(module_id, filename)
    if not upload_file.exists():
        raise NoStagedUploadError(f"No staged upload for '{filename}' - upload it first.")

    spec = MODULE_FILE_SPEC[module_id][filename]
    canonical_header = [csv_parse.canonical(h) for h in spec["header"]]
    key_cols = spec["key"]

    current = _current_rows(module_id, filename)

    uploaded = {}
    for d in csv_parse.read_csv_by_canonical(upload_file):
        key = tuple(d.get(k, "") for k in key_cols)
        uploaded[key] = d

    findings = []
    for key, up_row in uploaded.items():
        if key not in current:
            findings.append({"type": "new_row", "key": list(key), "row": up_row})
            continue
        cur_row = current[key]
        changes = [
            {"field": col, "old": (cur_row.get(col) or "").strip(), "new": (up_row.get(col) or "").strip()}
            for col in canonical_header
            if (cur_row.get(col) or "").strip() != (up_row.get(col) or "").strip()
        ]
        if changes:
            findings.append({"type": "changed_row", "key": list(key), "changes": changes})

    for key in current:
        if key not in uploaded:
            findings.append({"type": "unmatched_existing_row", "key": list(key)})

    return {
        "filename": filename,
        "new_count": sum(1 for f in findings if f["type"] == "new_row"),
        "changed_count": sum(1 for f in findings if f["type"] == "changed_row"),
        "unmatched_count": sum(1 for f in findings if f["type"] == "unmatched_existing_row"),
        "findings": findings,
    }


# ============================== Import (Pass M) ==============================
#
# Create/update only - never deletes, matching the standing "import never
# deletes" rule from the Phase 1 roadmap (an unmatched_existing_row from
# Compare is a report, not an instruction; removing a row stays a
# deliberate CRUD-UI action). A blank cell in an uploaded row means
# "not provided," not "clear this" - it never overwrites an existing DB
# value with blank.
#
# New families/types/scenarios created by import start as status='published',
# NOT 'draft'. This looks unsafe next to the interactive CRUD forms (which
# default brand-new rows to 'draft'), but the two paths aren't equivalent:
# a CSV import already has its own pre-commit review gate - Compare, which
# runs before Import and shows every new/changed/unmatched row - plus
# Preview and the Validation gate still sit between Import and a real
# Publish. A form's "New Type" button has no such review step, so 'draft'
# is the right default there. build_module_data() (publish.py) only
# includes status='published' rows; defaulting a fresh import to 'draft'
# meant it could pass Compare, Import cleanly, and then silently vanish
# from every published CSV with no error anywhere - the exact bug this
# comment now warns against reintroducing.
#
# Existing rows keep their current status when updated (see
# update_product_type()/update_scenario() calls below) - import never
# promotes an admin's own explicit draft to published behind their back,
# it only defaults *new* rows it creates itself.
#
# Every write function below is idempotent: re-importing the exact same
# unchanged file a second time must not create new rows or change any
# value - the acceptance test for this pass is a no-op round trip.


def _to_number(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        return float(value)
    except ValueError:
        return None


def _register_media(module_id: str, kind: str, filename: str, updated_by: str) -> int:
    conn = db.get_connection()
    try:
        asset_id = media.register(conn, module_id, kind, filename, updated_by)
        conn.commit()
        return asset_id
    finally:
        conn.close()


def import_products(module_id: str, updated_by: str) -> dict:
    path = upload_path(module_id, "products.csv")
    if not path.exists():
        raise NoStagedUploadError("No staged upload for 'products.csv' - upload it first.")

    stats = {"families_created": 0, "types_created": 0, "types_updated": 0,
              "scenarios_created": 0, "scenarios_updated": 0, "impacts_written": 0}
    warnings = []

    for row in csv_parse.read_csv_by_canonical(path):
        family_slug = row.get("produktfamilie", "").strip()
        type_slug = row.get("produkttyp", "").strip()
        if not family_slug or not type_slug:
            warnings.append("Row skipped - missing produktfamilie/produkttyp.")
            continue

        family = db.find_family_by_slug(module_id, family_slug)
        if not family:
            family_id = db.create_product_family(module_id, family_slug, family_slug, "published", updated_by)
            stats["families_created"] += 1
        else:
            family_id = family["id"]

        weight_value, weight_display, weight_unit, dimension_note = gewicht.parse(row.get("gewicht", ""))
        ptype = db.find_type_by_slug(family_id, type_slug)
        if not ptype:
            type_id = db.create_product_type(
                family_id, type_slug, "kg", weight_value, weight_display, weight_unit,
                dimension_note, None, None, "published", updated_by,
            )
            stats["types_created"] += 1
        else:
            type_id = ptype["id"]
            db.update_product_type(
                type_id, type_slug, "kg", weight_value, weight_display, weight_unit, dimension_note,
                ptype["layer_thickness"], ptype["density"], ptype["status"], updated_by,
            )
            stats["types_updated"] += 1

        s1_values = {m: _to_number(row.get(csv_parse.canonical(m), "")) for m in publish.EN15804_MODULES}
        s2_values = {
            m: _to_number(row.get(csv_parse.canonical(publish.SCENARIO2_COLUMN[m]), ""))
            for m in publish.EN15804_MODULES
        }

        for position, values, default_name in ((1, s1_values, "Recycling"), (2, s2_values, "Reuse")):
            non_empty = {m: v for m, v in values.items() if v is not None}
            if not non_empty:
                continue  # no data for this scenario position in the upload - leave whatever exists untouched

            scenario = db.get_scenario_by_position(type_id, position)
            uploaded_name = row.get(f"scenario{position}", "").strip()
            if not scenario:
                scenario_id = db.create_scenario(type_id, position, uploaded_name or default_name, "published")
                stats["scenarios_created"] += 1
            else:
                scenario_id = scenario["id"]
                if uploaded_name and uploaded_name != scenario["name"]:
                    db.update_scenario(scenario_id, uploaded_name, scenario["status"])
                    stats["scenarios_updated"] += 1

            db.save_impact_records(scenario_id, non_empty)
            stats["impacts_written"] += len(non_empty)

    return {"stats": stats, "warnings": warnings}


def import_filename(module_id: str, updated_by: str) -> dict:
    path = upload_path(module_id, "filename.csv")
    if not path.exists():
        raise NoStagedUploadError("No staged upload for 'filename.csv' - upload it first.")

    stats = {"epd_documents_created": 0, "epds_linked": 0}
    warnings = []

    for row in csv_parse.read_csv_by_canonical(path):
        family_slug = row.get("produktfamilie", "").strip()
        type_slug = row.get("produkttyp", "").strip()
        epd_filename = row.get("lca-specific", "").strip()
        if not epd_filename:
            continue  # blank = no change, never unlinks an existing EPD

        family = db.find_family_by_slug(module_id, family_slug)
        ptype = db.find_type_by_slug(family["id"], type_slug) if family else None
        if not ptype:
            warnings.append(f"Unknown product type '{family_slug} / {type_slug}' - import products.csv first.")
            continue

        try:
            asset_id = _register_media(module_id, "epd-pdf", epd_filename, updated_by)
        except media.FileNotOnDiskError:
            warnings.append(f"EPD file '{epd_filename}' not found on disk for '{family_slug} / {type_slug}' - skipped.")
            continue

        existing_epd = db.find_epd_document_by_media_asset(asset_id)
        if existing_epd:
            epd_id = existing_epd["id"]
        else:
            epd_id = db.create_epd_document(asset_id, None, None, None, None, updated_by)
            stats["epd_documents_created"] += 1
        db.link_epd(epd_id, ptype["id"])
        stats["epds_linked"] += 1

    return {"stats": stats, "warnings": warnings}


def _resolve_unique_type(module_id: str, type_slug: str, warnings: list) -> dict | None:
    """scenario_info.csv/module_info.csv key rows by producttype alone, no
    family - see find_types_by_slug_in_module()'s docstring. Ambiguity is
    reported, never guessed."""
    matches = db.find_types_by_slug_in_module(module_id, type_slug)
    if not matches:
        warnings.append(f"Unknown product type '{type_slug}' - import products.csv first.")
        return None
    if len(matches) > 1:
        families = ", ".join(m["family_slug"] for m in matches)
        warnings.append(f"'{type_slug}' exists in {len(matches)} families ({families}) - ambiguous, skipped.")
        return None
    return matches[0]


def import_scenario_info(module_id: str, filename: str, updated_by: str) -> dict:
    lang = "en" if filename == "scenario_info_en.csv" else "de"
    path = upload_path(module_id, filename)
    if not path.exists():
        raise NoStagedUploadError(f"No staged upload for '{filename}' - upload it first.")

    stats = {"descriptions_written": 0}
    warnings = []

    for row in csv_parse.read_csv_by_canonical(path):
        type_slug = row.get("producttype", "").strip()
        position_text = row.get("position", "").strip()
        scenario_name = (row.get("scenario_name") or "").strip()  # the TRANSLATED name, e.g. "Wiederverwendung"
        description = (row.get("description") or "").strip()
        if not type_slug or not position_text or (not scenario_name and not description):
            continue  # nothing to import from this row

        try:
            position = int(position_text)
        except ValueError:
            warnings.append(f"'{position_text}' on '{type_slug}' is not a valid position (must be 1 or 2) - skipped.")
            continue

        ptype = _resolve_unique_type(module_id, type_slug, warnings)
        if not ptype:
            continue

        # Matched by position - the identity products.csv actually
        # establishes for a scenario - never by scenario_name. Unlike
        # scenarios.name (language-independent, set only by products.csv),
        # scenario_name here IS meant to be a translation ("Wiederverwendung"
        # for the scenario positioned where products.csv says "Reuse") -
        # stored as scenario_i18n.name and used by the frontend for display
        # in that language, never written back to scenarios.name itself.
        scenario = db.get_scenario_by_position(ptype["id"], position)
        if not scenario:
            warnings.append(
                f"No scenario at position {position} on '{type_slug}' - "
                f"import products.csv first (its Scenario 1/2 columns create scenarios)."
            )
            continue

        # Read-merge-write: a blank name or description in the upload means
        # "not provided," not "clear this" - same rule as module_info's
        # per-field merge (get_module_description_i18n_row()).
        current = db.get_scenario_i18n(scenario["id"])[lang]
        merged_name = scenario_name or current["name"]
        merged_description = description or current["description"]
        db.save_scenario_i18n(scenario["id"], lang, merged_name, merged_description, "reviewed")
        stats["descriptions_written"] += 1

    return {"stats": stats, "warnings": warnings}


def import_module_info(module_id: str, filename: str, updated_by: str) -> dict:
    lang = "en" if filename == "module_info_en.csv" else "de"
    path = upload_path(module_id, filename)
    if not path.exists():
        raise NoStagedUploadError(f"No staged upload for '{filename}' - upload it first.")

    stats = {"descriptions_written": 0}
    warnings = []

    for row in csv_parse.read_csv_by_canonical(path):
        type_slug = row.get("producttype", "").strip()
        module_code = row.get("module", "").strip()
        if not type_slug or not module_code:
            continue
        if module_code not in publish.EN15804_MODULES:
            # module_descriptions.module_code has a CHECK constraint - an
            # unexpected value here (typo, stray CSV content) must become
            # a warning, not an uncaught IntegrityError crashing the request.
            warnings.append(f"'{module_code}' on '{type_slug}' is not a known EN15804 module - skipped.")
            continue

        uploaded = {f: (row.get(f"description_{f}") or "").strip() for f in db.MODULE_DESCRIPTION_FIELDS}
        if not any(uploaded.values()):
            continue  # nothing to write

        ptype = _resolve_unique_type(module_id, type_slug, warnings)
        if not ptype:
            continue

        existing = db.find_module_description(ptype["id"], module_code)
        if not existing:
            desc_id = db.create_module_description(ptype["id"], module_code)
            current = {f: None for f in db.MODULE_DESCRIPTION_FIELDS}
        else:
            desc_id = existing["id"]
            current = db.get_module_description_i18n_row(desc_id, lang)

        # merge: an uploaded value replaces the field, a blank cell keeps
        # whatever is already there - see the module docstring above.
        merged = {f: (uploaded[f] or current[f]) for f in db.MODULE_DESCRIPTION_FIELDS}
        db.save_module_description_i18n(desc_id, lang, merged, "reviewed")
        stats["descriptions_written"] += 1

    return {"stats": stats, "warnings": warnings}


_CLEAN_ROOM_IMPORTERS = {
    "products.csv": lambda module_id, filename, updated_by: import_products(module_id, updated_by),
    "filename.csv": lambda module_id, filename, updated_by: import_filename(module_id, updated_by),
    "scenario_info_en.csv": import_scenario_info,
    "scenario_info_de.csv": import_scenario_info,
    "module_info_en.csv": import_module_info,
    "module_info_de.csv": import_module_info,
}

# module_id -> {filename: importer(module_id, filename, updated_by)}. Each
# module registers its own import functions for its own native filenames
# alongside Clean Room's, once its adapter is built (see publish.py's
# MODULE_FILE_BUILDERS docstring for the matching write-side registry).
MODULE_IMPORTERS = {
    "clean-room": _CLEAN_ROOM_IMPORTERS,
    # Boden's Publish side is registered (publish.MODULE_FILE_BUILDERS) and
    # its data was migrated into admin.db directly (migrate_boden.py, one-
    # time script) rather than through the staged-upload path. CSV Manager
    # upload/compare/import for Boden's own file shape (product.csv/
    # impacts.csv/epd.csv/pdf_map.csv) is not implemented yet - a re-upload
    # attempt fails with a clear UnsupportedFilenameError rather than
    # silently no-op'ing or corrupting data.
}


def import_upload(module_id: str, filename: str, updated_by: str) -> dict:
    importers = MODULE_IMPORTERS.get(module_id, {})
    if filename not in importers:
        raise UnsupportedFilenameError(f"'{filename}' is not an uploadable CSV name for module '{module_id}'.")
    return importers[filename](module_id, filename, updated_by)
