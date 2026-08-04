"""
HTTP-Basic-Auth-Prüfung fürs Admin-Interface. Nur Python-Standardbibliothek.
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
