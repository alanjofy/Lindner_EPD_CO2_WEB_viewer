#!/usr/bin/env python3
"""
Einmalskript: importiert src/leistungen.json + src/svg/*.svg in die SQLite-DB
des Backends. Nur Python-Standardbibliothek.

Aufruf (aus dem Projekt-Root):   python -m backend.migrate_data

Nach dem Lauf ist die DB (backend/data/app.db) die alleinige Quelle der
Wahrheit. src/leistungen.json wird danach nicht mehr benötigt und kann
gelöscht werden (Kopie ggf. extern aufbewahren). Für eine Neuinstallation
die externe Kopie nach src/leistungen.json zurücklegen und dieses Skript
erneut ausführen.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
SRC = ROOT / "src"
SVG_SRC_DIR = SRC / "leistungen.json"  # nur zur Pfadableitung unten
SVG_DIR = SRC / "svg"
SVG_DEST_DIR = Path(__file__).parent / "svg"

# Farbverläufe pro Gruppe (erster Buchstabe des Codes) – identisch zu build.py,
# da die SVGs weiterhin mit fertigem Gradient ausgeliefert werden (die
# WebApp bindet sie künftig per <img src="/svg/<code>.svg"> statt inline ein,
# darum reicht ein statischer Gradient pro Datei, keine ID-Kollisionsgefahr
# mehr wie bei mehrfach inline geklonten SVGs).
PALETTES = {
    "A": ("#657F89", "#356271"),
    "B": ("#356271", "#244C5A"),
    "C": ("#356271", "#044459"),
    "D": ("#244C5A", "#044459"),
    "E": ("#044459", "#022E3D"),
}


def safe_id(code: str) -> str:
    return code.replace(".", "_")


def gradient_def(code: str) -> str:
    c1, c2 = PALETTES.get(code[0], PALETTES["A"])
    sid = safe_id(code)
    return (
        f'<linearGradient id="g{sid}" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{c1}"/>'
        f'<stop offset="100%" stop-color="{c2}"/>'
        f"</linearGradient>"
    )


def build_svg(code: str) -> str:
    path = SVG_DIR / f"{code}.svg"
    if not path.exists():
        raise FileNotFoundError(f"SVG fehlt: {path}")
    svg = path.read_text(encoding="utf-8").strip()
    return svg.replace("<!--GRADIENT-->", gradient_def(code))


def main():
    from . import db

    db.init_db()

    existing = db.list_leistungen("de")
    if existing and "--force" not in sys.argv:
        print(
            f"✗ Abbruch: {db.DB_PATH} enthält bereits {len(existing)} Leistung(en).\n"
            f"  Dieses Skript ist nur für die einmalige Erstbefüllung einer leeren\n"
            f"  Datenbank gedacht. Ein erneuter Lauf würde im Admin-Bereich gepflegte\n"
            f"  Inhalte überschreiben.\n"
            f"  Falls du das wirklich willst, rufe erneut mit --force auf."
        )
        sys.exit(1)

    src_path = SRC / "leistungen.json"
    if not src_path.exists():
        print(f"✗ Abbruch: {src_path} nicht gefunden (wird nur für die Erstbefüllung benötigt).")
        sys.exit(1)

    leistungen = json.loads(src_path.read_text(encoding="utf-8"))
    SVG_DEST_DIR.mkdir(parents=True, exist_ok=True)

    seen = set()
    for order, item in enumerate(leistungen):
        code = item["code"]
        if code in seen:
            raise ValueError(f"Doppelter Code in leistungen.json: {code}")
        seen.add(code)

        svg_content = build_svg(code)
        (SVG_DEST_DIR / f"{code}.svg").write_text(svg_content, encoding="utf-8")

        db.upsert_leistung(
            {
                "code": code,
                "icon": item["icon"],
                "title": item["title"],
                "details": item["details"],
                "result": item["result"],
                "depts": item.get("depts", []),
                "requires": item.get("requires", []),
                "svg_filename": f"{code}.svg",
            },
            sort_order=order,
            lang="de",
            status="reviewed",
        )

    print(f"✓ {len(leistungen)} Leistungen importiert nach {db.DB_PATH}")
    print(f"✓ {len(leistungen)} SVGs geschrieben nach {SVG_DEST_DIR}")


if __name__ == "__main__":
    main()
