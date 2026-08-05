"""
CSV Manager: Upload/Compare/Import (Passes K-M). This module owns the
staging area and structural validation (Pass K). Compare (Pass L) and the
real DB-write import (Pass M) land here too, on top of the same staged
files, without the upload route needing to change.
"""
import os
from pathlib import Path

from . import csv_parse, publish

UPLOAD_DIR = Path(__file__).parent / "data" / "uploads"

# Canonical (lowercase, whitespace-stripped) column names a file must have
# to even be worth staging - matches script.js's own canonicalHeader() key
# space, same as migrate_clean_room.py's real-column assumptions.
REQUIRED_COLUMNS = {
    "products.csv": {"produktfamilie", "produkttyp", "gewicht"},
    "filename.csv": {"produktfamilie", "produkttyp"},
    "scenario_info_en.csv": {"producttype", "scenario_name"},
    "scenario_info_de.csv": {"producttype", "scenario_name"},
    "module_info_en.csv": {"producttype", "module"},
    "module_info_de.csv": {"producttype", "module"},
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
FILE_SPEC = {
    "products.csv": {
        "header": publish.PRODUCTS_HEADER, "key": ("produktfamilie", "produkttyp"), "data_key": "products",
    },
    "filename.csv": {
        "header": publish.FILENAME_HEADER, "key": ("produktfamilie", "produkttyp"), "data_key": "filename",
    },
    "scenario_info_en.csv": {
        "header": publish.SCENARIO_INFO_HEADER, "key": ("producttype", "scenario_name"),
        "data_key": ("scenario_info", "en"),
    },
    "scenario_info_de.csv": {
        "header": publish.SCENARIO_INFO_HEADER, "key": ("producttype", "scenario_name"),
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


def upload_path(module_id: str, filename: str) -> Path:
    return UPLOAD_DIR / module_id / filename


def stage_upload(module_id: str, filename: str, raw_bytes: bytes) -> dict:
    """Validates into a temp file first, only replacing the real staged
    file (upload_path()) once structure checks pass. Writing straight to
    the real staged path and validating after would let a rejected upload
    clobber the last good staged file with garbage - Compare/Import
    (Pass L/M) read from upload_path(), so that file has to stay the last
    successfully-validated upload, not whatever was POSTed most recently."""
    if filename not in publish.UPLOADABLE_CSV_NAMES:
        raise UnsupportedFilenameError(f"'{filename}' is not an uploadable CSV name.")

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

    missing = REQUIRED_COLUMNS.get(filename, set()) - set(header)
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
    spec = FILE_SPEC[filename]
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
    if filename not in FILE_SPEC:
        raise UnsupportedFilenameError(f"'{filename}' is not an uploadable CSV name.")
    upload_file = upload_path(module_id, filename)
    if not upload_file.exists():
        raise NoStagedUploadError(f"No staged upload for '{filename}' - upload it first.")

    spec = FILE_SPEC[filename]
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
