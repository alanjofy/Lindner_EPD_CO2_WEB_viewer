"""
Konfiguration aus Umgebungsvariablen. Nur Python-Standardbibliothek.

Eigener Namespace (CO2ADMIN_*), bewusst getrennt von Service Hub's
Variablen (ADMIN_USER/ADMIN_PASSWORD/...) - co2-admin ist ein eigener,
unabhaengiger Prozess und soll sich nicht versehentlich dieselben
Zugangsdaten wie Service Hub teilen, nur weil beide lokal auf derselben
Maschine laufen.

Fuer lokale Entwicklung greifen feste Default-Zugangsdaten (admin/admin) -
CO2ADMIN_ADMIN_USER/CO2ADMIN_ADMIN_PASSWORD ueberschreiben sie, wenn
gesetzt. Nur fuer lokale Entwicklung gedacht; in jeder Umgebung, die von
aussen erreichbar ist, muss CO2ADMIN_ADMIN_PASSWORD explizit gesetzt werden.
"""
import os

APP_DEBUG = os.environ.get("CO2ADMIN_APP_DEBUG", "") == "1"

ADMIN_USER = os.environ.get("CO2ADMIN_ADMIN_USER", "admin")
ADMIN_PASSWORD = os.environ.get("CO2ADMIN_ADMIN_PASSWORD", "admin")

HOST = os.environ.get("CO2ADMIN_HOST", "0.0.0.0")
PORT = int(os.environ.get("CO2ADMIN_PORT", "8090"))
