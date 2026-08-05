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
