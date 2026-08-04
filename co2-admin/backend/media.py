"""
Media-Registrierung: Datei liegt schon auf der Platte, wird nur als
media_assets-Zeile registriert - kein Datei-Upload. http.server hat
keinen eingebauten multipart/form-data-Parser und dieses Projekt fuegt
keine neue Dependency nur dafuer hinzu (siehe CLAUDE.md); der Admin legt
die Datei ins richtige Modul-Verzeichnis (z.B. per Datei-Explorer,
demselben Ort wie die bereits vorhandenen echten Assets) und registriert
sie danach hier per Dateiname.

Nimmt die Connection des Aufrufers entgegen statt eine eigene zu oeffnen -
migrate_clean_room.py hatte hier vorher einen 'database is locked'-Bug
durch eine zweite Connection waehrend einer offenen Transaktion.
"""
import hashlib
from pathlib import Path

ROOT = Path(__file__).parent.parent.parent  # repo root

MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}


class FileNotOnDiskError(Exception):
    """Die angegebene Datei existiert nicht am erwarteten Ort. Kein Upload
    hier - die Datei muss dort schon liegen, bevor sie registriert wird."""


class UnknownModuleError(Exception):
    pass


def resolve_path(conn, module_id: str, kind: str, filename: str) -> Path:
    module = conn.execute(
        "SELECT output_path, epd_subfolder FROM modules WHERE id = ?", (module_id,)
    ).fetchone()
    if not module:
        raise UnknownModuleError(f"'{module_id}' is not a known module.")
    base = ROOT / module["output_path"]
    return (base / module["epd_subfolder"] / filename) if kind == "epd-pdf" else (base / filename)


def register(conn, module_id: str, kind: str, filename: str, uploaded_by: str) -> int:
    """Gibt die id der (ggf. bereits existierenden) media_assets-Zeile
    zurueck. Dedupliziert per (module_id, filename, kind) - erneutes
    Registrieren derselben Datei erzeugt keine zweite Zeile."""
    existing = conn.execute(
        "SELECT id FROM media_assets WHERE module_id = ? AND filename = ? AND kind = ?",
        (module_id, filename, kind),
    ).fetchone()
    if existing:
        return existing["id"]

    path = resolve_path(conn, module_id, kind, filename)
    if not path.exists():
        raise FileNotOnDiskError(f"{path} does not exist - place the file there first, then register it.")
    checksum = hashlib.sha256(path.read_bytes()).hexdigest()
    mime_type = MIME_BY_EXT.get(path.suffix.lower(), "application/octet-stream")
    from . import db  # lokal, um einen Zirkelimport (db importiert nichts hiervon) zu vermeiden
    cur = conn.execute(
        """INSERT INTO media_assets (filename, checksum, mime_type, kind, module_id, storage_path, uploaded_by, uploaded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (filename, checksum, mime_type, kind, module_id, str(path), uploaded_by, db._now_iso()),
    )
    return cur.lastrowid
