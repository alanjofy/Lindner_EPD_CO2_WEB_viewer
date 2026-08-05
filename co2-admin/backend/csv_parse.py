"""
Generische CSV-Lesehilfen, identisch zum Parsing-Verhalten von
clean-room/script.js (field()/canonicalHeader()) statt es neu zu
erfinden. Extrahiert aus migrate_clean_room.py, damit die CSV-Manager-
Upload-Route (Pass K) dieselbe Logik nutzt statt einer zweiten Kopie -
migrate_clean_room.py importiert jetzt von hier statt lokal zu definieren.
"""
import csv
import re
from pathlib import Path


def canonical(header: str) -> str:
    """Identisch zu script.js's canonicalHeader(): lowercase, aller Whitespace entfernt."""
    return re.sub(r"\s+", "", header.strip().lower())


def read_header(path: Path) -> list[str]:
    """Just the canonical header row - unlike read_csv_by_canonical(), this
    still returns something useful for a header-only file (no data rows),
    which the structure-validation step in csv_import.py needs to check
    for required columns even before any data exists."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        try:
            header = next(reader)
        except StopIteration:
            return []
    return [canonical(h) for h in header]


def read_csv_by_canonical(path: Path) -> list[dict]:
    """Liest eine CSV und liefert Zeilen als dict, Keys = canonical(header).
    Leere Zeilen (alle Zellen leer) werden uebersprungen, wie parseCsv()
    es in script.js auch tut."""
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        rows = list(reader)
    if not rows:
        return []
    headers = [canonical(h) for h in rows[0]]
    out = []
    for row in rows[1:]:
        if not any(cell.strip() for cell in row):
            continue
        record = {}
        for i, h in enumerate(headers):
            record[h] = row[i].strip() if i < len(row) else ""
        out.append(record)
    return out
