"""
E-Mail-Versand für Anfragen. Nur Python-Standardbibliothek (smtplib, email).
"""
import smtplib
from email.message import EmailMessage

from . import config, db

LABELS = {
    "de": {
        "subject_prefix": "Anfrage Nachhaltiges Bauen – ",
        "intro": "Neue Anfrage über die Leistungs-WebApp (Sprache: Deutsch):",
        "services": "Leistungen:",
        "name": "Name:",
        "company": "Firma:",
        "email": "E-Mail:",
        "phone": "Telefon:",
        "message": "Nachricht:",
    },
    "en": {
        "subject_prefix": "Inquiry Sustainable Construction – ",
        "intro": "New inquiry via the service web app (language: English):",
        "services": "Services:",
        "name": "Name:",
        "company": "Company:",
        "email": "Email:",
        "phone": "Phone:",
        "message": "Message:",
    },
}


def _localized_service_labels(codes: list[str], lang: str) -> list[str]:
    items = {it["code"]: it for it in db.list_leistungen(lang)}
    return [f"{code} – {items[code]['title']}" if code in items else code for code in codes]


def send_anfrage_mail(data: dict) -> bool:
    """Versucht die Anfrage per SMTP zu versenden. Gibt True/False zurück, wirft nicht."""
    if not config.SMTP_HOST:
        return False

    lang = data.get("lang") if data.get("lang") in ("de", "en") else "de"
    t = LABELS[lang]
    codes = data.get("codes", [])
    service_lines = _localized_service_labels(codes, lang)

    lines = [
        t["intro"],
        "",
        t["services"],
        *["  " + s for s in service_lines],
        "",
        t["name"] + " " + data.get("name", ""),
        t["company"] + " " + data.get("company", "-"),
        t["email"] + " " + data.get("email", ""),
        t["phone"] + " " + data.get("phone", "-"),
        "",
        t["message"],
        data.get("message", ""),
    ]

    msg = EmailMessage()
    msg["Subject"] = t["subject_prefix"] + ", ".join(codes)
    msg["From"] = config.MAIL_FROM
    msg["To"] = config.MAIL_TO
    if data.get("email"):
        msg["Reply-To"] = data["email"]
    msg.set_content("\n".join(lines))

    try:
        with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=10) as smtp:
            smtp.starttls()
            if config.SMTP_USER:
                smtp.login(config.SMTP_USER, config.SMTP_PASSWORD)
            smtp.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError):
        return False
