"""
Konfiguration aus Umgebungsvariablen. Nur Python-Standardbibliothek.

Für lokale Entwicklung greifen Default-Werte. ADMIN_PASSWORD ist NICHT
erforderlich, damit der Prozess startet - das öffentliche Frontend, die
API und statische Assets laufen unabhängig davon. Fehlt ADMIN_PASSWORD,
bleibt lediglich das Admin-Interface (/admin*) deaktiviert (503, siehe
server.py:_require_auth); für echten Admin-Zugriff muss ADMIN_PASSWORD
(und optional ADMIN_USER) als Umgebungsvariable vergeben werden.
"""
import os

APP_DEBUG = os.environ.get("APP_DEBUG", "") == "1"

ADMIN_USER = os.environ.get("ADMIN_USER", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin" if APP_DEBUG else "")

SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USER = os.environ.get("SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
MAIL_FROM = os.environ.get("MAIL_FROM", "webapp@lindner-group.com")
MAIL_TO = os.environ.get("MAIL_TO", "nachhaltiges.bauen@lindner-group.com")

HOST = os.environ.get("APP_HOST", "0.0.0.0")
PORT = int(os.environ.get("APP_PORT", "8080"))
