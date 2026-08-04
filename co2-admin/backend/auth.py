"""
HTTP-Basic-Auth-Pruefung fuers Admin-Interface. Nur Python-Standardbibliothek.

Identisches Muster wie Service Hub's auth.py (services/backend/auth.py) -
konstante Zeit fuer Benutzername UND Passwort ueber secrets.compare_digest.
"""
import base64
import secrets

from . import config


def check_auth_header(header_value: str | None) -> bool:
    if not header_value or not header_value.startswith("Basic "):
        return False
    try:
        decoded = base64.b64decode(header_value[6:]).decode("utf-8")
        user, _, password = decoded.partition(":")
    except (ValueError, UnicodeDecodeError):
        return False
    user_ok = secrets.compare_digest(user, config.ADMIN_USER)
    pass_ok = secrets.compare_digest(password, config.ADMIN_PASSWORD)
    return user_ok and pass_ok


def get_authenticated_user(header_value: str | None) -> str:
    """Nur fuer Anzeige-/Audit-Zwecke (z.B. updated_by) - liest den bereits
    per check_auth_header() verifizierten Benutzernamen erneut aus. Kein
    Ersatz fuer echte Nutzerkonten (siehe Product-Design-Dokument: Basic
    Auth mit einer geteilten Identitaet ist die bewusste MVP-Grenze), nur
    das Beste, was aus dem vorhandenen Header ehrlich ablesbar ist.
    """
    if not header_value or not header_value.startswith("Basic "):
        return "unknown"
    try:
        decoded = base64.b64decode(header_value[6:]).decode("utf-8")
        user, _, _ = decoded.partition(":")
        return user or "unknown"
    except (ValueError, UnicodeDecodeError):
        return "unknown"
