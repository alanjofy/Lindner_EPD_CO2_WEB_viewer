# Lindner Leistungs-WebApp

V2: statisches Frontend + Python-Backend (nur Standardbibliothek, SQLite).

## Starten
    start.bat

Baut Frontend, legt beim ersten Start die Datenbank an (Import aus `src/leistungen.json`) und startet den Server auf http://localhost:8080.

## Struktur
- `src/`               Frontend-Quellen (Template, CSS, JS, Fonts, Logo)
- `src/leistungen.json` Ursprungsdaten, nur für Erstimport (`backend/migrate_data.py`) – danach ist die DB die Quelle der Wahrheit
- `src/svg/`           Ursprungs-Icons, nur für Erstimport
- `build.py`           Bündelt `src/*` zu `dist/index.html` (kein Daten-Embedding mehr, Leistungen kommen zur Laufzeit von der API)
- `backend/`           HTTP-Server (`server.py`), SQLite (`db.py`), Mailversand (`mailer.py`), Admin-HTML (`admin_html.py`), Auth (`auth.py`), Konfiguration (`config.py`)
- `backend/data/app.db` Datenbank (generiert, Quelle der Wahrheit für Leistungen + Anfragen)
- `backend/svg/`       Ausgelieferte Icons (generiert von `migrate_data.py`)

## Inhalte pflegen
Über das Admin-Interface: http://localhost:8080/admin (Basic Auth).
Änderungen sind sofort live – kein Rebuild nötig.

Zugangsdaten: `ADMIN_USER`/`ADMIN_PASSWORD` als Umgebungsvariable setzen (z. B. per `setx`). Ohne gesetztes Passwort startet der Server nicht, außer `APP_DEBUG=1` ist gesetzt (dann Default admin/admin, nur für lokale Entwicklung).

E-Mail-Versand von Anfragen (optional): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `MAIL_TO` setzen. Ohne SMTP-Konfiguration werden Anfragen trotzdem in der DB gespeichert.

## Frontend neu bauen
    python build.py

→ erzeugt `dist/index.html`. Nötig nach Änderungen an `src/template.html`, `src/styles.css`, `src/app.js`, Fonts oder Logo – NICHT nötig nach Leistungs-Änderungen (die laufen über die DB/Admin-Interface).

## Wichtig
- `dist/index.html` NICHT direkt bearbeiten – wird überschrieben!
- `backend/` nutzt ausschließlich die Python-Standardbibliothek (kein `pip install`).
