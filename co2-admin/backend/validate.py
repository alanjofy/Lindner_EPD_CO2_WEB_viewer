"""
Read-only Pre-Publish-Validierung. Prueft admin.db auf genau die
Fehlerklassen, die diese Sitzung real aufgetreten sind:

- Canonical-Slug-Kollisionen (zwei Familien/Types, die sich nur durch
  Gross-/Kleinschreibung oder Whitespace unterscheiden) - dieselbe
  Bug-Klasse, die die Spelling-Mismatch-Probleme in Clean Room verursacht
  hat, bevor sie diese Woche von Hand gefixt wurden. UNIQUE(slug) faengt
  nur exakte Duplikate, nicht diese Variante.
- Published-Zeilen ohne die Daten, die sie eigentlich veroeffentlichen
  sollen (Type ohne Scenarios, Scenario ohne Impact Records) - wuerden
  als leere/fehlende Spalten in den generierten CSVs landen.

Aendert nichts an admin.db oder den echten CSVs - nur Lesezugriffe.
"""
import re

from . import db


def _canonical(slug: str) -> str:
    return re.sub(r"\s+", "", slug.strip().lower())


def validate_module(module_id: str) -> list[dict]:
    findings = []
    conn = db.get_connection()
    try:
        families = conn.execute(
            "SELECT id, slug, status FROM product_families WHERE module_id = ?", (module_id,)
        ).fetchall()

        seen_family_canonical = {}
        for fam in families:
            key = _canonical(fam["slug"])
            if key in seen_family_canonical:
                findings.append({
                    "severity": "error", "code": "duplicate_family_slug",
                    "message": f"Families '{seen_family_canonical[key]}' and '{fam['slug']}' collide once "
                               f"case/whitespace is ignored - script.js's canonicalHeader() would treat them "
                               f"as the same product family.",
                })
            else:
                seen_family_canonical[key] = fam["slug"]

            types = conn.execute(
                "SELECT id, slug, status FROM product_types WHERE family_id = ?", (fam["id"],)
            ).fetchall()

            seen_type_canonical = {}
            for t in types:
                key = _canonical(t["slug"])
                if key in seen_type_canonical:
                    findings.append({
                        "severity": "error", "code": "duplicate_type_slug",
                        "message": f"In family '{fam['slug']}': product types '{seen_type_canonical[key]}' and "
                                   f"'{t['slug']}' collide once case/whitespace is ignored.",
                    })
                else:
                    seen_type_canonical[key] = t["slug"]

                if t["status"] != "published":
                    continue

                scenarios = conn.execute(
                    "SELECT id, position, name, status FROM scenarios WHERE product_type_id = ?", (t["id"],)
                ).fetchall()
                if not scenarios:
                    findings.append({
                        "severity": "error", "code": "published_type_no_scenarios",
                        "message": f"'{fam['slug']} / {t['slug']}' is published but has no scenarios - it "
                                   f"would publish with every impact column blank.",
                    })
                    continue

                for s in scenarios:
                    if s["status"] != "published":
                        continue
                    (impact_count,) = conn.execute(
                        "SELECT COUNT(*) FROM impact_records WHERE scenario_id = ?", (s["id"],)
                    ).fetchone()
                    if impact_count == 0:
                        findings.append({
                            "severity": "warning", "code": "published_scenario_no_impacts",
                            "message": f"'{fam['slug']} / {t['slug']}' scenario '{s['name']}' (position "
                                       f"{s['position']}) is published but has no impact values.",
                        })

                (epd_count,) = conn.execute(
                    "SELECT COUNT(*) FROM epd_product_links WHERE product_type_id = ?", (t["id"],)
                ).fetchone()
                if epd_count == 0:
                    findings.append({
                        "severity": "info", "code": "published_type_no_epd",
                        "message": f"'{fam['slug']} / {t['slug']}' has no linked EPD document - "
                                   f"filename.csv's lca-specific column will publish blank for this row.",
                    })
    finally:
        conn.close()

    order = {"error": 0, "warning": 1, "info": 2}
    findings.sort(key=lambda f: order[f["severity"]])
    return findings
