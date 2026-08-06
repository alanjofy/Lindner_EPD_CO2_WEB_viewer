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
    lca_report_subfolder TEXT,
    image_convention  TEXT NOT NULL CHECK (image_convention IN ('family','per-type')),
    data_source_type  TEXT NOT NULL CHECK (data_source_type IN ('declared','modeled')),
    cover_image_asset_id INTEGER REFERENCES media_assets(id)
);

CREATE TABLE IF NOT EXISTS media_assets (
    id           INTEGER PRIMARY KEY,
    filename     TEXT NOT NULL,
    checksum     TEXT NOT NULL,
    mime_type    TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('product-image','epd-pdf','family-image','module-cover','lca-report-pdf')),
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
    variant         TEXT NOT NULL DEFAULT '',
    declared_unit   TEXT NOT NULL,
    weight_value    NUMERIC,
    weight_display  TEXT,
    weight_unit     TEXT,
    dimension_note  TEXT,
    layer_thickness NUMERIC,
    density         NUMERIC,
    image_asset_id  INTEGER REFERENCES media_assets(id),
    lca_report_asset_id INTEGER REFERENCES media_assets(id),
    status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    updated_by      TEXT,
    updated_at      TEXT NOT NULL,
    published_at    TEXT,
    UNIQUE (family_id, slug, variant)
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
    name         TEXT,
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
    product_family   TEXT,
    competitor_brand TEXT NOT NULL,
    product_name     TEXT NOT NULL,
    declared_unit    TEXT NOT NULL,
    layer_thickness  NUMERIC,
    density          NUMERIC,
    scenario_1_name  TEXT,
    scenario_2_name  TEXT,
    scenario_3_name  TEXT,
    epd_pdf_filename    TEXT,
    epd_issue_date      TEXT,
    epd_valid_to        TEXT,
    image_filename      TEXT,
    lca_report_filename TEXT,
    a1c4_total_1     NUMERIC,
    a1c4_total_2     NUMERIC,
    a1c4_total_3     NUMERIC,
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
    # id,            name,           output_path,      epd_subfolder,     lca_report_subfolder, image_convention, data_source_type
    ("boden",        "Boden",        "boden/",         "epd/",            "reports/", "family",  "declared"),
    # epd_subfolder was "report/" - wrong: wall/epd/ holds the real EPD PDFs
    # (matched from pdf_map.csv's "epd" column), wall/report/ holds a
    # separate per-product LCA report (types.csv's "lca" column) - same
    # two-document split as Boden, confirmed against the real folders and
    # wall/script.js's own buildPath("epd", ...) / buildPath("report", ...) calls.
    ("wall",         "Wall",         "wall/",           "epd/",            "report/", "per-type", "declared"),
    ("ceiling",      "Ceiling",      "ceiling/",        "lca-specific/",   None,       "family",  "declared"),
    ("clean-room",   "Clean Room",   "clean-room/",     "lca-specific/",   None,       "per-type", "declared"),
    ("stutzen",      "Stutzen",      "stutzen/",        "report/",         None,       "family",  "modeled"),
    ("other",        "Other",        "other/",          "epds/",           None,       "family",  "declared"),
    ("competitor",   "Competitor",   "competitor/",     "n/a",             None,       "family",  "declared"),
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
           (id, name, output_path, epd_subfolder, lca_report_subfolder, image_convention, data_source_type)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        MODULES_SEED,
    )
    # MODULES_SEED is static platform reference config, not admin-editable
    # data (see the docstring above) - unlike product data, it's always
    # safe to resync an existing row to the current MODULES_SEED values.
    # INSERT OR IGNORE alone only helps a module that didn't exist yet;
    # this UPDATE is what lets a correction to MODULES_SEED (e.g. wall's
    # epd_subfolder/lca_report_subfolder fix) actually reach an admin.db
    # that already had the old, wrong values.
    conn.executemany(
        """UPDATE modules SET name = ?, output_path = ?, epd_subfolder = ?,
               lca_report_subfolder = ?, image_convention = ?, data_source_type = ?
           WHERE id = ?""",
        [(name, output_path, epd_subfolder, lca_report_subfolder, image_convention, data_source_type, module_id)
         for module_id, name, output_path, epd_subfolder, lca_report_subfolder, image_convention, data_source_type in MODULES_SEED],
    )


def init_db():
    conn = get_connection()
    try:
        conn.executescript(SCHEMA)
        _migrate_schema(conn)
        _seed_modules(conn)
        conn.commit()
    finally:
        conn.close()


def _migrate_schema(conn: sqlite3.Connection) -> None:
    """CREATE TABLE IF NOT EXISTS only helps a fresh admin.db - an
    existing one keeps its old column set. Additive, idempotent ALTER
    TABLEs for schema changes made after a database already existed;
    each one is a no-op (caught OperationalError) once applied."""
    try:
        conn.execute("ALTER TABLE scenario_i18n ADD COLUMN name TEXT")
    except sqlite3.OperationalError:
        pass  # column already exists
    try:
        # Clean Room's product identity is 2-level (family/type). Boden (and
        # potentially other modules) are 3-level (family/type/variant).
        # NOT NULL-backfilled to '' (not left NULL) below, because SQLite
        # treats every NULL as distinct for UNIQUE purposes - a nullable
        # variant would silently defeat the (family_id, slug, variant)
        # uniqueness guard for every 2-level module (Clean Room included).
        conn.execute("ALTER TABLE product_types ADD COLUMN variant TEXT")
    except sqlite3.OperationalError:
        pass  # column already exists
    conn.execute("UPDATE product_types SET variant = '' WHERE variant IS NULL")
    try:
        conn.execute("ALTER TABLE modules ADD COLUMN lca_report_subfolder TEXT")
    except sqlite3.OperationalError:
        pass  # column already exists
    try:
        # 1:1-per-type asset, same cardinality as image_asset_id - Boden's
        # pdf_map.csv has exactly one LCA report PDF per product variant,
        # a different document from epd.csv's EPD PDF (see
        # _migrate_media_kind_check() for why it needs its own media kind).
        conn.execute("ALTER TABLE product_types ADD COLUMN lca_report_asset_id INTEGER REFERENCES media_assets(id)")
    except sqlite3.OperationalError:
        pass  # column already exists
    _migrate_media_kind_check(conn)
    _migrate_product_type_unique(conn)
    # Competitor: publish-only for now (no CRUD/UI yet, see the module
    # rollout notes) - plain pass-through text columns rather than the
    # media_assets/epd_documents machinery, since none of the competitor
    # brand PDFs/images exist on disk yet to register. product_family
    # holds the CSV's own second identity level (division is the family;
    # competitor_products has no room for a 3rd level otherwise).
    # Scenario names are stored flat (no scenarios/scenario_i18n table
    # involvement) - competitor entries have no narrative descriptions,
    # only names, so the full scenario/i18n apparatus would be unused.
    for column, ddl in (
        ("product_family", "TEXT"),
        ("scenario_1_name", "TEXT"), ("scenario_2_name", "TEXT"), ("scenario_3_name", "TEXT"),
        ("epd_pdf_filename", "TEXT"), ("epd_issue_date", "TEXT"), ("epd_valid_to", "TEXT"),
        ("image_filename", "TEXT"), ("lca_report_filename", "TEXT"),
        # (A1-C4) is stored verbatim from the source, not derived by
        # summing the 7 modules at publish time: for ~12 rows the source's
        # own total doesn't match a standard EN15804 A1-A3+A4+A5+C1+C2+C3+C4
        # sum by far more than rounding noise (up to ~50% off), and
        # competitor_script.js reads this column directly (not client-side
        # recomputed) - re-deriving it would silently change a declared
        # environmental figure without knowing the source's own method.
        ("a1c4_total_1", "NUMERIC"), ("a1c4_total_2", "NUMERIC"), ("a1c4_total_3", "NUMERIC"),
    ):
        try:
            conn.execute(f"ALTER TABLE competitor_products ADD COLUMN {column} {ddl}")
        except sqlite3.OperationalError:
            pass  # column already exists


def _migrate_media_kind_check(conn: sqlite3.Connection) -> None:
    """SQLite has no ALTER TABLE ... ADD COLUMN equivalent for widening a
    CHECK constraint, so an admin.db created before 'lca-report-pdf' existed
    needs the table rebuilt: rename, recreate with the new CHECK, copy rows,
    drop the old one. No-ops on a fresh DB (SCHEMA above already includes
    'lca-report-pdf') and on an already-migrated one."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'media_assets'"
    ).fetchone()
    if not row or "lca-report-pdf" in row["sql"]:
        return
    # legacy_alter_table avoids SQLite's "smart rename" rewriting the
    # REFERENCES media_assets(id) text baked into product_types/epd_documents'
    # own schema to point at the temporary name; foreign_keys=OFF avoids a
    # spurious FK error while the referenced table briefly doesn't exist
    # under its real name. Both restored in the finally block. PRAGMA
    # foreign_keys is a no-op inside an open transaction, so commit first.
    conn.commit()
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.execute("PRAGMA legacy_alter_table = ON")
    try:
        conn.execute("ALTER TABLE media_assets RENAME TO media_assets_pre_lca_report")
        conn.execute("""
            CREATE TABLE media_assets (
                id           INTEGER PRIMARY KEY,
                filename     TEXT NOT NULL,
                checksum     TEXT NOT NULL,
                mime_type    TEXT NOT NULL,
                kind         TEXT NOT NULL CHECK (kind IN ('product-image','epd-pdf','family-image','module-cover','lca-report-pdf')),
                module_id    TEXT REFERENCES modules(id),
                storage_path TEXT NOT NULL,
                uploaded_by  TEXT,
                uploaded_at  TEXT NOT NULL
            )
        """)
        conn.execute("""
            INSERT INTO media_assets (id, filename, checksum, mime_type, kind, module_id, storage_path, uploaded_by, uploaded_at)
            SELECT id, filename, checksum, mime_type, kind, module_id, storage_path, uploaded_by, uploaded_at
            FROM media_assets_pre_lca_report
        """)
        conn.execute("DROP TABLE media_assets_pre_lca_report")
        conn.commit()
    finally:
        conn.execute("PRAGMA legacy_alter_table = OFF")
        conn.execute("PRAGMA foreign_keys = ON")


def _migrate_product_type_unique(conn: sqlite3.Connection) -> None:
    """Same rebuild reasoning as _migrate_media_kind_check(): SQLite can't
    ALTER a UNIQUE constraint, so widening product_types' uniqueness from
    (family_id, slug) to (family_id, slug, variant) - needed once a second
    module has multiple variants under the same slug - means rebuilding the
    table. No-ops on a fresh DB or an already-migrated one."""
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'product_types'"
    ).fetchone()
    if not row or "UNIQUE (family_id, slug, variant)" in row["sql"]:
        return
    # PRAGMA foreign_keys is a no-op while a transaction is already open
    # (e.g. from the UPDATE just above in _migrate_schema) - commit first
    # so it actually takes effect before the rename/create/drop below.
    conn.commit()
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.execute("PRAGMA legacy_alter_table = ON")
    try:
        conn.execute("ALTER TABLE product_types RENAME TO product_types_pre_variant_unique")
        conn.execute("""
            CREATE TABLE product_types (
                id              INTEGER PRIMARY KEY,
                family_id       INTEGER NOT NULL REFERENCES product_families(id),
                slug            TEXT NOT NULL,
                variant         TEXT NOT NULL DEFAULT '',
                declared_unit   TEXT NOT NULL,
                weight_value    NUMERIC,
                weight_display  TEXT,
                weight_unit     TEXT,
                dimension_note  TEXT,
                layer_thickness NUMERIC,
                density         NUMERIC,
                image_asset_id  INTEGER REFERENCES media_assets(id),
                lca_report_asset_id INTEGER REFERENCES media_assets(id),
                status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
                updated_by      TEXT,
                updated_at      TEXT NOT NULL,
                published_at    TEXT,
                UNIQUE (family_id, slug, variant)
            )
        """)
        conn.execute("""
            INSERT INTO product_types
                (id, family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit,
                 dimension_note, layer_thickness, density, image_asset_id, lca_report_asset_id,
                 status, updated_by, updated_at, published_at)
            SELECT id, family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit,
                   dimension_note, layer_thickness, density, image_asset_id, lca_report_asset_id,
                   status, updated_by, updated_at, published_at
            FROM product_types_pre_variant_unique
        """)
        conn.execute("DROP TABLE product_types_pre_variant_unique")
        conn.commit()
    finally:
        conn.execute("PRAGMA legacy_alter_table = OFF")
        conn.execute("PRAGMA foreign_keys = ON")


def get_module(module_id: str) -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT id, name, output_path, epd_subfolder, image_convention, data_source_type
               FROM modules WHERE id = ?""",
            (module_id,),
        ).fetchone()
        return dict(row) if row else None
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


class DuplicateFamilyError(Exception):
    """UNIQUE(module_id, slug) verletzt - derselbe Fehlerklasse, die die
    Spelling-Mismatch-Bugs verursacht hat, die diese Woche von Hand in
    Clean Room gefixt wurden. Hier schlaegt sie jetzt beim Schreiben fehl,
    nicht erst beim Rendern."""


class FamilyHasProductTypesError(Exception):
    """Delete verweigert, solange die Family noch Product Types hat -
    keine verwaisten Types, siehe Product-Design-Dokument."""


class UnknownModuleError(Exception):
    """module_id verweist auf keine bekannte Zeile in `modules` (FOREIGN KEY
    verletzt)."""


def list_product_families(module_id: str | None = None) -> list[dict]:
    conn = get_connection()
    try:
        if module_id:
            rows = conn.execute(
                """SELECT id, module_id, slug, display_name, image_asset_id, status, updated_by, updated_at
                   FROM product_families WHERE module_id = ? ORDER BY slug""",
                (module_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """SELECT id, module_id, slug, display_name, image_asset_id, status, updated_by, updated_at
                   FROM product_families ORDER BY module_id, slug"""
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_product_family(family_id: int) -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT id, module_id, slug, display_name, image_asset_id, status, updated_by, updated_at
               FROM product_families WHERE id = ?""",
            (family_id,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def create_product_family(module_id: str, slug: str, display_name: str, status: str, updated_by: str) -> int:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                """INSERT INTO product_families (module_id, slug, display_name, status, updated_by, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (module_id, slug, display_name, status, updated_by, _now_iso()),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicateFamilyError(f"A family named '{slug}' already exists in this module.") from e
            if "FOREIGN KEY" in str(e):
                raise UnknownModuleError(f"'{module_id}' is not a known module.") from e
            raise
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def update_product_family(family_id: int, slug: str, display_name: str, status: str, updated_by: str) -> bool:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                """UPDATE product_families
                   SET slug = ?, display_name = ?, status = ?, updated_by = ?, updated_at = ?
                   WHERE id = ?""",
                (slug, display_name, status, updated_by, _now_iso(), family_id),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicateFamilyError(f"A family named '{slug}' already exists in this module.") from e
            raise
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def delete_product_family(family_id: int) -> bool:
    conn = get_connection()
    try:
        (count,) = conn.execute(
            "SELECT COUNT(*) FROM product_types WHERE family_id = ?", (family_id,)
        ).fetchone()
        if count > 0:
            raise FamilyHasProductTypesError(
                f"Cannot delete: {count} product type(s) still belong to this family."
            )
        cur = conn.execute("DELETE FROM product_families WHERE id = ?", (family_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


class DuplicateTypeError(Exception):
    """UNIQUE(family_id, slug) verletzt."""


class TypeHasScenariosError(Exception):
    """Delete verweigert, solange der Product Type noch Scenarios (und damit
    Impact Records) hat - dieselbe Kein-Waisenkinder-Regel wie bei Families."""


class UnknownFamilyError(Exception):
    """family_id verweist auf keine bekannte Zeile in `product_families`."""


_PRODUCT_TYPE_COLUMNS = (
    "id, family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit, "
    "dimension_note, layer_thickness, density, image_asset_id, status, updated_by, "
    "updated_at, published_at"
)


def list_product_types(family_id: int | None = None) -> list[dict]:
    conn = get_connection()
    try:
        if family_id:
            rows = conn.execute(
                f"SELECT {_PRODUCT_TYPE_COLUMNS} FROM product_types WHERE family_id = ? ORDER BY slug",
                (family_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                f"SELECT {_PRODUCT_TYPE_COLUMNS} FROM product_types ORDER BY family_id, slug"
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_product_type(type_id: int) -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            f"SELECT {_PRODUCT_TYPE_COLUMNS} FROM product_types WHERE id = ?", (type_id,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def list_revisions(module_id: str | None = None) -> list[dict]:
    conn = get_connection()
    try:
        if module_id:
            rows = conn.execute(
                """SELECT id, module_id, published_by, published_at, summary, snapshot_path
                   FROM revisions WHERE module_id = ? ORDER BY published_at DESC""",
                (module_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """SELECT id, module_id, published_by, published_at, summary, snapshot_path
                   FROM revisions ORDER BY published_at DESC"""
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def find_family_by_slug(module_id: str, slug: str) -> dict | None:
    """Exact-match lookup (not canonical) - CSV import (Pass M) needs this
    to find-or-create rows from an uploaded products.csv."""
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT id, module_id, slug, display_name, image_asset_id, status, updated_by, updated_at
               FROM product_families WHERE module_id = ? AND slug = ?""",
            (module_id, slug),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def find_type_by_slug(family_id: int, slug: str, variant: str = "") -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            f"SELECT {_PRODUCT_TYPE_COLUMNS} FROM product_types WHERE family_id = ? AND slug = ? AND variant = ?",
            (family_id, slug, variant),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def find_types_by_slug_in_module(module_id: str, slug: str) -> list[dict]:
    """product_types.slug is only unique WITHIN a family (UNIQUE(family_id,
    slug)), but scenario_info.csv/module_info.csv key rows by "producttype"
    alone, with no family column - the same ambiguity migrate_clean_room.py
    silently accepted (it matches by slug equality while iterating
    products.csv, so a duplicate-slug-across-families case would attach to
    whichever type_id happened to be created last). CSV import (Pass M)
    surfaces this instead of guessing: callers check len() and treat >1 as
    an ambiguous-match warning rather than picking one."""
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT product_types.id, family_id, product_types.slug, product_types.variant, declared_unit,
                      weight_value, weight_display, weight_unit, dimension_note, layer_thickness, density,
                      product_types.image_asset_id, product_types.status, product_types.updated_by,
                      product_types.updated_at, published_at, pf.slug AS family_slug
               FROM product_types
               JOIN product_families pf ON pf.id = product_types.family_id
               WHERE pf.module_id = ? AND product_types.slug = ?""",
            (module_id, slug),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_scenario_by_position(product_type_id: int, position: int) -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, product_type_id, position, name, status FROM scenarios WHERE product_type_id = ? AND position = ?",
            (product_type_id, position),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def find_module_description(product_type_id: int, module_code: str) -> dict | None:
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, product_type_id, module_code FROM module_descriptions WHERE product_type_id = ? AND module_code = ?",
            (product_type_id, module_code),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def create_product_type(
    family_id: int, slug: str, declared_unit: str,
    weight_value, weight_display, weight_unit, dimension_note,
    layer_thickness, density, status: str, updated_by: str,
    variant: str = "",
) -> int:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                """INSERT INTO product_types
                   (family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit,
                    dimension_note, layer_thickness, density, status, updated_by, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (family_id, slug, variant, declared_unit, weight_value, weight_display, weight_unit,
                 dimension_note, layer_thickness, density, status, updated_by, _now_iso()),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicateTypeError(
                    f"A product type named '{slug}'" + (f" (variant '{variant}')" if variant else "")
                    + " already exists in this family."
                ) from e
            if "FOREIGN KEY" in str(e):
                raise UnknownFamilyError(f"Family {family_id} does not exist.") from e
            raise
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def update_product_type(
    type_id: int, slug: str, declared_unit: str,
    weight_value, weight_display, weight_unit, dimension_note,
    layer_thickness, density, status: str, updated_by: str,
    variant: str = "",
) -> bool:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                """UPDATE product_types
                   SET slug = ?, variant = ?, declared_unit = ?, weight_value = ?, weight_display = ?,
                       weight_unit = ?, dimension_note = ?, layer_thickness = ?, density = ?,
                       status = ?, updated_by = ?, updated_at = ?
                   WHERE id = ?""",
                (slug, variant, declared_unit, weight_value, weight_display, weight_unit, dimension_note,
                 layer_thickness, density, status, updated_by, _now_iso(), type_id),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicateTypeError(
                    f"A product type named '{slug}'" + (f" (variant '{variant}')" if variant else "")
                    + " already exists in this family."
                ) from e
            raise
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def delete_product_type(type_id: int) -> bool:
    conn = get_connection()
    try:
        (count,) = conn.execute(
            "SELECT COUNT(*) FROM scenarios WHERE product_type_id = ?", (type_id,)
        ).fetchone()
        if count > 0:
            raise TypeHasScenariosError(
                f"Cannot delete: {count} scenario(s) still belong to this product type."
            )
        cur = conn.execute("DELETE FROM product_types WHERE id = ?", (type_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


class DuplicatePositionError(Exception):
    """UNIQUE(product_type_id, position) verletzt - Position 1/2/3 ist pro
    Product Type bereits belegt."""


EN15804_MODULES = ("A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D")


def list_scenarios_with_impacts(product_type_id: int) -> list[dict]:
    """Scenarios eines Product Types, jedes mit seinem impacts-Dict
    (module_code -> value, nur belegte Module) fuer das Grid im Admin-UI."""
    conn = get_connection()
    try:
        scenarios = conn.execute(
            """SELECT id, product_type_id, position, name, status
               FROM scenarios WHERE product_type_id = ? ORDER BY position""",
            (product_type_id,),
        ).fetchall()
        out = []
        for s in scenarios:
            rows = conn.execute(
                "SELECT module_code, value FROM impact_records WHERE scenario_id = ?", (s["id"],)
            ).fetchall()
            i18n_rows = conn.execute(
                "SELECT lang, name, description, status FROM scenario_i18n WHERE scenario_id = ?", (s["id"],)
            ).fetchall()
            i18n = {lang: {"name": None, "description": None, "status": "missing"} for lang in VALID_LANG}
            for r in i18n_rows:
                i18n[r["lang"]] = {"name": r["name"], "description": r["description"], "status": r["status"]}
            out.append({**dict(s), "impacts": {r["module_code"]: r["value"] for r in rows}, "i18n": i18n})
        return out
    finally:
        conn.close()


def create_scenario(product_type_id: int, position: int, name: str, status: str) -> int:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                """INSERT INTO scenarios (product_type_id, position, name, status)
                   VALUES (?, ?, ?, ?)""",
                (product_type_id, position, name, status),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicatePositionError(f"Position {position} is already used by another scenario on this product type.") from e
            if "FOREIGN KEY" in str(e):
                raise UnknownProductTypeError(f"Product type {product_type_id} does not exist.") from e
            raise
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def update_scenario(scenario_id: int, name: str, status: str) -> bool:
    conn = get_connection()
    try:
        cur = conn.execute(
            "UPDATE scenarios SET name = ?, status = ? WHERE id = ?",
            (name, status, scenario_id),
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def delete_scenario(scenario_id: int) -> bool:
    """Loescht auch die zugehoerigen impact_records: sie haben keine
    eigenstaendige Bedeutung ausserhalb ihres Scenarios (anders als
    Product Types unter einer Family, die bewusst als Waisen-Guard
    blockiert werden) - ohne das wuerde FOREIGN KEY das DELETE ablehnen."""
    conn = get_connection()
    try:
        conn.execute("DELETE FROM impact_records WHERE scenario_id = ?", (scenario_id,))
        cur = conn.execute("DELETE FROM scenarios WHERE id = ?", (scenario_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


VALID_LANG = ("de", "en")
VALID_I18N_STATUS = ("missing", "draft", "reviewed")


def get_scenario_i18n(scenario_id: int) -> dict:
    """{lang: {name, description, status}} - immer beide Sprachen im
    Ergebnis, fehlende Zeilen als {"name": None, "description": None,
    "status": "missing"} (Default aus scenario_i18n.status), damit das UI
    nicht zwischen 'noch nie gespeichert' und 'leer gespeichert'
    unterscheiden muss. name ist die uebersetzte Scenario-Bezeichnung
    ("Wiederverwendung" fuer lang='de') - unabhaengig von scenarios.name,
    der sprachunabhaengigen Bezeichnung aus products.csv."""
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT lang, name, description, status FROM scenario_i18n WHERE scenario_id = ?",
            (scenario_id,),
        ).fetchall()
        out = {lang: {"name": None, "description": None, "status": "missing"} for lang in VALID_LANG}
        for r in rows:
            out[r["lang"]] = {"name": r["name"], "description": r["description"], "status": r["status"]}
        return out
    finally:
        conn.close()


def save_scenario_i18n(scenario_id: int, lang: str, name: str | None, description: str | None, status: str) -> None:
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO scenario_i18n (scenario_id, lang, name, description, status)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (scenario_id, lang) DO UPDATE SET
                 name = excluded.name, description = excluded.description, status = excluded.status""",
            (scenario_id, lang, name, description, status),
        )
        conn.commit()
    finally:
        conn.close()


MODULE_DESCRIPTION_FIELDS = ("general", "a1", "a2", "a3", "s1", "s2", "s3")


def list_module_descriptions(product_type_id: int) -> list[dict]:
    """Eine Zeile pro existierendem module_descriptions-Eintrag, mit i18n
    fuer beide Sprachen eingebettet (analog zu list_scenarios_with_impacts)."""
    conn = get_connection()
    try:
        mods = conn.execute(
            """SELECT id, product_type_id, module_code FROM module_descriptions
               WHERE product_type_id = ? ORDER BY id""",
            (product_type_id,),
        ).fetchall()
        out = []
        for m in mods:
            rows = conn.execute(
                "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ?", (m["id"],)
            ).fetchall()
            i18n = {lang: {f: None for f in MODULE_DESCRIPTION_FIELDS} | {"status": "missing"} for lang in VALID_LANG}
            for r in rows:
                i18n[r["lang"]] = {f: r[f] for f in MODULE_DESCRIPTION_FIELDS} | {"status": r["status"]}
            out.append({**dict(m), "i18n": i18n})
        return out
    finally:
        conn.close()


class DuplicateModuleDescriptionError(Exception):
    """UNIQUE(product_type_id, module_code) verletzt."""


class UnknownProductTypeError(Exception):
    """product_type_id verweist auf keine bekannte Zeile in `product_types`."""


def create_module_description(product_type_id: int, module_code: str) -> int:
    conn = get_connection()
    try:
        try:
            cur = conn.execute(
                "INSERT INTO module_descriptions (product_type_id, module_code) VALUES (?, ?)",
                (product_type_id, module_code),
            )
        except sqlite3.IntegrityError as e:
            if "UNIQUE" in str(e):
                raise DuplicateModuleDescriptionError(f"A description for module '{module_code}' already exists on this product type.") from e
            if "FOREIGN KEY" in str(e):
                raise UnknownProductTypeError(f"Product type {product_type_id} does not exist.") from e
            raise
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def get_module_description_i18n_row(module_description_id: int, lang: str) -> dict:
    """The 7 fields for one (module_description_id, lang), or all-None if
    no row exists yet. CSV import (Pass M) reads this before writing so a
    blank cell in an uploaded row can be merged against the existing
    value instead of blanking it out - save_module_description_i18n()
    itself upserts all 7 fields unconditionally, it has no per-field
    merge behavior of its own."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM module_descriptions_i18n WHERE module_description_id = ? AND lang = ?",
            (module_description_id, lang),
        ).fetchone()
        if row:
            return {f: row[f] for f in MODULE_DESCRIPTION_FIELDS}
        return {f: None for f in MODULE_DESCRIPTION_FIELDS}
    finally:
        conn.close()


def save_module_description_i18n(module_description_id: int, lang: str, fields: dict, status: str) -> None:
    columns = ", ".join(MODULE_DESCRIPTION_FIELDS)
    placeholders = ", ".join("?" for _ in MODULE_DESCRIPTION_FIELDS)
    updates = ", ".join(f"{f} = excluded.{f}" for f in MODULE_DESCRIPTION_FIELDS)
    values = [fields.get(f) for f in MODULE_DESCRIPTION_FIELDS]
    conn = get_connection()
    try:
        conn.execute(
            f"""INSERT INTO module_descriptions_i18n (module_description_id, lang, {columns}, status)
                VALUES (?, ?, {placeholders}, ?)
                ON CONFLICT (module_description_id, lang) DO UPDATE SET {updates}, status = excluded.status""",
            [module_description_id, lang, *values, status],
        )
        conn.commit()
    finally:
        conn.close()


def delete_module_description(module_description_id: int) -> bool:
    conn = get_connection()
    try:
        conn.execute(
            "DELETE FROM module_descriptions_i18n WHERE module_description_id = ?", (module_description_id,)
        )
        cur = conn.execute("DELETE FROM module_descriptions WHERE id = ?", (module_description_id,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def get_type_module_id(type_id: int) -> str | None:
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT pf.module_id FROM product_types pt
               JOIN product_families pf ON pf.id = pt.family_id
               WHERE pt.id = ?""",
            (type_id,),
        ).fetchone()
        return row["module_id"] if row else None
    finally:
        conn.close()


def get_family_module_id(family_id: int) -> str | None:
    conn = get_connection()
    try:
        row = conn.execute("SELECT module_id FROM product_families WHERE id = ?", (family_id,)).fetchone()
        return row["module_id"] if row else None
    finally:
        conn.close()


def set_type_image(type_id: int, image_asset_id: int, updated_by: str) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE product_types SET image_asset_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
            (image_asset_id, updated_by, _now_iso(), type_id),
        )
        conn.commit()
    finally:
        conn.close()


def set_type_lca_report(type_id: int, lca_report_asset_id: int, updated_by: str) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE product_types SET lca_report_asset_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
            (lca_report_asset_id, updated_by, _now_iso(), type_id),
        )
        conn.commit()
    finally:
        conn.close()


def set_family_image(family_id: int, image_asset_id: int, updated_by: str) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE product_families SET image_asset_id = ?, updated_by = ?, updated_at = ? WHERE id = ?",
            (image_asset_id, updated_by, _now_iso(), family_id),
        )
        conn.commit()
    finally:
        conn.close()


def find_epd_document_by_media_asset(media_asset_id: int) -> dict | None:
    """CSV import (Pass M) needs this so re-importing the same filename.csv
    doesn't create a new epd_documents row every time - media.register()
    already dedupes the media_assets row itself by (module_id, filename,
    kind), but create_epd_document() always inserts a new row regardless."""
    conn = get_connection()
    try:
        row = conn.execute(
            """SELECT id, epd_number, issuing_program, issue_date, valid_to_date, status,
                      media_asset_id, updated_by, updated_at
               FROM epd_documents WHERE media_asset_id = ?""",
            (media_asset_id,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def create_epd_document(
    media_asset_id: int, epd_number, issuing_program, issue_date, valid_to_date, updated_by: str
) -> int:
    conn = get_connection()
    try:
        cur = conn.execute(
            """INSERT INTO epd_documents
               (epd_number, issuing_program, issue_date, valid_to_date, status, media_asset_id, updated_by, updated_at)
               VALUES (?, ?, ?, ?, 'uploaded', ?, ?, ?)""",
            (epd_number, issuing_program, issue_date, valid_to_date, media_asset_id, updated_by, _now_iso()),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def link_epd(epd_document_id: int, product_type_id: int) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO epd_product_links (epd_document_id, product_type_id) VALUES (?, ?)",
            (epd_document_id, product_type_id),
        )
        conn.commit()
    finally:
        conn.close()


def unlink_epd(epd_document_id: int, product_type_id: int) -> None:
    conn = get_connection()
    try:
        conn.execute(
            "DELETE FROM epd_product_links WHERE epd_document_id = ? AND product_type_id = ?",
            (epd_document_id, product_type_id),
        )
        conn.commit()
    finally:
        conn.close()


def list_epds_for_type(type_id: int) -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT ed.id, ed.epd_number, ed.issuing_program, ed.issue_date, ed.valid_to_date, ed.status,
                      ma.filename
               FROM epd_product_links epl
               JOIN epd_documents ed ON ed.id = epl.epd_document_id
               JOIN media_assets ma ON ma.id = ed.media_asset_id
               WHERE epl.product_type_id = ?""",
            (type_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def save_impact_records(scenario_id: int, values: dict) -> None:
    """values: {module_code: number|None}. None (leeres Feld im UI) loescht
    die Zeile statt sie mit NULL zu schreiben - impact_records.value ist
    NOT NULL, ein fehlender Wert bedeutet 'nicht deklariert', nicht 0."""
    conn = get_connection()
    try:
        for module_code, value in values.items():
            if module_code not in EN15804_MODULES:
                continue
            if value is None:
                conn.execute(
                    "DELETE FROM impact_records WHERE scenario_id = ? AND module_code = ?",
                    (scenario_id, module_code),
                )
            else:
                conn.execute(
                    """INSERT INTO impact_records (scenario_id, module_code, value)
                       VALUES (?, ?, ?)
                       ON CONFLICT (scenario_id, module_code) DO UPDATE SET value = excluded.value""",
                    (scenario_id, module_code, value),
                )
        conn.commit()
    finally:
        conn.close()
