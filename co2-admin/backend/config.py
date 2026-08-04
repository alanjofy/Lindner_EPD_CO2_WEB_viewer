"""
Konfiguration aus Umgebungsvariablen. Nur Python-Standardbibliothek.

Eigener Namespace (CO2ADMIN_*), bewusst getrennt von Service Hub's
Variablen (ADMIN_USER/ADMIN_PASSWORD/...) - co2-admin ist ein eigener,
unabhaengiger Prozess und soll sich nicht versehentlich dieselben
Zugangsdaten wie Service Hub teilen, nur weil beide lokal auf derselben
Maschine laufen.

Fuer lokale Entwicklung greifen Default-Werte. CO2ADMIN_ADMIN_PASSWORD
ist NICHT erforderlich, damit der Prozess startet - fehlt sie, bleibt
lediglich das Admin-Interface deaktiviert (503, siehe server.py:_require_auth).
"""
import os

APP_DEBUG = os.environ.get("CO2ADMIN_APP_DEBUG", "") == "1"

ADMIN_USER = os.environ.get("CO2ADMIN_ADMIN_USER", "admin")
ADMIN_PASSWORD = os.environ.get("CO2ADMIN_ADMIN_PASSWORD", "admin" if APP_DEBUG else "")

HOST = os.environ.get("CO2ADMIN_HOST", "0.0.0.0")
PORT = int(os.environ.get("CO2ADMIN_PORT", "8090"))
