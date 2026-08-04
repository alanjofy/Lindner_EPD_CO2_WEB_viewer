#!/usr/bin/env python3
"""
HTTP-Server fuer co2-admin (CO2 Compass Administration System). Nur Python-
Standardbibliothek (http.server). Product Families CRUD (Clean Room):
volles Create/Read/Update/Delete fuer product_families, persistiert in
admin.db. Weiterhin keine CSV-Migration, kein Publishing, keine Product
Types.

co2-admin ist ein eigenstaendiger Prozess, unabhaengig von Service Hub
(services/backend/) - eigene Datenbank, eigener Port, eigene Config-
Variablen (siehe config.py). Wiederverwendet wird nur das bereits
gehaertete Auth/CSRF/Body-Limit-Muster aus Service Hub, nicht der Prozess
oder die Datenbank selbst.

Aufruf (aus co2-admin/):   python -m backend.server
"""
import json
import re
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import auth, config, db, gewicht, publish

ROOT = Path(__file__).parent.parent
DIST_INDEX = ROOT / "dist" / "index.html"

FAMILY_EDIT_RE = re.compile(r"^/api/product-families/(\d+)/edit$")
FAMILY_DELETE_RE = re.compile(r"^/api/product-families/(\d+)/delete$")
TYPE_EDIT_RE = re.compile(r"^/api/product-types/(\d+)/edit$")
TYPE_DELETE_RE = re.compile(r"^/api/product-types/(\d+)/delete$")
PUBLISH_RE = re.compile(r"^/api/modules/([\w-]+)/publish$")

VALID_STATUS = ("draft", "published")

# Gleicher Grund wie in Service Hub: nicht-interaktive Starts (Task
# Scheduler) koennen ohne UTF-8-Konsole an print() mit UnicodeEncodeError
# abstuerzen.
if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

# Identischer Wert/Zweck wie Service Hub's server.py: grosszuegig fuer jedes
# JSON-Payload, das dieser Dienst verschickt, aber begrenzt genug, um einen
# Client mit frei waehlbarem Content-Length nicht beliebig viel Speicher pro
# Request puffern zu lassen. Noch keine POST-Route in Milestone 1 nutzt dies
# aktiv - es ist Fundament fuer die Schreib-Routen kommender Milestones.
MAX_BODY_SIZE = 1_000_000  # 1 MB


class _RequestTooLarge(Exception):
    """Von _read_body() ausgeloest bei fehlendem/kaputtem oder zu grossem Content-Length."""


class Handler(BaseHTTPRequestHandler):
    server_version = "CO2Admin/0.1"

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

    def _read_body(self) -> bytes:
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            raise _RequestTooLarge
        if length < 0 or length > MAX_BODY_SIZE:
            raise _RequestTooLarge
        return self.rfile.read(length) if length else b""

    def _read_json(self) -> dict | None:
        """Liest und parsed den Body als JSON. None bei ungueltigem JSON -
        der Aufrufer sendet dann 400, statt dass hier eine Exception
        durchschlaegt."""
        raw = self._read_body()
        try:
            data = json.loads(raw.decode("utf-8")) if raw else {}
        except (json.JSONDecodeError, UnicodeDecodeError):
            return None
        return data if isinstance(data, dict) else None

    def _require_auth(self) -> bool:
        # ADMIN_PASSWORD ist optional fuer den Prozessstart (siehe config.py) -
        # ist sie nicht gesetzt, ist ausschliesslich die Admin-API betroffen
        # (503); es gibt hier (noch) kein oeffentliches Frontend, das
        # unabhaengig weiterlaufen muesste.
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
            {"WWW-Authenticate": 'Basic realm="CO2 Admin"'},
        )
        return False

    def _require_admin_post(self) -> bool:
        """Basic Auth UND Origin/Referer (CSRF-Schutz), identisch zu Service
        Hub's gehaertetem server.py - siehe dort fuer die volle Begruendung
        (exakter netloc-Abgleich statt startswith(), kein Bypass bei
        fehlenden Headern). Noch ungenutzt in Milestone 1 (keine POST-
        Route), aber bewusst jetzt schon vorhanden, damit kuenftige
        Schreib-Routen dieselbe Pruefung von Anfang an erben.
        """
        if not self._require_auth():
            return False
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        referer = self.headers.get("Referer")
        source = origin or referer
        if source is None or urlsplit(source).netloc != host:
            self._send(HTTPStatus.FORBIDDEN, b"CSRF-Pruefung fehlgeschlagen (Origin/Referer stimmt nicht)", "text/plain")
            return False
        return True

    # -- GET --------------------------------------------------------------
    def do_GET(self):
        path = urlsplit(self.path).path

        if path in ("/", "/index.html"):
            # Anders als Service Hub: co2-admin hat keine oeffentliche
            # Oberflaeche ueberhaupt - die ganze App ist Admin, also ist
            # auch die Startseite selbst auth-gated, nicht nur die API.
            if self._require_auth():
                self._serve_index()
        elif path == "/api/health":
            if self._require_auth():
                self._send_json(HTTPStatus.OK, {"status": "ok", "service": "co2-admin"})
        elif path == "/api/modules":
            if self._require_auth():
                self._send_json(HTTPStatus.OK, db.list_modules())
        elif path == "/api/product-families":
            if self._require_auth():
                query = parse_qs(urlsplit(self.path).query)
                module_id = query.get("module_id", [None])[0]
                self._send_json(HTTPStatus.OK, db.list_product_families(module_id))
        elif path == "/api/product-types":
            if self._require_auth():
                query = parse_qs(urlsplit(self.path).query)
                family_id = query.get("family_id", [None])[0]
                self._send_json(HTTPStatus.OK, db.list_product_types(int(family_id) if family_id else None))
        else:
            self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")

    def _serve_index(self):
        if not DIST_INDEX.exists():
            self._send(
                HTTPStatus.NOT_FOUND,
                b"dist/index.html fehlt - erst 'python build.py' ausfuehren",
                "text/plain",
            )
            return
        self._send(HTTPStatus.OK, DIST_INDEX.read_bytes(), "text/html; charset=utf-8")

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
        path = urlsplit(self.path).path

        if path == "/api/product-families":
            if self._require_admin_post():
                self._handle_family_create()
            return

        m = FAMILY_EDIT_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_family_edit(int(m.group(1)))
            return

        m = FAMILY_DELETE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_family_delete(int(m.group(1)))
            return

        m = PUBLISH_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_publish(m.group(1))
            return

        if path == "/api/product-types":
            if self._require_admin_post():
                self._handle_type_create()
            return

        m = TYPE_EDIT_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_type_edit(int(m.group(1)))
            return

        m = TYPE_DELETE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_type_delete(int(m.group(1)))
            return

        self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")

    def _handle_publish(self, module_id: str):
        try:
            result = publish.publish_module(
                module_id, auth.get_authenticated_user(self.headers.get("Authorization"))
            )
        except ValueError as e:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, result)

    def _handle_family_create(self):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_family_payload(data, require_module=True)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        try:
            new_id = db.create_product_family(
                module_id=data["module_id"].strip(),
                slug=data["slug"].strip(),
                display_name=data["display_name"].strip(),
                status=data.get("status", "draft"),
                updated_by=auth.get_authenticated_user(self.headers.get("Authorization")),
            )
        except db.DuplicateFamilyError as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        except db.UnknownModuleError as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.CREATED, db.get_product_family(new_id))

    def _handle_family_edit(self, family_id: int):
        if db.get_product_family(family_id) is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Family not found"})
            return
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_family_payload(data, require_module=False)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        try:
            db.update_product_family(
                family_id=family_id,
                slug=data["slug"].strip(),
                display_name=data["display_name"].strip(),
                status=data.get("status", "draft"),
                updated_by=auth.get_authenticated_user(self.headers.get("Authorization")),
            )
        except db.DuplicateFamilyError as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, db.get_product_family(family_id))

    def _handle_family_delete(self, family_id: int):
        if db.get_product_family(family_id) is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Family not found"})
            return
        try:
            db.delete_product_family(family_id)
        except db.FamilyHasProductTypesError as e:
            self._send_json(HTTPStatus.CONFLICT, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, {"deleted": family_id})

    def _handle_type_create(self):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_type_payload(data, require_family=True)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        weight_value, weight_display, weight_unit, dimension_note = gewicht.parse(data.get("weight_text", ""))
        try:
            new_id = db.create_product_type(
                family_id=int(data["family_id"]),
                slug=data["slug"].strip(),
                declared_unit=data.get("declared_unit", "kg").strip() or "kg",
                weight_value=weight_value, weight_display=weight_display,
                weight_unit=weight_unit, dimension_note=dimension_note,
                layer_thickness=data.get("layer_thickness") or None,
                density=data.get("density") or None,
                status=data.get("status", "draft"),
                updated_by=auth.get_authenticated_user(self.headers.get("Authorization")),
            )
        except (db.DuplicateTypeError, db.UnknownFamilyError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.CREATED, db.get_product_type(new_id))

    def _handle_type_edit(self, type_id: int):
        if db.get_product_type(type_id) is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Product type not found"})
            return
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_type_payload(data, require_family=False)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        weight_value, weight_display, weight_unit, dimension_note = gewicht.parse(data.get("weight_text", ""))
        try:
            db.update_product_type(
                type_id=type_id,
                slug=data["slug"].strip(),
                declared_unit=data.get("declared_unit", "kg").strip() or "kg",
                weight_value=weight_value, weight_display=weight_display,
                weight_unit=weight_unit, dimension_note=dimension_note,
                layer_thickness=data.get("layer_thickness") or None,
                density=data.get("density") or None,
                status=data.get("status", "draft"),
                updated_by=auth.get_authenticated_user(self.headers.get("Authorization")),
            )
        except db.DuplicateTypeError as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, db.get_product_type(type_id))

    def _handle_type_delete(self, type_id: int):
        if db.get_product_type(type_id) is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Product type not found"})
            return
        try:
            db.delete_product_type(type_id)
        except db.TypeHasScenariosError as e:
            self._send_json(HTTPStatus.CONFLICT, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, {"deleted": type_id})

    def _validate_type_payload(self, data: dict, require_family: bool) -> str | None:
        if require_family and not str(data.get("family_id", "")).strip():
            return "family_id is required"
        if not str(data.get("slug", "")).strip():
            return "slug is required"
        status = data.get("status", "draft")
        if status not in VALID_STATUS:
            return f"status must be one of {VALID_STATUS}"
        return None

    def _validate_family_payload(self, data: dict, require_module: bool) -> str | None:
        if require_module and not str(data.get("module_id", "")).strip():
            return "module_id is required"
        if not str(data.get("slug", "")).strip():
            return "slug is required"
        if not str(data.get("display_name", "")).strip():
            return "display_name is required"
        status = data.get("status", "draft")
        if status not in VALID_STATUS:
            return f"status must be one of {VALID_STATUS}"
        return None

    def log_message(self, format, *args):
        sys.stderr.write("%s - - [%s] %s\n" % (self.address_string(), self.log_date_time_string(), format % args))


def main():
    db.init_db()
    server = ThreadingHTTPServer((config.HOST, config.PORT), Handler)
    print(f"co2-admin listening on http://{config.HOST}:{config.PORT}")
    print(f"  UI:      http://localhost:{config.PORT}/ (Basic Auth, needs 'python build.py' first)")
    print(f"  Health:  http://localhost:{config.PORT}/api/health (Basic Auth)")
    print(f"  Modules: http://localhost:{config.PORT}/api/modules (Basic Auth)")
    print(f"  Families: http://localhost:{config.PORT}/api/product-families (Basic Auth)")
    print(f"  Types:    http://localhost:{config.PORT}/api/product-types (Basic Auth)")
    if not config.ADMIN_PASSWORD:
        print("  NOTE: CO2ADMIN_ADMIN_PASSWORD not set - admin API is disabled (503) until it is.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
