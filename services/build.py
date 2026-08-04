#!/usr/bin/env python3
"""
Build-Script für die Lindner Leistungs-WebApp.
Nur Python-Standardbibliothek.

Aufruf:   python build.py
Ergebnis: dist/index.html

Quelldateien (in src/):
    template.html      HTML-Gerüst mit Platzhaltern
    styles.css         gesamtes CSS
    app.js             gesamtes JavaScript (lädt Leistungen zur Laufzeit vom Backend)
    font.js            eingebettete Nunito-Schrift (Base64) – für PDF
    logo.js            eingebettetes Lindner-Logo (Base64) – für PDF

Hinweis: Leistungsdaten (leistungen.json) werden NICHT mehr hier eingebacken.
Seit dem Backend (backend/server.py + SQLite) liefert die App sie zur
Laufzeit über GET /api/leistungen aus; siehe backend/migrate_data.py für
den einmaligen Import von leistungen.json in die DB.
"""

import base64
from pathlib import Path

# --- Pfade -----------------------------------------------------------
ROOT = Path(__file__).parent
SRC = ROOT / "src"
FONTS_DIR = SRC / "fonts"
DIST = ROOT / "dist"

# Selbst gehostete Lindner-UI-Schriften (Web-Font).
# Ersetzt jede externe Font-CDN-Einbindung (DSGVO: keine IP-Übertragung
# an Dritte beim Seitenaufruf).
# Mehrere Schnitte teilen sich einen font-family-Namen (unterschiedliches
# font-weight je Datei), damit bestehende font-weight:700/800-Regeln
# automatisch den richtigen Schnitt greifen statt Browser-Fake-Bold.
WEBFONTS = [
    ("UniversLTPro", "UniversLTPro-45Light-VWTZ53DH.otf", "opentype", 300),
    ("UniversLTPro", "UniversLTPro-55Roman-MX3TQGEA.otf", "opentype", 400),
    ("UniversLTPro", "UniversLTPro-65Bold-6IBTMLLF.otf", "opentype", 700),
    ("Inter", "Inter-Regular-2CAK4GH5.woff2", "woff2", 400),
    ("Inter", "Inter-Bold-CHK3ZHYM.woff2", "woff2", 700),
]


def build_webfont_css() -> str:
    """Erzeugt @font-face-Regeln mit eingebetteten Base64-Fontdaten."""
    rules = []
    for family, filename, fmt, weight in WEBFONTS:
        path = FONTS_DIR / filename
        if not path.exists():
            raise FileNotFoundError(f"Web-Font fehlt: {path}")
        b64 = base64.b64encode(path.read_bytes()).decode("ascii")
        mime = "font/woff2" if fmt == "woff2" else "font/otf"
        rules.append(
            "@font-face{"
            f"font-family:'{family}';"
            "font-style:normal;"
            f"font-weight:{weight};"
            "font-display:swap;"
            f"src:url(data:{mime};base64,{b64}) format('{fmt}');"
            "}"
        )
    return "\n".join(rules)


def read_optional(path: Path, label: str, encoding: str = "ascii") -> str:
    """Liest eine optionale Datei; gibt '' zurück + Hinweis, falls sie fehlt."""
    if path.exists():
        return path.read_text(encoding=encoding)
    print(f"  ⚠ Hinweis: {path.name} fehlt – {label}")
    return ""


def build():
    DIST.mkdir(exist_ok=True)

    template = (SRC / "template.html").read_text(encoding="utf-8")
    webfont_css = build_webfont_css()
    css = (SRC / "styles.css").read_text(encoding="utf-8")
    app_js = (SRC / "app.js").read_text(encoding="utf-8")

    # Eingebettete Schrift + Logo (Base64) – optional
    font_js = read_optional(SRC / "font.js", "PDF nutzt Standard-Helvetica")
    logo_js = read_optional(SRC / "logo.js", "PDF nutzt Text-Fallback fürs Logo")

    # Platzhalter im Template ersetzen
    html = template
    html = html.replace("/* {{WEBFONTS}} */", webfont_css)
    html = html.replace("/* {{STYLES}} */", css)
    html = html.replace("/* {{FONT}} */", font_js)
    html = html.replace("/* {{LOGO}} */", logo_js)
    html = html.replace("/* {{APP}} */", app_js)

    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")

    print(f"✓ {out}")
    print(f"  {len(html):,} Zeichen")
    print("  Leistungsdaten werden zur Laufzeit vom Backend geladen (GET /api/leistungen)")


if __name__ == "__main__":
    try:
        build()
    except FileNotFoundError as e:
        raise SystemExit(f"✗ Build fehlgeschlagen: {e}")