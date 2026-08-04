"""
Minimales Admin-HTML als reine String-Templates (f-Strings), kein Template-Package.
Alle dynamischen Werte werden mit html.escape() behandelt.
"""
from html import escape

STYLE = """
body{font-family:system-ui,sans-serif;background:#f4f6f7;color:#233;margin:0;padding:24px}
h1{font-size:1.4rem} h2{font-size:1.1rem;margin-top:2rem}
nav a{margin-right:16px}
table{border-collapse:collapse;width:100%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.1)}
th,td{padding:8px 10px;border-bottom:1px solid #e2e6e8;text-align:left;font-size:.9rem;vertical-align:top}
th{background:#eef1f2}
form.inline{display:inline}
input,select,textarea{width:100%;box-sizing:border-box;padding:6px 8px;margin:4px 0;border:1px solid #ccd2d5;border-radius:4px;font:inherit}
textarea{min-height:80px}
button{background:#044459;color:#fff;border:none;padding:8px 16px;border-radius:4px;cursor:pointer;font:inherit}
button.danger{background:#8a2c2c}
.actions a, .actions button{margin-right:8px}
.card{background:#fff;padding:20px;border-radius:6px;max-width:900px;box-shadow:0 1px 3px rgba(0,0,0,.1)}
label{font-weight:600;font-size:.85rem;display:block;margin-top:12px}
.hint{font-size:.78rem;color:#667;margin-top:2px}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:.75rem;font-weight:600}
.badge-missing{background:#f3e0e0;color:#8a2c2c}
.badge-draft{background:#fbeecb;color:#8a6d1a}
.badge-reviewed{background:#dcefe3;color:#1c6b3c}
.coverage{font-size:.85rem;color:#445;margin:8px 0 16px}
.i18n-head{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}
.i18n-head h3{margin:0;font-size:.85rem;color:#667;text-transform:uppercase;letter-spacing:.03em}
.i18n-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.copy-form{display:inline}
td.reorder{white-space:nowrap;width:1%}
.move-form{margin-right:4px}
.move-form button{padding:2px 8px;font-size:.9rem}
.move-form button:disabled{opacity:.3;cursor:default}
"""


def page(title: str, body: str) -> str:
    return f"""<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8">
<title>{escape(title)} – Admin</title>
<style>{STYLE}</style>
</head><body>
<nav><a href="/admin">Leistungen</a><a href="/admin/gruppen">Gruppen</a><a href="/admin/depts">Abteilungen</a><a href="/admin/anfragen">Anfragen</a></nav>
<h1>{escape(title)}</h1>
{body}
</body></html>"""


def _status_badge(status: str) -> str:
    labels = {"missing": "fehlt", "draft": "Entwurf", "reviewed": "geprüft"}
    return f'<span class="badge badge-{status}">{labels.get(status, status)}</span>'


def leistungen_list(items: list[dict], status: dict) -> str:
    per_code = status.get("per_code", {})
    rows = []
    last_idx = len(items) - 1
    for idx, it in enumerate(items):
        code = escape(it["code"])
        en_status = per_code.get(it["code"], "missing")
        up_btn = (
            f'<form class="inline move-form" method="post" action="/admin/leistungen/{code}/move">'
            f'<input type="hidden" name="direction" value="up">'
            f'<button type="submit"{" disabled" if idx == 0 else ""} title="Nach oben">↑</button></form>'
        )
        down_btn = (
            f'<form class="inline move-form" method="post" action="/admin/leistungen/{code}/move">'
            f'<input type="hidden" name="direction" value="down">'
            f'<button type="submit"{" disabled" if idx == last_idx else ""} title="Nach unten">↓</button></form>'
        )
        rows.append(f"""<tr>
  <td class="reorder">{up_btn}{down_btn}</td>
  <td>{code}</td>
  <td>{escape(it["group"])}</td>
  <td>{escape(it["title"])}</td>
  <td>{_status_badge(en_status)}</td>
  <td class="actions">
    <a href="/admin/leistungen/{code}/edit">Bearbeiten</a>
    <form class="inline" method="post" action="/admin/leistungen/{code}/delete" onsubmit="return confirm('Leistung {code} wirklich löschen?')">
      <button type="submit" class="danger">Löschen</button>
    </form>
  </td>
</tr>""")
    table = "\n".join(rows) if rows else "<tr><td colspan=6>Keine Leistungen vorhanden.</td></tr>"
    coverage = f'<p class="coverage">{status.get("translated", 0)} von {status.get("total", 0)} Leistungen ins Englische übersetzt (geprüft).</p>'
    body = f"""
<p><a href="/admin/leistungen/neu">+ Neue Leistung anlegen</a></p>
{coverage}
<table>
<thead><tr><th>Reihenfolge</th><th>Code</th><th>Gruppe</th><th>Titel</th><th>EN</th><th>Aktionen</th></tr></thead>
<tbody>{table}</tbody>
</table>
"""
    return page("Leistungen", body)


def leistung_form(item: dict | None, item_en: dict | None, all_items: list[dict]) -> str:
    is_new = item is None
    item = item or {"code": "", "group_key": "", "icon": "", "title": "",
                     "details": [], "result": [], "depts": [], "requires": []}
    item_en = item_en or {"title": "", "details": [], "result": [], "status": "draft"}

    details_de_text = "\n".join(item["details"])
    result_de_text = "\n".join(item["result"])
    details_en_text = "\n".join(item_en["details"])
    result_en_text = "\n".join(item_en["result"])
    depts_text = "\n".join(
        f'{d["label"]} | {d["color"]}' for d in item.get("depts", [])
    )
    action = "/admin/leistungen/neu" if is_new else f"/admin/leistungen/{escape(item['code'])}/edit"
    code_field = (
        f'<input type="text" name="code" required>'
        if is_new else
        f'<input type="text" name="code" value="{escape(item["code"])}" readonly>'
    )
    required = set(item.get("requires", []))
    checkboxes = []
    for other in all_items:
        if other["code"] == item["code"]:
            continue
        code = escape(other["code"])
        checked = " checked" if other["code"] in required else ""
        checkboxes.append(
            f'<label style="font-weight:400;display:flex;align-items:center;gap:8px;margin-top:6px">'
            f'<input type="checkbox" name="requires" value="{code}" style="width:auto"{checked}> '
            f'{code} – {escape(other["title"])}</label>'
        )
    requires_html = "\n".join(checkboxes) if checkboxes else '<div class="hint">Keine anderen Leistungen vorhanden.</div>'

    group_field = (
        '<div class="hint">Wird beim Anlegen aus dem Code-Präfix abgeleitet; Beschriftung siehe <a href="/admin/gruppen">Gruppen</a>.</div>'
        if is_new else
        f'<input type="text" value="{escape(item["group_key"])} – {escape(item["group"])}" readonly>'
        f'<div class="hint">Beschriftung zentral pflegen unter <a href="/admin/gruppen">Gruppen</a>.</div>'
    )

    status_selected_draft = " selected" if item_en["status"] != "reviewed" else ""
    status_selected_reviewed = " selected" if item_en["status"] == "reviewed" else ""

    copy_button = "" if is_new else f"""
    <form class="copy-form" method="post" action="/admin/leistungen/{escape(item['code'])}/copy-de-en" onsubmit="return confirm('Leere EN-Felder mit den DE-Inhalten vorbefüllen?')">
      <button type="submit">Copy DE → EN (leere Felder)</button>
    </form>"""

    body = f"""
<div class="card">
<form method="post" action="{action}">
  <label>Code</label>
  {code_field}
  <label>Gruppe</label>
  {group_field}
  <label>Icon (Unicode-Symbol)</label>
  <input type="text" name="icon" value="{escape(item["icon"])}" required>

  <div class="i18n-head">
    <h3>Deutsch</h3>
    <h3>Englisch{f' &middot; {_status_badge(item_en["status"])}' if not is_new else ''}</h3>
  </div>

  <div class="i18n-cols">
    <input type="text" name="title_de" placeholder="Titel (Deutsch)" value="{escape(item["title"])}" required>
    <input type="text" name="title_en" placeholder="Title (English)" value="{escape(item_en["title"])}">
  </div>

  <label>Details (eine Zeile pro Punkt)</label>
  <div class="i18n-cols">
    <textarea name="details_de">{escape(details_de_text)}</textarea>
    <textarea name="details_en">{escape(details_en_text)}</textarea>
  </div>

  <label>Ergebnis (eine Zeile pro Punkt)</label>
  <div class="i18n-cols">
    <textarea name="result_de">{escape(result_de_text)}</textarea>
    <textarea name="result_en">{escape(result_en_text)}</textarea>
  </div>

  <label>EN-Status</label>
  <select name="status_en" style="max-width:200px">
    <option value="draft"{status_selected_draft}>Entwurf</option>
    <option value="reviewed"{status_selected_reviewed}>Geprüft</option>
  </select>
  <div class="hint">Nur wenn mindestens ein EN-Feld befüllt ist, wird eine EN-Zeile gespeichert.</div>

  <label>Abteilungen (optional, Format "Label | Farbe" pro Zeile, Deutsch)</label>
  <textarea name="depts">{escape(depts_text)}</textarea>
  <div class="hint">Abteilungsbezeichnungen auf Englisch zentral pflegen unter <a href="/admin/depts">Abteilungen</a>. SVG-Icon-Datei wird nicht hier verwaltet, siehe backend/svg/&lt;code&gt;.svg</div>

  <label>Benötigt zusätzlich (optional)</label>
  <div class="hint">Nutzer bekommen beim Hinzufügen dieser Leistung einen Hinweis, die ausgewählten Leistungen ebenfalls aufzunehmen.</div>
  {requires_html}
  <p><button type="submit">Speichern</button> {copy_button}</p>
</form>
</div>
"""
    return page("Neue Leistung" if is_new else f"Leistung {item['code']} bearbeiten", body)


def gruppen_list(rows: list[dict]) -> str:
    trs = []
    for r in rows:
        key = escape(r["group_key"])
        trs.append(f"""<tr>
  <td>{key}</td>
  <td colspan="3">
    <form class="inline" method="post" action="/admin/gruppen/{key}/edit" style="display:flex;gap:8px;align-items:center">
      <input type="text" name="label_de" placeholder="Deutsch" value="{escape(r["de"])}">
      <input type="text" name="label_en" placeholder="English" value="{escape(r["en"])}">
      <button type="submit">Speichern</button>
    </form>
  </td>
</tr>""")
    table = "\n".join(trs) if trs else "<tr><td colspan=4>Keine Gruppen vorhanden.</td></tr>"
    body = f"""
<p class="hint">Kompetenzfeld-Bezeichnungen (Code-Präfix A–E), zentral gepflegt – erscheinen u. a. als Filterbuttons im Frontend.</p>
<table>
<thead><tr><th>Key</th><th colspan="3">Beschriftung</th></tr></thead>
<tbody>{table}</tbody>
</table>
"""
    return page("Gruppen", body)


def depts_list(rows: list[dict]) -> str:
    trs = []
    for r in rows:
        key = escape(r["dept_key"])
        trs.append(f"""<tr>
  <td>{key}</td>
  <td colspan="3">
    <form class="inline" method="post" action="/admin/depts/{key}/edit" style="display:flex;gap:8px;align-items:center">
      <input type="text" name="label_de" placeholder="Deutsch" value="{escape(r["de"])}">
      <input type="text" name="label_en" placeholder="English" value="{escape(r["en"])}">
      <button type="submit">Speichern</button>
    </form>
  </td>
</tr>""")
    table = "\n".join(trs) if trs else "<tr><td colspan=4>Keine Abteilungen vorhanden.</td></tr>"
    body = f"""
<p class="hint">Abteilungs-Badge-Beschriftungen, zentral gepflegt. Der Key wird beim erstmaligen Anlegen einer Abteilung automatisch aus dem deutschen Label abgeleitet.</p>
<table>
<thead><tr><th>Key</th><th colspan="3">Beschriftung</th></tr></thead>
<tbody>{table}</tbody>
</table>
"""
    return page("Abteilungen", body)


def anfragen_list(rows: list[dict]) -> str:
    trs = []
    for r in rows:
        trs.append(f"""<tr>
  <td>{r["id"]}</td>
  <td>{escape(r["created_at"])}</td>
  <td>{escape(r["name"])}</td>
  <td>{escape(r["company"] or "")}</td>
  <td>{escape(r["email"])}</td>
  <td>{escape(r["phone"] or "")}</td>
  <td>{escape(r["codes_json"])}</td>
  <td>{escape((r["lang"] or "de").upper())}</td>
  <td>{"gesendet" if r["mailed"] else "nur gespeichert"}</td>
</tr>""")
    table = "\n".join(trs) if trs else "<tr><td colspan=9>Noch keine Anfragen.</td></tr>"
    body = f"""
<table>
<thead><tr><th>ID</th><th>Datum</th><th>Name</th><th>Firma</th><th>E-Mail</th><th>Telefon</th><th>Codes</th><th>Sprache</th><th>Mail-Status</th></tr></thead>
<tbody>{table}</tbody>
</table>
"""
    return page("Eingegangene Anfragen", body)
