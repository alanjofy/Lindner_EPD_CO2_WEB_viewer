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

from . import auth, config, csv_import, db, gewicht, media, publish, validate

ROOT = Path(__file__).parent.parent
DIST_INDEX = ROOT / "dist" / "index.html"

FAMILY_EDIT_RE = re.compile(r"^/api/product-families/(\d+)/edit$")
FAMILY_DELETE_RE = re.compile(r"^/api/product-families/(\d+)/delete$")
TYPE_EDIT_RE = re.compile(r"^/api/product-types/(\d+)/edit$")
TYPE_DELETE_RE = re.compile(r"^/api/product-types/(\d+)/delete$")
SCENARIO_EDIT_RE = re.compile(r"^/api/scenarios/(\d+)/edit$")
SCENARIO_DELETE_RE = re.compile(r"^/api/scenarios/(\d+)/delete$")
SCENARIO_IMPACTS_RE = re.compile(r"^/api/scenarios/(\d+)/impacts$")
SCENARIO_DESCRIPTION_RE = re.compile(r"^/api/scenarios/(\d+)/description$")
VALIDATE_RE = re.compile(r"^/api/modules/([\w-]+)/validate$")
TYPE_IMAGE_RE = re.compile(r"^/api/product-types/(\d+)/image$")
FAMILY_IMAGE_RE = re.compile(r"^/api/product-families/(\d+)/image$")
TYPE_EPD_RE = re.compile(r"^/api/product-types/(\d+)/epd$")
TYPE_EPD_UNLINK_RE = re.compile(r"^/api/product-types/(\d+)/epd/(\d+)/unlink$")
PREVIEW_STAGE_RE = re.compile(r"^/api/modules/([\w-]+)/preview$")
PREVIEW_SERVE_RE = re.compile(r"^/preview/([\w-]+)/(.*)$")
MODULE_DESC_CONTENT_RE = re.compile(r"^/api/module-descriptions/(\d+)/content$")
MODULE_DESC_DELETE_RE = re.compile(r"^/api/module-descriptions/(\d+)/delete$")
PUBLISH_RE = re.compile(r"^/api/modules/([\w-]+)/publish$")
CSV_VIEW_RE = re.compile(r"^/api/modules/([\w-]+)/csv/([\w.\-]+)$")
CSV_STAGED_VIEW_RE = re.compile(r"^/api/modules/([\w-]+)/csv/([\w.\-]+)/staged$")
CSV_UPLOAD_RE = re.compile(r"^/api/modules/([\w-]+)/csv/([\w.\-]+)/upload$")
CSV_COMPARE_RE = re.compile(r"^/api/modules/([\w-]+)/csv/([\w.\-]+)/compare$")
CSV_IMPORT_RE = re.compile(r"^/api/modules/([\w-]+)/csv/([\w.\-]+)/import$")
REVISIONS_RE = re.compile(r"^/api/modules/([\w-]+)/revisions$")

_PREVIEW_MIME = {
    ".html": "text/html; charset=utf-8", ".js": "application/javascript",
    ".css": "text/css", ".csv": "text/csv", ".png": "image/png",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf",
}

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
                modules = db.list_modules()
                for m in modules:
                    m["csv_names"] = list(publish.csv_names_for_module(m["id"]))
                self._send_json(HTTPStatus.OK, modules)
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
        elif path == "/api/scenarios":
            if self._require_auth():
                query = parse_qs(urlsplit(self.path).query)
                product_type_id = query.get("product_type_id", [None])[0]
                if not product_type_id:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "product_type_id is required"})
                else:
                    self._send_json(HTTPStatus.OK, db.list_scenarios_with_impacts(int(product_type_id)))
        elif path == "/api/module-descriptions":
            if self._require_auth():
                query = parse_qs(urlsplit(self.path).query)
                product_type_id = query.get("product_type_id", [None])[0]
                if not product_type_id:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "product_type_id is required"})
                else:
                    self._send_json(HTTPStatus.OK, db.list_module_descriptions(int(product_type_id)))
        elif VALIDATE_RE.match(path):
            if self._require_auth():
                module_id = VALIDATE_RE.match(path).group(1)
                self._send_json(HTTPStatus.OK, validate.validate_module(module_id))
        elif TYPE_EPD_RE.match(path):
            if self._require_auth():
                type_id = int(TYPE_EPD_RE.match(path).group(1))
                self._send_json(HTTPStatus.OK, db.list_epds_for_type(type_id))
        elif PREVIEW_SERVE_RE.match(path):
            if self._require_auth():
                m = PREVIEW_SERVE_RE.match(path)
                self._serve_preview(m.group(1), m.group(2))
        elif CSV_COMPARE_RE.match(path):
            if self._require_auth():
                m = CSV_COMPARE_RE.match(path)
                self._handle_csv_compare(m.group(1), m.group(2))
        elif CSV_STAGED_VIEW_RE.match(path):
            if self._require_auth():
                m = CSV_STAGED_VIEW_RE.match(path)
                self._handle_csv_staged_view(m.group(1), m.group(2))
        elif CSV_VIEW_RE.match(path):
            if self._require_auth():
                m = CSV_VIEW_RE.match(path)
                self._handle_csv_view(m.group(1), m.group(2))
        elif REVISIONS_RE.match(path):
            if self._require_auth():
                m = REVISIONS_RE.match(path)
                self._send_json(HTTPStatus.OK, db.list_revisions(m.group(1)))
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

    def _serve_preview(self, module_id: str, subpath: str):
        """Serviert das echte, unveraenderte clean-room/index.html + script.js
        + Assets unter /preview/<module_id>/ - nur die 4 generierten CSVs
        werden aus dem Staging-Verzeichnis (publish.stage_module) statt aus
        den echten Dateien bedient, alles andere ist ein reiner Passthrough.
        Damit sieht der Admin exakt die echte Frontend-Logik gegen die
        noch-nicht-veroeffentlichten Daten, nicht eine Nachbildung davon."""
        if not subpath:
            subpath = "index.html"

        module = db.get_module(module_id)
        if not module:
            self._send(HTTPStatus.NOT_FOUND, b"Unknown module", "text/plain")
            return

        module_csv_names = publish.csv_names_for_module(module_id)
        if subpath in module_csv_names:
            base = publish.PREVIEW_ROOT / module_id
        else:
            base = publish.ROOT / module["output_path"]

        candidate = (base / subpath).resolve()
        try:
            candidate.relative_to(base.resolve())
        except ValueError:
            self._send(HTTPStatus.FORBIDDEN, b"Invalid path", "text/plain")
            return
        if not candidate.is_file():
            hint = b" - run POST /api/modules/<id>/preview first" if subpath in module_csv_names else b""
            self._send(HTTPStatus.NOT_FOUND, b"Not found" + hint, "text/plain")
            return

        content_type = _PREVIEW_MIME.get(candidate.suffix.lower(), "application/octet-stream")
        self._send(HTTPStatus.OK, candidate.read_bytes(), content_type)

    def _handle_csv_view(self, module_id: str, filename: str):
        """CSV Manager (Pass J): view/download a real, already-published
        module CSV. filename is checked against
        publish.csv_names_for_module(module_id) before touching the
        filesystem, so there's no path-traversal surface here the way the
        Preview route has to guard against - the value can never be
        anything but one of that module's known generated names."""
        if filename not in publish.csv_names_for_module(module_id):
            self._send(HTTPStatus.NOT_FOUND, b"Unknown CSV file", "text/plain")
            return
        module = db.get_module(module_id)
        if not module:
            self._send(HTTPStatus.NOT_FOUND, b"Unknown module", "text/plain")
            return
        path = publish.ROOT / module["output_path"] / filename
        if not path.is_file():
            self._send(HTTPStatus.NOT_FOUND, b"Not published yet", "text/plain")
            return

        query = parse_qs(urlsplit(self.path).query)
        if query.get("download", ["0"])[0] == "1":
            self._send(
                HTTPStatus.OK, path.read_bytes(), "text/csv",
                {"Content-Disposition": f'attachment; filename="{filename}"'},
            )
            return

        header, rows = publish._read_csv_raw(path)
        self._send_json(HTTPStatus.OK, {"filename": filename, "header": header, "rows": rows})

    def _handle_csv_staged_view(self, module_id: str, filename: str):
        """CSV Manager: view the STAGED upload (Pass K), not the real
        published file - _handle_csv_view() only ever reads from the real
        module directory, so the CSV Manager UI had no way to show what
        was just uploaded before Import/Publish makes it live. Same shape
        as _handle_csv_view()'s response, different source file."""
        if filename not in publish.csv_names_for_module(module_id):
            self._send(HTTPStatus.NOT_FOUND, b"Unknown CSV file", "text/plain")
            return
        path = csv_import.upload_path(module_id, filename)
        if not path.is_file():
            self._send(HTTPStatus.NOT_FOUND, b"No staged upload for this file - upload it first.", "text/plain")
            return
        header, rows = publish._read_csv_raw(path)
        self._send_json(HTTPStatus.OK, {"filename": filename, "header": header, "rows": rows})

    def _handle_csv_compare(self, module_id: str, filename: str):
        try:
            result = csv_import.compare(module_id, filename)
        except (csv_import.UnsupportedFilenameError, csv_import.NoStagedUploadError) as e:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, result)

    def _handle_csv_import(self, module_id: str, filename: str):
        try:
            result = csv_import.import_upload(
                module_id, filename, auth.get_authenticated_user(self.headers.get("Authorization"))
            )
        except (csv_import.UnsupportedFilenameError, csv_import.NoStagedUploadError) as e:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, result)

    def _handle_csv_upload(self, module_id: str, filename: str):
        """CSV Manager (Pass K): raw request body = file bytes, no
        multipart parsing (http.server has none, and this project takes
        no new dependency just to get one). Stages the file and checks
        structure only - no database write. See csv_import.stage_upload()."""
        raw = self._read_body()
        if not raw:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Empty upload body"})
            return
        try:
            result = csv_import.stage_upload(module_id, filename, raw)
        except (csv_import.UnsupportedFilenameError, csv_import.CsvStructureError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, result)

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

        m = PREVIEW_STAGE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_preview_stage(m.group(1))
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

        if path == "/api/scenarios":
            if self._require_admin_post():
                self._handle_scenario_create()
            return

        m = SCENARIO_EDIT_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_scenario_edit(int(m.group(1)))
            return

        m = SCENARIO_DELETE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_scenario_delete(int(m.group(1)))
            return

        m = SCENARIO_IMPACTS_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_scenario_impacts(int(m.group(1)))
            return

        m = SCENARIO_DESCRIPTION_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_scenario_description(int(m.group(1)))
            return

        if path == "/api/module-descriptions":
            if self._require_admin_post():
                self._handle_module_description_create()
            return

        m = MODULE_DESC_CONTENT_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_module_description_content(int(m.group(1)))
            return

        m = MODULE_DESC_DELETE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_module_description_delete(int(m.group(1)))
            return

        m = TYPE_IMAGE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_type_image(int(m.group(1)))
            return

        m = FAMILY_IMAGE_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_family_image(int(m.group(1)))
            return

        m = TYPE_EPD_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_type_epd_create(int(m.group(1)))
            return

        m = TYPE_EPD_UNLINK_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_type_epd_unlink(int(m.group(1)), int(m.group(2)))
            return

        m = CSV_UPLOAD_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_csv_upload(m.group(1), m.group(2))
            return

        m = CSV_IMPORT_RE.match(path)
        if m:
            if self._require_admin_post():
                self._handle_csv_import(m.group(1), m.group(2))
            return

        self._send(HTTPStatus.NOT_FOUND, b"Nicht gefunden", "text/plain")

    def _handle_preview_stage(self, module_id: str):
        try:
            publish.stage_module(module_id)
        except ValueError as e:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(e)})
            return
        self._send_json(HTTPStatus.OK, {"preview_url": f"/preview/{module_id}/index.html"})

    def _handle_publish(self, module_id: str):
        blocking = [f for f in validate.validate_module(module_id) if f["severity"] == "error"]
        if blocking:
            self._send_json(HTTPStatus.CONFLICT, {"error": "Validation failed", "findings": blocking})
            return
        try:
            result = publish.publish_module(
                module_id, auth.get_authenticated_user(self.headers.get("Authorization"))
            )
        except ValueError as e:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(e)})
            return
        except publish.PublishVerificationError as e:
            # Post-publish verification failed: publish.publish_module()
            # already aborted before touching clean-room/ or writing a
            # revision - surface this as a clear failure, never silently
            # continue (the caller must not assume clean-room/ changed).
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Publish verification failed: {e}"})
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
                variant=str(data.get("variant", "")).strip(),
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
                variant=str(data.get("variant", "")).strip(),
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

    def _handle_scenario_create(self):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_scenario_payload(data, require_product_type=True, require_position=True)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        try:
            new_id = db.create_scenario(
                product_type_id=int(data["product_type_id"]),
                position=int(data["position"]),
                name=data["name"].strip(),
                status=data.get("status", "draft"),
            )
        except (db.DuplicatePositionError, db.UnknownProductTypeError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.CREATED, {"id": new_id})

    def _handle_scenario_edit(self, scenario_id: int):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        error = self._validate_scenario_payload(data, require_product_type=False, require_position=False)
        if error:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": error})
            return
        if not db.update_scenario(scenario_id, data["name"].strip(), data.get("status", "draft")):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Scenario not found"})
            return
        self._send_json(HTTPStatus.OK, {"updated": scenario_id})

    def _handle_scenario_delete(self, scenario_id: int):
        if not db.delete_scenario(scenario_id):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Scenario not found"})
            return
        self._send_json(HTTPStatus.OK, {"deleted": scenario_id})

    def _handle_scenario_impacts(self, scenario_id: int):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        cleaned = {}
        for module_code in db.EN15804_MODULES:
            if module_code not in data:
                continue
            raw = data[module_code]
            if raw is None or raw == "":
                cleaned[module_code] = None
                continue
            try:
                cleaned[module_code] = float(raw)
            except (TypeError, ValueError):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"{module_code}: not a number"})
                return
        db.save_impact_records(scenario_id, cleaned)
        self._send_json(HTTPStatus.OK, {"saved": scenario_id})

    def _handle_scenario_description(self, scenario_id: int):
        """Body: {en?: {name?, description?}, de?: {name?, description?}}.
        name is the TRANSLATED scenario name ("Wiederverwendung" for
        lang='de') - independent of scenarios.name, the language-independent
        name products.csv establishes. Blank/omitted name is fine: the
        publisher falls back to scenarios.name when no per-language name
        is set (see publish.py's build_module_data()).

        Read-merge-write per field: a field omitted from the request keeps
        whatever is already stored instead of being cleared. The existing
        UI form always submits both name and description together (whatever
        was already in the inputs), so this only matters for a caller that
        sends one field at a time - but save_scenario_i18n() itself
        overwrites both columns unconditionally, so without this a
        name-only save would silently wipe an existing description (found
        live while testing this exact change)."""
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        current = db.get_scenario_i18n(scenario_id)
        for lang in db.VALID_LANG:
            if lang not in data or not isinstance(data[lang], dict):
                continue
            name = data[lang].get("name") or current[lang]["name"]
            description = data[lang].get("description") or current[lang]["description"]
            status = "draft" if (name or description) else "missing"
            db.save_scenario_i18n(scenario_id, lang, name, description, status)
        self._send_json(HTTPStatus.OK, {"saved": scenario_id})

    def _handle_module_description_create(self):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        module_code = data.get("module_code")
        if module_code not in db.EN15804_MODULES:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"module_code must be one of {db.EN15804_MODULES}"})
            return
        if not str(data.get("product_type_id", "")).strip():
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "product_type_id is required"})
            return
        try:
            new_id = db.create_module_description(int(data["product_type_id"]), module_code)
        except (db.DuplicateModuleDescriptionError, db.UnknownProductTypeError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        self._send_json(HTTPStatus.CREATED, {"id": new_id})

    def _handle_module_description_content(self, module_description_id: int):
        data = self._read_json()
        if data is None:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return
        for lang in db.VALID_LANG:
            if lang not in data or not isinstance(data[lang], dict):
                continue
            fields = data[lang]
            status = "draft" if any(fields.get(f) for f in db.MODULE_DESCRIPTION_FIELDS) else "missing"
            db.save_module_description_i18n(module_description_id, lang, fields, status)
        self._send_json(HTTPStatus.OK, {"saved": module_description_id})

    def _handle_module_description_delete(self, module_description_id: int):
        if not db.delete_module_description(module_description_id):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Module description not found"})
            return
        self._send_json(HTTPStatus.OK, {"deleted": module_description_id})

    def _handle_type_image(self, type_id: int):
        data = self._read_json()
        if data is None or not str(data.get("filename", "")).strip():
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "filename is required"})
            return
        module_id = db.get_type_module_id(type_id)
        if module_id is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Product type not found"})
            return
        try:
            asset_id = self._register_media(module_id, "product-image", data["filename"].strip())
        except (media.FileNotOnDiskError, media.UnknownModuleError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        db.set_type_image(type_id, asset_id, auth.get_authenticated_user(self.headers.get("Authorization")))
        self._send_json(HTTPStatus.OK, db.get_product_type(type_id))

    def _handle_family_image(self, family_id: int):
        data = self._read_json()
        if data is None or not str(data.get("filename", "")).strip():
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "filename is required"})
            return
        module_id = db.get_family_module_id(family_id)
        if module_id is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Family not found"})
            return
        try:
            asset_id = self._register_media(module_id, "family-image", data["filename"].strip())
        except (media.FileNotOnDiskError, media.UnknownModuleError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        db.set_family_image(family_id, asset_id, auth.get_authenticated_user(self.headers.get("Authorization")))
        self._send_json(HTTPStatus.OK, db.get_product_family(family_id))

    def _handle_type_epd_create(self, type_id: int):
        data = self._read_json()
        if data is None or not str(data.get("filename", "")).strip():
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "filename is required"})
            return
        module_id = db.get_type_module_id(type_id)
        if module_id is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Product type not found"})
            return
        try:
            asset_id = self._register_media(module_id, "epd-pdf", data["filename"].strip())
        except (media.FileNotOnDiskError, media.UnknownModuleError) as e:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return
        updated_by = auth.get_authenticated_user(self.headers.get("Authorization"))
        epd_id = db.create_epd_document(
            asset_id, data.get("epd_number") or None, data.get("issuing_program") or None,
            data.get("issue_date") or None, data.get("valid_to_date") or None, updated_by,
        )
        db.link_epd(epd_id, type_id)
        self._send_json(HTTPStatus.CREATED, {"epd_document_id": epd_id})

    def _handle_type_epd_unlink(self, type_id: int, epd_id: int):
        db.unlink_epd(epd_id, type_id)
        self._send_json(HTTPStatus.OK, {"unlinked": epd_id})

    def _register_media(self, module_id: str, kind: str, filename: str) -> int:
        conn = db.get_connection()
        try:
            asset_id = media.register(
                conn, module_id, kind, filename, auth.get_authenticated_user(self.headers.get("Authorization"))
            )
            conn.commit()
            return asset_id
        finally:
            conn.close()

    def _validate_scenario_payload(self, data: dict, require_product_type: bool, require_position: bool) -> str | None:
        if require_product_type and not str(data.get("product_type_id", "")).strip():
            return "product_type_id is required"
        if require_position:
            position = data.get("position")
            if position not in (1, 2, 3):
                return "position must be 1, 2, or 3"
        if not str(data.get("name", "")).strip():
            return "name is required"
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
