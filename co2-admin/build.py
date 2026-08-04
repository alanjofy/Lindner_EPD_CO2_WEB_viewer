#!/usr/bin/env python3
"""
Build-Script fuer co2-admin. Nur Python-Standardbibliothek.

Aufruf:   python build.py
Ergebnis: dist/index.html

Quelldateien (in src/):
    template.html   HTML-Geruest mit Platzhaltern
    styles.css      gesamtes CSS
    app.js          gesamtes JavaScript

Selbes Platzhalter-Muster wie services/build.py ({{STYLES}}, {{APP}}),
nur ohne dessen Webfont-/Logo-Einbettung - hier (noch) nicht gebraucht.
"""
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def build():
    DIST.mkdir(exist_ok=True)

    template = (SRC / "template.html").read_text(encoding="utf-8")
    css = (SRC / "styles.css").read_text(encoding="utf-8")
    app_js = (SRC / "app.js").read_text(encoding="utf-8")

    html = template
    html = html.replace("/* {{STYLES}} */", css)
    html = html.replace("/* {{APP}} */", app_js)

    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")

    print(f"OK {out}")
    print(f"  {len(html):,} characters")


if __name__ == "__main__":
    try:
        build()
    except FileNotFoundError as e:
        raise SystemExit(f"Build failed: {e}")
