"""
SQLite-Zugriff. Nur Python-Standardbibliothek (sqlite3).
"""
import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
import sqlite3

DB_PATH = Path(__file__).parent / "data" / "app.db"

LANGS = ("de", "en")
DEFAULT_LANG = "de"

# Kanonische deutsche Kurzform je Gruppe (= Filterbutton-Beschriftung in
# template.html). Vor der Migration war diese Kurzform bereits unabhängig
# von der vollen DB-`grp`-Spalte hartcodiert (z. B. "Ökobilanzierung" hier
# vs. "Ökobilanzierung & CO₂" in der alten `leistungen`-Tabelle) - hier wird
# die bisher schon im Frontend sichtbare Kurzform zur einzigen Quelle.
GROUP_LABELS_DE = {
    "A": "Bestandsaufnahme",
    "B": "Dokumentation",
    "C": "Ökobilanzierung",
    "D": "Zirkuläre Planung",
    "E": "Zertifizierung",
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS leistung (
    code TEXT PRIMARY KEY,
    group_key TEXT NOT NULL,
    icon TEXT,
    svg_filename TEXT,
    depts_json TEXT NOT NULL DEFAULT '[]',
    requires_json TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS leistung_i18n (
    code TEXT NOT NULL REFERENCES leistung(code) ON DELETE CASCADE,
    lang TEXT NOT NULL CHECK (lang IN ('de','en')),
    title TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '[]',
    result_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft',
    updated_at TEXT,
    PRIMARY KEY (code, lang)
);

CREATE TABLE IF NOT EXISTS gruppe_i18n (
    group_key TEXT NOT NULL,
    lang TEXT NOT NULL CHECK (lang IN ('de','en')),
    label TEXT NOT NULL,
    PRIMARY KEY (group_key, lang)
);

CREATE TABLE IF NOT EXISTS dept_i18n (
    dept_key TEXT NOT NULL,
    lang TEXT NOT NULL CHECK (lang IN ('de','en')),
    label TEXT NOT NULL,
    PRIMARY KEY (dept_key, lang)
);

CREATE TABLE IF NOT EXISTS anfragen (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    name TEXT NOT NULL,
    company TEXT,
    email TEXT NOT NULL,
    phone TEXT,
    message TEXT,
    codes_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'neu',
    mailed INTEGER NOT NULL DEFAULT 0,
    lang TEXT NOT NULL DEFAULT 'de'
);
"""

CURRENT_SCHEMA_VERSION = 2


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _normalize_lang(lang: str | None) -> str:
    return lang if lang in LANGS else DEFAULT_LANG


def _slugify(label: str) -> str:
    normalized = unicodedata.normalize("NFKD", label)
    ascii_only = normalized.encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_only).strip("-").lower()
    return slug or "dept"


def init_db():
    conn = get_connection()
    try:
        conn.executescript(SCHEMA)
        try:
            conn.execute("ALTER TABLE anfragen ADD COLUMN lang TEXT NOT NULL DEFAULT 'de'")
        except sqlite3.OperationalError:
            pass  # Spalte existiert bereits (Bestandsdatenbank)
        _seed_default_group_labels(conn)
        _migrate_legacy_leistungen(conn)
        conn.commit()
    finally:
        conn.close()


def _seed_default_group_labels(conn: sqlite3.Connection):
    """Legt die kanonischen deutschen Gruppen-Labels an, falls sie fehlen -
    laeuft bei jedem init_db()-Aufruf (auch auf frischer DB), ueberschreibt
    aber NIE bereits vorhandene (z. B. per Admin editierte) Labels."""
    for group_key, label in GROUP_LABELS_DE.items():
        conn.execute(
            "INSERT INTO gruppe_i18n (group_key, lang, label) VALUES (?, 'de', ?) "
            "ON CONFLICT(group_key, lang) DO NOTHING",
            (group_key, label),
        )


def _migrate_legacy_leistungen(conn: sqlite3.Connection):
    """Migriert eine Bestandsdatenbank (alte `leistungen`-Tabelle) in-place auf
    das neue Übersetzungs-Schema. Idempotent: nach erfolgreichem Lauf existiert
    keine Tabelle `leistungen` mehr (umbenannt in `leistungen_backup_v1`), ein
    erneuter Aufruf findet daher nichts mehr zu migrieren und ist ein No-Op.
    Läuft ebenso sicher auf einer komplett leeren/neuen Datenbank durch."""
    legacy_exists = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='leistungen'"
    ).fetchone()
    if not legacy_exists:
        return

    try:
        conn.execute("ALTER TABLE leistungen ADD COLUMN requires_json TEXT NOT NULL DEFAULT '[]'")
    except sqlite3.OperationalError:
        pass  # Spalte existiert bereits

    rows = conn.execute("SELECT * FROM leistungen ORDER BY sort_order, code").fetchall()
    now = _now_iso()

    dept_key_by_label: dict[str, str] = {
        r["label"]: r["dept_key"]
        for r in conn.execute("SELECT dept_key, label FROM dept_i18n WHERE lang='de'").fetchall()
    }
    existing_dept_keys = set(dept_key_by_label.values())

    for row in rows:
        code = row["code"]
        group_key = code[0]

        depts = json.loads(row["depts_json"] or "[]")
        dept_refs = []
        for d in depts:
            label = (d.get("label") or "").strip()
            color = d.get("color") or "petrol"
            if not label:
                continue
            key = dept_key_by_label.get(label)
            if key is None:
                base = _slugify(label)
                key = base
                i = 2
                while key in existing_dept_keys:
                    key = f"{base}-{i}"
                    i += 1
                existing_dept_keys.add(key)
                dept_key_by_label[label] = key
                conn.execute(
                    "INSERT INTO dept_i18n (dept_key, lang, label) VALUES (?, 'de', ?)",
                    (key, label),
                )
            dept_refs.append({"key": key, "color": color})

        conn.execute(
            """
            INSERT INTO leistung (code, group_key, icon, svg_filename, depts_json, requires_json, sort_order)
            VALUES (:code, :group_key, :icon, :svg_filename, :depts_json, :requires_json, :sort_order)
            """,
            {
                "code": code,
                "group_key": group_key,
                "icon": row["icon"],
                "svg_filename": row["svg_filename"],
                "depts_json": json.dumps(dept_refs, ensure_ascii=False),
                "requires_json": row["requires_json"] or "[]",
                "sort_order": row["sort_order"],
            },
        )

        result_lines = [line.strip() for line in (row["result"] or "").split("\n") if line.strip()]
        conn.execute(
            """
            INSERT INTO leistung_i18n (code, lang, title, details_json, result_json, status, updated_at)
            VALUES (:code, 'de', :title, :details_json, :result_json, 'reviewed', :now)
            """,
            {
                "code": code,
                "title": row["title"],
                "details_json": row["details_json"],
                "result_json": json.dumps(result_lines, ensure_ascii=False),
                "now": now,
            },
        )

    conn.execute("ALTER TABLE leistungen RENAME TO leistungen_backup_v1")
    conn.execute("DELETE FROM schema_version")
    conn.execute("INSERT INTO schema_version (version) VALUES (?)", (CURRENT_SCHEMA_VERSION,))


def _label_map(conn: sqlite3.Connection, table: str, key_col: str) -> dict[tuple[str, str], str]:
    rows = conn.execute(f"SELECT {key_col} AS k, lang, label FROM {table}").fetchall()
    return {(r["k"], r["lang"]): r["label"] for r in rows}


def _resolve_label(label_map: dict[tuple[str, str], str], key: str, lang: str) -> str:
    return label_map.get((key, lang)) or label_map.get((key, DEFAULT_LANG)) or key


LEISTUNG_SELECT_SQL = """
SELECT l.code, l.icon, l.group_key, l.svg_filename, l.depts_json, l.requires_json, l.sort_order,
       COALESCE(NULLIF(t.title, ''), d.title) AS title,
       COALESCE(NULLIF(t.details_json, '[]'), d.details_json) AS details_json,
       COALESCE(NULLIF(t.result_json, '[]'), d.result_json) AS result_json,
       (t.code IS NOT NULL) AS translated
FROM leistung l
JOIN leistung_i18n d ON d.code = l.code AND d.lang = 'de'
LEFT JOIN leistung_i18n t ON t.code = l.code AND t.lang = :lang
"""


def _row_to_dict(row: sqlite3.Row, lang: str, group_labels, dept_labels) -> dict:
    depts_raw = json.loads(row["depts_json"] or "[]")
    depts = [
        {
            "key": d["key"],
            "label": _resolve_label(dept_labels, d["key"], lang),
            "color": d.get("color", "petrol"),
        }
        for d in depts_raw
    ]
    d = {
        "code": row["code"],
        "group_key": row["group_key"],
        "group": _resolve_label(group_labels, row["group_key"], lang),
        "icon": row["icon"],
        "title": row["title"],
        "details": json.loads(row["details_json"]),
        "result": json.loads(row["result_json"]),
        "svg_filename": row["svg_filename"],
        "sort_order": row["sort_order"],
        "lang": lang,
        "translated": bool(row["translated"]),
    }
    if depts:
        d["depts"] = depts
    requires = json.loads(row["requires_json"] or "[]")
    if requires:
        d["requires"] = requires
    return d


def list_leistungen(lang: str = DEFAULT_LANG) -> list[dict]:
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        rows = conn.execute(
            LEISTUNG_SELECT_SQL + " ORDER BY l.sort_order, l.code", {"lang": lang}
        ).fetchall()
        group_labels = _label_map(conn, "gruppe_i18n", "group_key")
        dept_labels = _label_map(conn, "dept_i18n", "dept_key")
        return [_row_to_dict(r, lang, group_labels, dept_labels) for r in rows]
    finally:
        conn.close()


def get_leistung(code: str, lang: str = DEFAULT_LANG) -> dict | None:
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        row = conn.execute(
            LEISTUNG_SELECT_SQL + " WHERE l.code = :code", {"lang": lang, "code": code}
        ).fetchone()
        if not row:
            return None
        group_labels = _label_map(conn, "gruppe_i18n", "group_key")
        dept_labels = _label_map(conn, "dept_i18n", "dept_key")
        return _row_to_dict(row, lang, group_labels, dept_labels)
    finally:
        conn.close()


def _resolve_dept_key(conn: sqlite3.Connection, label: str, lang: str) -> str:
    row = conn.execute(
        "SELECT dept_key FROM dept_i18n WHERE lang = ? AND label = ?", (lang, label)
    ).fetchone()
    if row:
        return row["dept_key"]
    existing = {r["dept_key"] for r in conn.execute("SELECT DISTINCT dept_key FROM dept_i18n").fetchall()}
    base = _slugify(label)
    key = base
    i = 2
    while key in existing:
        key = f"{base}-{i}"
        i += 1
    conn.execute(
        "INSERT INTO dept_i18n (dept_key, lang, label) VALUES (?, ?, ?)", (key, lang, label)
    )
    return key


def upsert_leistung(item: dict, sort_order: int = 0, lang: str = DEFAULT_LANG, status: str = "reviewed"):
    """Legt eine Leistung an/aktualisiert sie. `item` hat weiterhin die alte,
    flache Form ({code, group, icon, title, details, result, depts, requires,
    svg_filename}) - Gruppen-/Abteilungs-Label werden dabei automatisch in
    gruppe_i18n/dept_i18n aufgelöst bzw. angelegt (Sprache `lang`)."""
    lang = _normalize_lang(lang)
    code = item["code"]
    group_key = code[0]
    conn = get_connection()
    try:
        group_label = item.get("group")
        if group_label:
            conn.execute(
                "INSERT INTO gruppe_i18n (group_key, lang, label) VALUES (?, ?, ?) "
                "ON CONFLICT(group_key, lang) DO UPDATE SET label=excluded.label",
                (group_key, lang, group_label),
            )

        dept_refs = []
        for dept in item.get("depts", []):
            label = (dept.get("label") or "").strip()
            if not label:
                continue
            key = _resolve_dept_key(conn, label, lang)
            dept_refs.append({"key": key, "color": dept.get("color") or "petrol"})

        conn.execute(
            """
            INSERT INTO leistung (code, group_key, icon, svg_filename, depts_json, requires_json, sort_order)
            VALUES (:code, :group_key, :icon, :svg_filename, :depts_json, :requires_json, :sort_order)
            ON CONFLICT(code) DO UPDATE SET
                group_key=excluded.group_key, icon=excluded.icon, svg_filename=excluded.svg_filename,
                depts_json=excluded.depts_json, requires_json=excluded.requires_json, sort_order=excluded.sort_order
            """,
            {
                "code": code,
                "group_key": group_key,
                "icon": item.get("icon", ""),
                "svg_filename": item.get("svg_filename", f"{code}.svg"),
                "depts_json": json.dumps(dept_refs, ensure_ascii=False),
                "requires_json": json.dumps(item.get("requires", []), ensure_ascii=False),
                "sort_order": sort_order,
            },
        )

        result = item.get("result", [])
        if isinstance(result, str):
            result = [line.strip() for line in result.split("\n") if line.strip()]

        conn.execute(
            """
            INSERT INTO leistung_i18n (code, lang, title, details_json, result_json, status, updated_at)
            VALUES (:code, :lang, :title, :details_json, :result_json, :status, :now)
            ON CONFLICT(code, lang) DO UPDATE SET
                title=excluded.title, details_json=excluded.details_json, result_json=excluded.result_json,
                status=excluded.status, updated_at=excluded.updated_at
            """,
            {
                "code": code,
                "lang": lang,
                "title": item.get("title", ""),
                "details_json": json.dumps(item.get("details", []), ensure_ascii=False),
                "result_json": json.dumps(result, ensure_ascii=False),
                "status": status,
                "now": _now_iso(),
            },
        )
        conn.commit()
    finally:
        conn.close()


def move_leistung(code: str, direction: str):
    """Verschiebt eine Leistung um eine Position in der Anzeige-Reihenfolge
    (direction: 'up' oder 'down'). Normalisiert dabei alle sort_order-Werte
    auf 0..n-1 gemaess aktueller Reihenfolge, da bestehende Werte durch
    upsert_leistung()-Aufrufe ohne expliziten sort_order sonst kollidieren
    koennen."""
    conn = get_connection()
    try:
        rows = conn.execute("SELECT code FROM leistung ORDER BY sort_order, code").fetchall()
        codes = [row["code"] for row in rows]
        if code not in codes:
            return
        idx = codes.index(code)
        swap_idx = idx - 1 if direction == "up" else idx + 1
        if swap_idx < 0 or swap_idx >= len(codes):
            return
        codes[idx], codes[swap_idx] = codes[swap_idx], codes[idx]
        conn.executemany(
            "UPDATE leistung SET sort_order = ? WHERE code = ?",
            [(i, c) for i, c in enumerate(codes)],
        )
        conn.commit()
    finally:
        conn.close()


def get_leistung_i18n_raw(code: str, lang: str) -> dict | None:
    """Rohdaten einer einzelnen Sprachzeile (kein DE-Fallback) - fuer die
    Admin-Bearbeitung, wo leere EN-Felder als leer sichtbar bleiben muessen."""
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM leistung_i18n WHERE code = ? AND lang = ?", (code, lang)
        ).fetchone()
        if not row:
            return None
        return {
            "title": row["title"],
            "details": json.loads(row["details_json"]),
            "result": json.loads(row["result_json"]),
            "status": row["status"],
            "updated_at": row["updated_at"],
        }
    finally:
        conn.close()


def upsert_leistung_i18n(code: str, lang: str, title: str, details: list[str], result: list[str], status: str):
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO leistung_i18n (code, lang, title, details_json, result_json, status, updated_at)
            VALUES (:code, :lang, :title, :details_json, :result_json, :status, :now)
            ON CONFLICT(code, lang) DO UPDATE SET
                title=excluded.title, details_json=excluded.details_json, result_json=excluded.result_json,
                status=excluded.status, updated_at=excluded.updated_at
            """,
            {
                "code": code,
                "lang": lang,
                "title": title,
                "details_json": json.dumps(details, ensure_ascii=False),
                "result_json": json.dumps(result, ensure_ascii=False),
                "status": status,
                "now": _now_iso(),
            },
        )
        conn.commit()
    finally:
        conn.close()


def copy_de_to_en(code: str) -> bool:
    """Uebernimmt die DE-Inhalte in die EN-Zeile, aber nur fuer aktuell leere
    EN-Felder (title/details/result einzeln betrachtet). Setzt status='draft'."""
    conn = get_connection()
    try:
        de = conn.execute(
            "SELECT * FROM leistung_i18n WHERE code = ? AND lang = 'de'", (code,)
        ).fetchone()
        if not de:
            return False
        en = conn.execute(
            "SELECT * FROM leistung_i18n WHERE code = ? AND lang = 'en'", (code,)
        ).fetchone()

        title = en["title"] if (en and en["title"]) else de["title"]
        details_json = en["details_json"] if (en and en["details_json"] not in (None, "", "[]")) else de["details_json"]
        result_json = en["result_json"] if (en and en["result_json"] not in (None, "", "[]")) else de["result_json"]

        conn.execute(
            """
            INSERT INTO leistung_i18n (code, lang, title, details_json, result_json, status, updated_at)
            VALUES (:code, 'en', :title, :details_json, :result_json, 'draft', :now)
            ON CONFLICT(code, lang) DO UPDATE SET
                title=excluded.title, details_json=excluded.details_json, result_json=excluded.result_json,
                status='draft', updated_at=excluded.updated_at
            """,
            {"code": code, "title": title, "details_json": details_json, "result_json": result_json, "now": _now_iso()},
        )
        conn.commit()
        return True
    finally:
        conn.close()


def i18n_status() -> dict:
    """Uebersetzungsstatus je Leistung fuer die Admin-Uebersicht:
    {'total': N, 'translated': M, 'per_code': {code: 'missing'|'draft'|'reviewed'}}"""
    conn = get_connection()
    try:
        codes = [r["code"] for r in conn.execute("SELECT code FROM leistung").fetchall()]
        en_status = {
            r["code"]: r["status"]
            for r in conn.execute("SELECT code, status FROM leistung_i18n WHERE lang = 'en'").fetchall()
        }
        per_code = {code: en_status.get(code, "missing") for code in codes}
        translated = sum(1 for s in per_code.values() if s == "reviewed")
        return {"total": len(codes), "translated": translated, "per_code": per_code}
    finally:
        conn.close()


def list_gruppen_labels() -> list[dict]:
    conn = get_connection()
    try:
        keys = sorted({r["group_key"] for r in conn.execute("SELECT DISTINCT group_key FROM leistung").fetchall()})
        by_key: dict[str, dict] = {}
        for r in conn.execute("SELECT group_key, lang, label FROM gruppe_i18n").fetchall():
            by_key.setdefault(r["group_key"], {})[r["lang"]] = r["label"]
        return [
            {"group_key": k, "de": by_key.get(k, {}).get("de", ""), "en": by_key.get(k, {}).get("en", "")}
            for k in keys
        ]
    finally:
        conn.close()


def upsert_gruppe_label(group_key: str, lang: str, label: str):
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        conn.execute(
            "INSERT INTO gruppe_i18n (group_key, lang, label) VALUES (?, ?, ?) "
            "ON CONFLICT(group_key, lang) DO UPDATE SET label=excluded.label",
            (group_key, lang, label),
        )
        conn.commit()
    finally:
        conn.close()


def list_dept_labels() -> list[dict]:
    conn = get_connection()
    try:
        keys = sorted({r["dept_key"] for r in conn.execute("SELECT DISTINCT dept_key FROM dept_i18n").fetchall()})
        by_key: dict[str, dict] = {}
        for r in conn.execute("SELECT dept_key, lang, label FROM dept_i18n").fetchall():
            by_key.setdefault(r["dept_key"], {})[r["lang"]] = r["label"]
        return [
            {"dept_key": k, "de": by_key.get(k, {}).get("de", ""), "en": by_key.get(k, {}).get("en", "")}
            for k in keys
        ]
    finally:
        conn.close()


def upsert_dept_label(dept_key: str, lang: str, label: str):
    lang = _normalize_lang(lang)
    conn = get_connection()
    try:
        conn.execute(
            "INSERT INTO dept_i18n (dept_key, lang, label) VALUES (?, ?, ?) "
            "ON CONFLICT(dept_key, lang) DO UPDATE SET label=excluded.label",
            (dept_key, lang, label),
        )
        conn.commit()
    finally:
        conn.close()


def delete_leistung(code: str):
    conn = get_connection()
    try:
        conn.execute("DELETE FROM leistung WHERE code = ?", (code,))
        conn.commit()
    finally:
        conn.close()


def insert_anfrage(data: dict, mailed: bool) -> int:
    conn = get_connection()
    try:
        cur = conn.execute(
            """
            INSERT INTO anfragen (created_at, name, company, email, phone, message, codes_json, mailed, lang)
            VALUES (datetime('now'), :name, :company, :email, :phone, :message, :codes_json, :mailed, :lang)
            """,
            {
                "name": data["name"],
                "company": data.get("company", ""),
                "email": data["email"],
                "phone": data.get("phone", ""),
                "message": data.get("message", ""),
                "codes_json": json.dumps(data.get("codes", []), ensure_ascii=False),
                "mailed": 1 if mailed else 0,
                "lang": data.get("lang") if data.get("lang") in ("de", "en") else "de",
            },
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def list_anfragen() -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM anfragen ORDER BY id DESC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
