#!/usr/bin/env python3
"""
Deployment-Utility für die Lindner Leistungs-WebApp. Nur Python-Standardbibliothek.

Baut das Frontend (build.py) und prüft das Ergebnis. Startet, stoppt oder
verändert NICHTS am laufenden Server, der Datenbank oder Task Scheduler -
das bleibt manuelle Handarbeit des Betreibers (siehe PRODUCTION_SETUP.md).
deploy.py ist ein Orchestrierungs-Werkzeug, kein Build-System - die eigentliche
Build-Logik lebt ausschließlich in build.py.

Aufruf (aus dem Projekt-Root):   python deploy.py
"""
import sys

# stdout ohne UTF-8-Konsole (z. B. cp1252 unter Windows) crasht sonst an den
# Haekchen/Kreuzen unten mit UnicodeEncodeError.
if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

import build  # lokales build.py im selben Verzeichnis - liefert build() und DIST

# Platzhalter aus template.html; falls einer davon im fertigen HTML übrig
# bleibt, wurde er nicht ersetzt - klares Zeichen für einen kaputten Build.
PLACEHOLDERS = (
    "/* {{WEBFONTS}} */",
    "/* {{STYLES}} */",
    "/* {{FONT}} */",
    "/* {{LOGO}} */",
    "/* {{APP}} */",
)


def fail(message: str) -> None:
    print(f"✗ {message}")
    sys.exit(1)


def run_build() -> None:
    """Ruft build.build() auf - dieselbe Logik wie 'python build.py'."""
    try:
        build.build()
    except FileNotFoundError as e:
        fail(f"Build fehlgeschlagen: {e}")
    except Exception as e:
        # deploy.py darf bei einem unerwarteten Build-Fehler nicht so tun,
        # als sei alles bereit - lieber laut abbrechen als still weiterlaufen.
        fail(f"Build fehlgeschlagen (unerwarteter Fehler): {e}")
    print("✓ Frontend built successfully")


def verify_output() -> None:
    """Prüft dist/index.html: existiert, nicht leer, keine offenen Platzhalter."""
    dist_index = build.DIST / "index.html"

    if not dist_index.exists():
        fail(f"dist/index.html fehlt nach dem Build ({dist_index})")

    html = dist_index.read_text(encoding="utf-8")
    if not html.strip():
        fail("dist/index.html ist leer")

    leftover = [p for p in PLACEHOLDERS if p in html]
    if leftover:
        fail("dist/index.html enthält nicht ersetzte Platzhalter: " + ", ".join(leftover))

    print("✓ dist/index.html verified")


def main() -> None:
    run_build()
    verify_output()
    print("✓ Ready for deployment")
    print()
    print("Next step:")
    print("  Restart the backend (or reboot the production machine).")


if __name__ == "__main__":
    main()
