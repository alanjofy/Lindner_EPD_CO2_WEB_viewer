"""
SQLite-Zugriff. Nur Python-Standardbibliothek (sqlite3).

Schema aus dem freigegebenen ER-Modell (CO2 Compass Administration System —
Backend Data Model). Migration 1: Fundament nur - Schema-Erstellung und die
statische `modules`-Konfiguration. Keine Produktdaten (Families/Types/
Scenarios/Impacts/...) werden hier migriert oder befuellt; diese Tabellen
existieren, bleiben aber leer bis zu einem spaeteren Milestone.
"""
from datetime import datetime, timezone
from pathlib import Path
import sqlite3

DB_PATH = Path(__file__).parent / "data" / "admin.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS modules (
    id                TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    output_path       TEXT NOT NULL,
    epd_subfolder     TEXT NOT NULL,
    image_convention  TEXT NOT NULL CHECK (image_convention IN ('family','per-type')),
    data_source_type  TEXT NOT NULL CHECK (data_source_type IN ('declared','modeled')),
    cover_image_asset_id INTEGER REFERENCES media_assets(id)
);

CREATE TABLE IF NOT EXISTS media_assets (
    id           INTEGER PRIMARY KEY,
    filename     TEXT NOT NULL,
    checksum     TEXT NOT NULL,
    mime_type    TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('product-image','epd-pdf','family-image','module-cover')),
    module_id    TEXT REFERENCES modules(id),
    storage_path TEXT NOT NULL,
    uploaded_by  TEXT,
    uploaded_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_families (
    id             INTEGER PRIMARY KEY,
    module_id      TEXT NOT NULL REFERENCES modules(id),
    slug           TEXT NOT NULL,
    display_name   TEXT NOT NULL,
    image_asset_id INTEGER REFERENCES media_assets(id),
    status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    updated_by     TEXT,
    updated_at     TEXT NOT NULL,
    UNIQUE (module_id, slug)
);

CREATE TABLE IF NOT EXISTS product_types (
    id              INTEGER PRIMARY KEY,
    family_id       INTEGER NOT NULL REFERENCES product_families(id),
    slug            TEXT NOT NULL,
    declared_unit   TEXT NOT NULL,
    weight_value    NUMERIC,
    weight_unit     TEXT,
    dimension_note  TEXT,
    layer_thickness NUMERIC,
    density         NUMERIC,
    image_asset_id  INTEGER REFERENCES media_assets(id),
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    updated_by      TEXT,
    updated_at      TEXT NOT NULL,
    published_at    TEXT,
    UNIQUE (family_id, slug)
);

CREATE TABLE IF NOT EXISTS scenarios (
    id              INTEGER PRIMARY KEY,
    product_type_id INTEGER NOT NULL REFERENCES product_types(id),
    position        INTEGER NOT NULL CHECK (position IN (1,2,3)),
    name            TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    UNIQUE (product_type_id, position)
);

CREATE TABLE IF NOT EXISTS scenario_i18n (
    scenario_id  INTEGER NOT NULL REFERENCES scenarios(id),
    lang         TEXT NOT NULL CHECK (lang IN ('de','en')),
    description  TEXT,
    status       TEXT NOT NULL DEFAULT 'missing' CHECK (status IN ('missing','draft','reviewed')),
    PRIMARY KEY (scenario_id, lang)
);

CREATE TABLE IF NOT EXISTS impact_records (
    id                     INTEGER PRIMARY KEY,
    scenario_id            INTEGER NOT NULL REFERENCES scenarios(id),
    module_code            TEXT NOT NULL CHECK (module_code IN ('A1-A3','A4','A5','C1','C2','C3','C4','D')),
    value                  NUMERIC NOT NULL,
    source_epd_document_id INTEGER REFERENCES epd_documents(id),
    UNIQUE (scenario_id, module_code)
);

CREATE TABLE IF NOT EXISTS module_descriptions (
    id               INTEGER PRIMARY KEY,
    product_type_id  INTEGER NOT NULL REFERENCES product_types(id),
    module_code      TEXT NOT NULL CHECK (module_code IN ('A1-A3','A4','A5','C1','C2','C3','C4','D')),
    UNIQUE (product_type_id, module_code)
);

CREATE TABLE IF NOT EXISTS module_descriptions_i18n (
    module_description_id INTEGER NOT NULL REFERENCES module_descriptions(id),
    lang     TEXT NOT NULL CHECK (lang IN ('de','en')),
    general  TEXT,
    a1       TEXT,
    a2       TEXT,
    a3       TEXT,
    s1       TEXT,
    s2       TEXT,
    s3       TEXT,
    status   TEXT NOT NULL DEFAULT 'missing' CHECK (status IN ('missing','draft','reviewed')),
    PRIMARY KEY (module_description_id, lang)
);

CREATE TABLE IF NOT EXISTS epd_documents (
    id              INTEGER PRIMARY KEY,
    epd_number      TEXT,
    issuing_program TEXT,
    issue_date      TEXT,
    valid_to_date   TEXT,
    status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','uploaded','verified','published','expired')),
    media_asset_id  INTEGER NOT NULL REFERENCES media_assets(id),
    updated_by      TEXT,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS epd_product_links (
    epd_document_id INTEGER NOT NULL REFERENCES epd_documents(id),
    product_type_id INTEGER NOT NULL REFERENCES product_types(id),
    PRIMARY KEY (epd_document_id, product_type_id)
);

CREATE TABLE IF NOT EXISTS competitor_products (
    id               INTEGER PRIMARY KEY,
    family_id        INTEGER NOT NULL REFERENCES product_families(id),
    competitor_brand TEXT NOT NULL,
    product_name     TEXT NOT NULL,
    declared_unit    TEXT NOT NULL,
    layer_thickness  NUMERIC,
    density          NUMERIC,
    status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published'))
);

CREATE TABLE IF NOT EXISTS competitor_impact_records (
    id                    INTEGER PRIMARY KEY,
    competitor_product_id INTEGER NOT NULL REFERENCES competitor_products(id),
    scenario_position     INTEGER NOT NULL CHECK (scenario_position IN (1,2,3)),
    module_code           TEXT NOT NULL CHECK (module_code IN ('A1-A3','A4','A5','C1','C2','C3','C4','D')),
    value                 NUMERIC NOT NULL,
    UNIQUE (competitor_product_id, scenario_position, module_code)
);

CREATE TABLE IF NOT EXISTS revisions (
    id            INTEGER PRIMARY KEY,
    module_id     TEXT REFERENCES modules(id),
    published_by  TEXT NOT NULL,
    published_at  TEXT NOT NULL,
    summary       TEXT NOT NULL,
    snapshot_path TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aria_welcome_chips (
    id         INTEGER PRIMARY KEY,
    module_id  TEXT NOT NULL REFERENCES modules(id),
    question   TEXT NOT NULL,
    label      TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);
"""

# Static module configuration - not "CSV product data", this is the platform
# reference config every product_families row needs to point at (module_id
# FK). Matches the real CO2 Compass module folders 1:1. Seeded once; safe to
# re-run (INSERT OR IGNORE).
MODULES_SEED = [
    # id,            name,           output_path,      epd_subfolder,     image_convention, data_source_type
    ("boden",        "Boden",        "boden/",         "epd/",            "family",  "declared"),
    ("wall",         "Wall",         "wall/",           "report/",         "per-type", "declared"),
    ("ceiling",      "Ceiling",      "ceiling/",        "lca-specific/",   "family",  "declared"),
    ("clean-room",   "Clean Room",   "clean-room/",     "lca-specific/",   "per-type", "declared"),
    ("stutzen",      "Stutzen",      "stutzen/",        "report/",         "family",  "modeled"),
    ("other",        "Other",        "other/",          "epds/",           "family",  "declared"),
    ("competitor",   "Competitor",   "competitor/",     "n/a",             "family",  "declared"),
]


def get_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _seed_modules(conn: sqlite3.Connection):
    conn.executemany(
        """INSERT OR IGNORE INTO modules
           (id, name, output_path, epd_subfolder, image_convention, data_source_type)
           VALUES (?, ?, ?, ?, ?, ?)""",
        MODULES_SEED,
    )


def init_db():
    conn = get_connection()
    try:
        conn.executescript(SCHEMA)
        _seed_modules(conn)
        conn.commit()
    finally:
        conn.close()


def list_modules() -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT id, name, output_path, epd_subfolder, image_convention, data_source_type
               FROM modules ORDER BY id"""
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def list_product_families() -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT id, module_id, slug, display_name, status, updated_at
               FROM product_families ORDER BY module_id, slug"""
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
