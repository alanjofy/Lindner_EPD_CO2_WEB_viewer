#!/usr/bin/env python3
"""
HTTP-Server für die Lindner Leistungs-WebApp. Nur Python-Standardbibliothek
(http.server, socketserver). Liefert das statische Frontend (dist/index.html),
die Leistungs-API und ein minimales Admin-Interface (Basic Auth) aus.

Aufruf (aus dem Projekt-Root):   python -m backend.server
"""
import json
import re
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import auth, config, db, mailer, admin_html

# stdout/stderr koennen unter Windows ohne UTF-8-Konsole (cp1252 o.ae.) auf
# die Haekchen/Warnzeichen in den print()-Meldungen unten mit UnicodeEncodeError
# abstuerzen - noch vor serve_forever(). Betrifft v.a. nicht-interaktive
# Starts (Task Scheduler, Dienst, umgeleitetes Log) - genau das produktive
# Startszenario, daher hier gefixt statt nur dokumentiert.
if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

ROOT = Path(__file__).parent.parent
DIST_INDEX = ROOT / "dist" / "index.html"
SVG_DIR = Path(__file__).parent / "svg"

CODE_RE = re.compile(r"^[A-Za-z0-9._-]+$")
GROUP_KEY_RE = re.compile(r"^[A-Za-z]$")
DEPT_KEY_RE = re.compile(r"^[a-z0-9-]+$")

# Grosszuegig fuer jedes Formular/JSON-Payload, das diese App tatsaechlich
# verschickt, aber begrenzt genug, um einen Client mit frei waehlbarem
# Content-Length nicht beliebig viel Speicher pro Request puffern zu lassen
# (betrifft v.a. das oeffentliche, unauthentifizierte /api/anfrage).
MAX_BODY_SIZE = 1_000_000  # 1 MB


class _RequestTooLarge(Exception):
    """Von _read_body() ausgeloest bei fehlendem/kaputtem oder zu grossem Content-Length."""


class Handler(BaseHTTPRequestHandler):
    server_version = "LindnerWebApp/2.0"

    # -- Hilfsfunktionen ------------------------------------------------
    def _send(self, status: HTTPStatus, body: bytes, content_type: str, extra_headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: HTTPStatus, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self._send(status, body, "application/json; charset=utf-8")

    def _send_html(self, status: HTTPStatus, html: str):
        self._send(status, html.encode("utf-8"), "text/html; charset=utf-8")

    def _read_body(self) -> bytes:
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            raise _RequestTooLarge
        if length < 0 or length > MAX_BODY_SIZE:
            raise _RequestTooLarge
        return self.rfile.read(length) if length else b""

    def _require_auth(self) -> bool:
        # ADMIN_PASSWORD ist optional fuer den Prozessstart (siehe config.py) -
        # ist es nicht gesetzt, ist ausschliesslich das Admin-Interface
        # betroffen (503), das oeffentliche Frontend/API laeuft unveraendert.
        if not config.ADMIN_PASSWORD:
            self._send(
                HTTPStatus.SERVICE_UNAVAILABLE,
                b"Admin-Interface ist nicht konfiguriert.",
                "text/plain",
            )
            return False
        if auth.check_auth_header(self.headers.get("Authorization")):
            return True
        self._send(
            HTTPStatus.UNAUTHORIZED,
            b"Auth required",
            "text/plain",
            {"WWW-Authenticate": 'Basic realm="Admin"'},
        )
        return False

    def _require_admin_post(self) -> bool:
        """Prueft Basic Auth UND Origin/Referer (CSRF-Schutz fuer Admin-POSTs).

        Basic-Auth-Header werden vom Browser automatisch bei jedem Request an
        denselben Origin mitgeschickt - ohne diesen Zusatz-Check koennte eine
        fremde Seite per verstecktem Formular Leistungen loeschen/aendern.

        Annahme: der Host-Header ist der von aussen sichtbare Host (siehe
        ARCHITECTURE.md - Clients verbinden direkt, kein Reverse Proxy im
        Deployment-Modell). Kaeme spaeter ein Proxy dazu, der Host umschreibt
        ohne X-Forwarded-Host zu setzen (und diese Pruefung entsprechend
        anzupassen), waere die Folge ein False Positive (legitime Requests
        werden abgelehnt), keine neue Luecke - der Check faellt sicher zu.
        """
        if not self._require_auth():
            return False
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        referer = self.headers.get("Referer")
        source = origin or referer
        # Exact netloc match, not startswith(): a prefix check would accept
        # e.g. Origin "http://<host>.evil.io". Missing both headers is also
        # rejected now, not silently allowed.
        if source is None or urlsplit(source).netloc != host:
            self._send(HTTPStatus.FORBIDDEN, b"CSRF-Pruefung fehlgeschlagen (Origin/Referer stimmt nicht)", "text/plain")
            return False
        return True

    # -- GET --------------------------------------------------------------
    def do_GET(self):
        split = urlsplit(self.path)
        path = split.path
        query = parse_qs(split.query)

        if path == "/" or path == "/index.html":
            self._serve_index()
        elif path.startswith("/svg/"):
            self._serve_svg(path[len("/svg/"):])
        elif path == "/api/leistungen":
            lang = query.get("lang", ["de"])[0]
            self._send_json(HTTPStatus.OK, db.list_leistungen(lang))
        elif path == "/admin":
            if self._require_auth():
                self._send_html(
                    HTTPStatus.OK,
                    admin_html.leistungen_list(db.list_leistungen(), db.i18n_status()),
                )
        elif path == "/admin/leistungen/neu":
            if self._require_auth():
                self._send_html(HTTPStatus.OK, admin_html.leistung_form(None, None, db.list_leistungen()))
        elif path.startswith("/admin/leistungen/") and path.endswith("/edit"):
            code = unquote(path[len("/admin/leistungen/"):-len("/edit")])
            if self._require_auth():
                item = db.get_leistung(code, "de")
                if item is None:
                    self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")
                else:
                    item_en = db.get_leistung_i18n_raw(code, "en")
                    self._send_html(
                        HTTPStatus.OK,
                        admin_html.leistung_form(item, item_en, db.list_leistungen()),
                    )
        elif path == "/admin/gruppen":
            if self._require_auth():
                self._send_html(HTTPStatus.OK, admin_html.gruppen_list(db.list_gruppen_labels()))
        elif path == "/admin/depts":
            if self._require_auth():
                self._send_html(HTTPStatus.OK, admin_html.depts_list(db.list_dept_labels()))
        elif path == "/admin/anfragen":
            if self._require_auth():
                self._send_html(HTTPStatus.OK, admin_html.anfragen_list(db.list_anfragen()))
        else:
            self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")

    def _serve_index(self):
        if not DIST_INDEX.exists():
            self._send(HTTPStatus.NOT_FOUND, b"dist/index.html fehlt - erst 'python build.py' ausfuehren", "text/plain")
            return
        self._send(HTTPStatus.OK, DIST_INDEX.read_bytes(), "text/html; charset=utf-8")

    def _serve_svg(self, filename: str):
        filename = unquote(filename)
        if not CODE_RE.match(filename.replace(".svg", "")):
            self._send(HTTPStatus.BAD_REQUEST, b"Ungueltiger Dateiname", "text/plain")
            return
        path = (SVG_DIR / filename).resolve()
        if SVG_DIR.resolve() not in path.parents or not path.exists():
            self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")
            return
        self._send(HTTPStatus.OK, path.read_bytes(), "image/svg+xml")

    # -- POST -------------------------------------------------------------
    def do_POST(self):
        try:
            self._dispatch_post()
        except _RequestTooLarge:
            self._send(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                b"Anfrage zu gross oder Content-Length ungueltig",
                "text/plain",
            )

    def _dispatch_post(self):
        path = self.path.split("?", 1)[0]

        if path == "/api/anfrage":
            self._handle_anfrage()
        elif path == "/admin/leistungen/neu":
            if self._require_admin_post():
                self._handle_leistung_save(is_new=True, code=None)
        elif path.startswith("/admin/leistungen/") and path.endswith("/edit"):
            code = unquote(path[len("/admin/leistungen/"):-len("/edit")])
            if self._require_admin_post():
                self._handle_leistung_save(is_new=False, code=code)
        elif path.startswith("/admin/leistungen/") and path.endswith("/delete"):
            code = unquote(path[len("/admin/leistungen/"):-len("/delete")])
            if self._require_admin_post():
                db.delete_leistung(code)
                self._redirect("/admin")
        elif path.startswith("/admin/leistungen/") and path.endswith("/copy-de-en"):
            code = unquote(path[len("/admin/leistungen/"):-len("/copy-de-en")])
            if self._require_admin_post():
                db.copy_de_to_en(code)
                self._redirect(f"/admin/leistungen/{code}/edit")
        elif path.startswith("/admin/leistungen/") and path.endswith("/move"):
            code = unquote(path[len("/admin/leistungen/"):-len("/move")])
            if self._require_admin_post():
                raw = parse_qs(self._read_body().decode("utf-8"))
                direction = raw.get("direction", [""])[0]
                if direction in ("up", "down"):
                    db.move_leistung(code, direction)
                self._redirect("/admin")
        elif path.startswith("/admin/gruppen/") and path.endswith("/edit"):
            group_key = unquote(path[len("/admin/gruppen/"):-len("/edit")])
            if self._require_admin_post():
                self._handle_gruppe_save(group_key)
        elif path.startswith("/admin/depts/") and path.endswith("/edit"):
            dept_key = unquote(path[len("/admin/depts/"):-len("/edit")])
            if self._require_admin_post():
                self._handle_dept_save(dept_key)
        else:
            self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")

    def _redirect(self, location: str):
        self.send_response(HTTPStatus.SEE_OTHER)
        self.send_header("Location", location)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _handle_anfrage(self):
        try:
            payload = json.loads(self._read_body().decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Ungueltiges JSON"})
            return

        required = ["name", "email"]
        missing = [f for f in required if not payload.get(f)]
        if missing:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Pflichtfelder fehlen: {', '.join(missing)}"})
            return

        mailed = mailer.send_anfrage_mail(payload)
        anfrage_id = db.insert_anfrage(payload, mailed)
        self._send_json(HTTPStatus.OK, {"saved": True, "mailed": mailed, "id": anfrage_id})

    def _handle_leistung_save(self, is_new: bool, code: str | None):
        body = self._read_body().decode("utf-8")
        raw = parse_qs(body)
        form = {k: v[0] for k, v in raw.items()}
        requires = [c for c in raw.get("requires", []) if CODE_RE.match(c)]

        final_code = form.get("code", "").strip() if is_new else code
        if not final_code or not CODE_RE.match(final_code):
            self._send(HTTPStatus.BAD_REQUEST, b"Ungueltiger Code", "text/plain")
            return

        details_de = [line.strip() for line in form.get("details_de", "").splitlines() if line.strip()]
        result_de = [line.strip() for line in form.get("result_de", "").splitlines() if line.strip()]
        depts = []
        for line in form.get("depts", "").splitlines():
            line = line.strip()
            if not line:
                continue
            label, _, color = line.partition("|")
            depts.append({"label": label.strip(), "color": (color.strip() or "petrol")})

        existing = db.get_leistung(final_code, "de")
        svg_filename = existing["svg_filename"] if existing else f"{final_code}.svg"
        sort_order = existing["sort_order"] if existing else len(db.list_leistungen("de"))

        db.upsert_leistung({
            "code": final_code,
            "icon": form.get("icon", ""),
            "title": form.get("title_de", ""),
            "details": details_de,
            "result": result_de,
            "depts": depts,
            "requires": [c for c in requires if c != final_code],
            "svg_filename": svg_filename,
        }, sort_order=sort_order, lang="de", status="reviewed")

        title_en = form.get("title_en", "").strip()
        details_en = [line.strip() for line in form.get("details_en", "").splitlines() if line.strip()]
        result_en = [line.strip() for line in form.get("result_en", "").splitlines() if line.strip()]
        if title_en or details_en or result_en:
            status_en = form.get("status_en", "draft")
            if status_en not in ("draft", "reviewed"):
                status_en = "draft"
            db.upsert_leistung_i18n(final_code, "en", title_en, details_en, result_en, status_en)

        self._redirect("/admin")

    def _handle_gruppe_save(self, group_key: str):
        if not GROUP_KEY_RE.match(group_key):
            self._send(HTTPStatus.BAD_REQUEST, b"Ungueltiger Gruppen-Key", "text/plain")
            return
        raw = parse_qs(self._read_body().decode("utf-8"))
        form = {k: v[0] for k, v in raw.items()}
        if form.get("label_de", "").strip():
            db.upsert_gruppe_label(group_key, "de", form["label_de"].strip())
        if form.get("label_en", "").strip():
            db.upsert_gruppe_label(group_key, "en", form["label_en"].strip())
        self._redirect("/admin/gruppen")

    def _handle_dept_save(self, dept_key: str):
        if not DEPT_KEY_RE.match(dept_key):
            self._send(HTTPStatus.BAD_REQUEST, b"Ungueltiger Abteilungs-Key", "text/plain")
            return
        raw = parse_qs(self._read_body().decode("utf-8"))
        form = {k: v[0] for k, v in raw.items()}
        if form.get("label_de", "").strip():
            db.upsert_dept_label(dept_key, "de", form["label_de"].strip())
        if form.get("label_en", "").strip():
            db.upsert_dept_label(dept_key, "en", form["label_en"].strip())
        self._redirect("/admin/depts")

    def log_message(self, format, *args):
        pass  # ruhiges Log; bei Bedarf hier print() reaktivieren


def main():
    db.init_db()
    httpd = ThreadingHTTPServer((config.HOST, config.PORT), Handler)
    print(f"✓ Server laeuft auf http://{config.HOST}:{config.PORT}")
    print(f"  Admin: http://localhost:{config.PORT}/admin (Basic Auth)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        httpd.shutdown()


if __name__ == "__main__":
    main()
