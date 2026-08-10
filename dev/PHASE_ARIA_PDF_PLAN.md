# CO₂ Compass — Phase A (ARIA) + Phase B (PDF) — Audit & Implementation Plan

Status: investigation complete, no code changed yet.
Date: 2026-08-10.

---

## 1. ARIA INTEGRATION AUDIT

### 1.1 What ARIA is today

| Piece | File | Lines | Role |
|---|---|---|---|
| Widget | `aria/aria.js` | 564 | Injects chat UI, holds history, builds context string, calls proxy |
| Proxy | `aria/server.js` | 61 | Express dev server, `POST /api/aria` → `llm.ki.lindner.lan/v1/chat/completions`, model `moonshotai/Kimi-K2.6` |
| Styles/host | `aria/aria.css`, `aria/aria.html`, `aria/test.html` | — | Local test harness |

Public API: `ARIA.init({ page, contextProvider, welcomeChips })`.

### 1.2 Where ARIA gets its knowledge — three sources, all weak

1. **Static system prompt** (`aria.js:134-161`) — generic LCA/EPD prose. No product data.
2. **`contextProvider()`** — one function per module, called per message:
   - `boden/script.js:2616` `buildBodenAriaContext()`
   - `ceiling/script.js:2319`, `clean-room/script.js:2384`, `wall/script.js:2257`,
     `stutzen/script.js:1831`, `other/script.js:1064`,
     `raised-floor-system/script.js:1879`
   - `main.html:533` — inline object literal
3. **Nothing else.** No retrieval, no catalog, no tools, no DB access.

### 1.3 Concrete gaps

| # | Gap | Evidence |
|---|---|---|
| G1 | ARIA only sees the **currently selected** product. Cannot answer "what products exist in Boden". | every `build*AriaContext()` returns after `findSelectedRecord()` |
| G2 | If nothing selected, ARIA gets a one-line `userState` string and nothing else | `boden/script.js:2652` |
| G3 | **Competitor module has no ARIA at all** — `competitor/competitor_index.html` never loads `aria.js` | grep: no `ARIA.init` in that file |
| G4 | Cross-module questions impossible — each page's context is module-local | by construction |
| G5 | Module descriptions (`module_info_*.csv`, 2 888 rows in DB) are **never** exposed to ARIA | no `moduleInfo` key in any context builder |
| G6 | EPD/LCA **document availability** (pdf filename present or not) never exposed; only issue/valid dates for boden | `ctx.epd` has 2 fields |
| G7 | RFS context is explicitly "minimal" — no pedestal identity, no floor/pedestal split, no scenario descriptions | `raised-floor-system/script.js:1879-1890` comment says "minimal" |
| G8 | No localization. Context is built from whatever CSV language happens to be loaded; system prompt is English-only; no instruction to answer in the UI language | `SYSTEM_PROMPT` is EN, no `lang` key in any context |
| G9 | **No anti-hallucination contract.** Prompt says "Always cite specific numbers ... when available" — nothing forbids invention | `aria.js:157` |
| G10 | No source citation — user cannot tell whether a number came from CO₂ Compass or from the model | — |
| G11 | `aria_welcome_chips` table exists in `admin.db` (0 rows) but ARIA uses hardcoded `WELCOME_CHIPS` | `aria.js:105`; DB schema |
| G12 | Whole context object is JSON-dumped into the prompt with no size control | `aria.js:201-209` |

### 1.4 Answers to the 10 investigation questions

1. **Where knowledge comes from** — static prompt + per-page `contextProvider`. Nothing persistent.
2. **Data sources ARIA has** — only the selected-product slice already held in each module's `state`.
3. **What's unavailable** — everything in §1.3 G1–G8: catalogs, module descriptions, other modules, document availability, DE content, pedestal detail, competitor module.
4. **Direct `admin.db` access?** **No.** `admin.db` is the *authoring* store; the browser cannot reach it and there is no runtime backend serving the Compass pages (`aria/server.js` only serves `aria/` and only exposes `/api/aria`). The **published CSVs are the runtime source of truth** — they are what the UI reads, what the PDF reads, and they are produced from `admin.db` by `co2-admin/backend/publish.py` with cell-by-cell post-publish verification. ARIA must read **the same published CSVs**, never a copy, never `admin.db`.
5. **Expose published CSVs to ARIA?** Yes — they are already public static assets fetched by every module page. No new exposure, no new duplication.
6. **Localization** — reuse `window.CO2Lang.activeLang()` (`platform/localization/csv-language.js`) to pick `scenario_info_<lang>.csv` / `module_info_<lang>.csv`, and pass the active language to the model as an explicit answer-language instruction. Product/impact CSVs are language-independent by design.
7. **Distinguishing modules/products/scenarios** — a stable ID scheme `module/family/type/variant` + scenario `position` (1-3). `position` is the language-independent scenario identity (`publish.py` comment on `SCENARIO_INFO_HEADER` is explicit about this).
8. **RFS vs standalone Boden/Stutzen** — RFS is **not** a database module. It is a composite view over `boden/*` (floor) + `stutzen/typesTable.csv` (pedestal). ARIA must model it as a *system* whose parts are the real Boden product and the real Stutzen pedestal, and must label combined values as combined.
9. **Avoiding hallucination** — (a) retrieval-only grounding: the model may only use facts in the injected `GROUNDED FACTS` block; (b) explicit "if not present, say it is not available in CO₂ Compass"; (c) retrieval reports misses explicitly (`NOT FOUND: <entity>`) so the model has an in-band signal rather than silence.
10. **Citation** — every injected fact block carries its origin (`source: boden/impacts.csv`), and the prompt requires the model to name the module and, for numbers, the CSV origin.

### 1.5 Decision

Build **`platform/services/compass-knowledge.js`** — a browser-side, read-only knowledge/retrieval service over the published CSVs.

Rejected alternatives:
- *Server-side index in `aria/server.js`* — that server only exists for local dev; production hosting of the static site is not described in the repo. A browser-side service works in both.
- *Copy data into a second knowledge base* — explicitly forbidden by the brief and by "CO₂ Compass remains source of truth".
- *LLM tool-calling loop* — needs a server contract change and a provider capability we cannot verify from here. Deterministic pre-retrieval + one optional follow-up round achieves the same grounding with no protocol risk.

---

## 2. CO₂ COMPASS → ARIA DATA MAPPING

### 2.1 Chain

```
admin.db (authoring, 361 product_types / 659 scenarios / 3419 impacts)
   │  co2-admin/backend/publish.py  (atomic, verified)
   ▼
published CSVs in <module>/            ← RUNTIME SOURCE OF TRUTH
   ├─► module script.js  ──► CO₂ Compass UI
   ├─► module script.js  ──► LindnerPDF.export()  ──► PDF
   └─► compass-knowledge.js ──► ARIA retrieval ──► GROUNDED FACTS ──► LLM answer
```

Same files, three consumers. This is what makes UI = ARIA = PDF true by construction.

### 2.2 Per-module file map

| Module | Catalog | Impacts | EPD | LCA report map | Narrative (per lang) |
|---|---|---|---|---|---|
| boden | `product.csv`, `scenario.csv` | `impacts.csv` | `epd.csv` | `pdf_map.csv` | `scenario_info_{en,de}.csv`, `module_info_{en,de}.csv` |
| ceiling | `products.csv` | in `products.csv` | — | `filename.csv` | same pair |
| clean-room | `products.csv` | in `products.csv` | — | `filename.csv` | same pair |
| wall | `types.csv` | `results.csv` | `pdf_map.csv` | `lca` col in `types.csv` | same pair |
| stutzen | `typesTable.csv` | modeled by `pedestal-engine.js` | — | `pdf` col | same pair |
| other | `products.csv` | `impacts.csv` | `epd.csv` | `filename.csv` | same pair |
| competitor | `competitor_product.csv` | `floor_comparison_impacts.csv` | `competitor_epd.csv` | `competitor_pdf_map.csv` | — (none by design) |
| raised-floor-system | composite: boden + stutzen | boden impacts + pedestal engine | boden `epd.csv` | boden `pdf_map.csv` | boden + stutzen narrative |

Notes:
- `other` and `raised-floor-system` have **no publish builder** in `publish.py` (`MODULE_FILE_BUILDERS` covers clean-room, boden, ceiling, wall, stutzen, competitor). `other/` CSVs are hand-maintained and contain literal `TODO` cells — ARIA must treat `TODO` as *missing*, not as a value.
- Competitor has no narrative CSVs at all (`csv-language.js` header states this) — scenario-description questions for competitors must answer "not available".

### 2.3 Entity model exposed to ARIA

```
Module     { id, label, families[] }
Family     { module, name }
Product    { module, family, type, variant, declaredUnit, thickness, density, weight, image }
Scenario   { product, position 1..3, name, description(lang) }
Impacts    { product, scenario, A1-A3 A4 A5 C1 C2 C3 C4 D, (A1-C4), netCarbon = A1-C4 + D }
Documents  { epdFile?, epdIssueDate?, epdValidTo?, lcaReportFile? }
ModuleInfo { product, moduleCode, general, a1..a3, s1..s3 }  (lang)
System     { RFS: floorProduct + pedestal? + combined values }
```

### 2.4 Retrieval contract

`CompassKnowledge.query(question, { module, lang, selection })` returns:

```
{ facts: [ {kind, source, lang, data} ], misses: ["<entity>"], catalog: {...} }
```

serialised into a `=== CO2 COMPASS GROUNDED FACTS ===` block. The model is instructed that this block is the **only** admissible source of product data.

---

## 3. PDF EXPORT AUDIT

### 3.1 Architecture today

Shared engine `pdf-engine/` (919 + 128 + 134 lines), used by **7 of 8** modules:

| Module | Uses `LindnerPDF` | Call sites |
|---|---|---|
| boden | yes | `script.js:1886` (Lindner), `:1944` (competitor tab) |
| ceiling | yes | `:2222`, `:2276` |
| clean-room | yes | `:2287`, `:2341` |
| wall | yes | `:2159`, `:2214` |
| stutzen | yes | `:1748`, `:1793` |
| other | yes | `:1037` |
| raised-floor-system | yes | `:1854`, `:2359` |
| **competitor (standalone)** | **NO** | `competitor_index.html` loads jsPDF from a CDN and rolls its own |

Engine is data-callback driven (`getA1c4`, `getD`, `getModule`, `getFixed`, `buildModGroups`, `getScenarioDesc`) + label inputs (`titleLine1/2`, `floorType`, `techItems`). Layout is fixed 2 pages.

### 3.2 Findings from source inspection (to be confirmed against generated PDFs)

| ID | Finding | Class |
|---|---|---|
| P1 | Engine is **English-only**. Every heading is a literal: `'Technical specifications'`, `'Lifecycle phase legend'`, `'End-of-life scenarios'`, `'Module results (GWP…)'`, `'PRODUCTION/CONSTRUCTION/END OF LIFE/BENEFIT'`, `'KEY INSIGHT'`, `'SCENARIO'`, `'SAVED'`, `'Net:'`, `'A1-C4:'`. UI supports DE. | Shared template |
| P2 | Date is always `en-GB` (`toLocaleDateString("en-GB")` in every module). | Shared/module |
| P3 | `techItems` units are string-concatenated even when the value is missing → renders `"-- mm"`, `"-- kg/m³"`. e.g. `boden/script.js:1897-1901`. | Formatting |
| P4 | Title uses `titleLine2 || titleLine1` (`pdf-engine.js:345`) — where variant is empty the product type silently takes the title slot and `titleLine1` is dropped entirely. | Shared template |
| P5 | Only the **first 3** `techItems` become metric cards (`:361`); modules pass different orders, so the three "highlighted" metrics are inconsistent across modules. | Shared/module |
| P6 | Scenario block height is computed from wrapped description lines with **no page-break guard** (`:421-441`) — long descriptions can push the module table off page 1. Boden descriptions are ~400 chars. | Rendering |
| P7 | `pdf-insight.js` calls `api.anthropic.com` directly from the browser using `localStorage['co2compass_apikey']` — dead in production (no key, CORS), and inconsistent with ARIA's server-proxy architecture. Falls back to a heuristic, so PDFs still render. | Shared template |
| P8 | Module **descriptions** (`module_info_*.csv`) never appear in the PDF although the UI shows them. | Content limitation |
| P9 | Standalone competitor module produces a different-looking PDF (own implementation, CDN jsPDF). | Module-specific |
| P10 | `stutzen` and `competitor` load jsPDF from `cdnjs.cloudflare.com`; `boden/wall/other/ceiling/clean-room` use a vendored copy; RFS borrows `../boden/jspdf.umd.min.js`. Offline/CSP fragility + version skew. | Shared template |
| P11 | RFS PDF must represent floor + pedestal; needs explicit verification that pedestal contribution is neither duplicated nor omitted, in both toggle states. | Product-data |
| P12 | EPD/LCA availability is rendered as `"--"` with no distinction between "no EPD exists" and "EPD not linked". | Content limitation |

### 3.3 PDF Problem Matrix (to be completed after generation)

Columns: `module · product · check# (1-40) · observed · class · fix owner (engine|adapter|data) · status`.
Populated in `dev/pdf-audit/PROBLEM_MATRIX.md` during Phase B step 10.

### 3.4 Template decision (provisional)

**Option B + D**: targeted fixes to the shared engine (localization, page-break guard, unit/`--` handling, title fallback), plus a thin per-module adapter for the label/unit set. **Not** a refactor into a new service — the shared engine already exists and works; extracting further would risk correct output for no gain. Standalone competitor is the one candidate for migration onto the shared engine, decided after its output is compared.

---

## 4. IMPLEMENTATION PLAN

### Milestone A — ARIA (commit 1)
1. `platform/services/compass-knowledge.js` — CSV index, entity model, retrieval, localization, RFS composition, `TODO`/empty → missing.
2. `aria/aria.js` — retrieval stage before `callLLM`, grounded-facts block, strict anti-hallucination + citation + answer-language system prompt, one follow-up round on `[NEED:…]`.
3. Add ARIA to `competitor/competitor_index.html`.
4. Enrich the thin context builders (RFS floor/pedestal split) — minimal edits only.
5. `tools/validation/aria-matrix.js` — Playwright matrix over all 8 modules × 10 checks, asserting answers against values read directly from the CSVs.
6. Commit.

### Milestone B — PDF (commit 2)
7. `tools/validation/pdf-capture.js` — Playwright: load module, select representative product, force `doc.save()` to a file, for EN and DE, and for RFS with/without pedestal.
8. Generate, render, inspect against the 40-point checklist; fill the problem matrix.
9. Implement fixes (engine-shared first, adapters second), re-generate, diff.
10. Cross-check every audited value against the CSV and against ARIA's answer.
11. Commit.

### Representative products (real, from the published CSVs)
| Module | Product |
|---|---|
| boden | Raised floor / LIGNA / LIGNA B 28 Wood-based panels for raised floor |
| ceiling | Bandrasterdecken / LMD-B 100 |
| clean-room | Clean_room_post_cap_ceilings / LINE_80S_typ_2 |
| wall | Glass partition walls / Lindner Life Stereo 125 |
| stutzen | Raised floor pedestals / M1 / M1 15 mm |
| other | RIBline / S1 / S1-100 |
| competitor | Floor Panels / Raised Floor / KNAUF / Knauf GIFAfloor DB 30 green |
| RFS | LIGNA B 28 floor, ×2 (pedestal off / pedestal M1 15 mm on) |

---

## 5. MILESTONE A RESULT (implemented)

New: `platform/services/compass-knowledge.js` — read-only retrieval layer over the published CSVs.
It **loads** `boden/floor-engine.js` and `stutzen/pedestal-engine.js` rather than reimplementing
their column rules or pedestal coefficients, so ARIA's numbers are produced by the same code the UI uses.

Changed: `aria/aria.js` (retrieval stage + grounding contract), the seven module context builders
(machine-readable `productRef` / `systemRef`), and the competitor viewer, which had no assistant at all.

Evidence:
- `node tools/validation/aria-knowledge-matrix.mjs` → **85/85 checks pass** (`tools/validation/report/aria-matrix.md`), each asserted against the raw CSV cell.
- `node tools/validation/compass-browser-audit.cjs` → **9/9 real pages**, and for every one the A1-A3 value the page renders equals the value ARIA reports:

| module | UI | ARIA |
|---|---|---|
| boden | -22.50 | -22.5 |
| wall | 97.30 | 97.3 |
| ceiling | 18.12 | 18.12 |
| clean-room | 92.28 | 92.28 |
| stutzen | 2.27 | 2.268653435043529 |
| other | 12.00 | 12 |
| competitor | 1.76 | 1.76 |
| RFS (floor only) | -22.50 | -22.5 |
| RFS (with pedestal) | -20.23 | -20.23134656495647 (combined) |

### Findings raised during Milestone A (not fixed here)

| ID | Finding | Impact |
|---|---|---|
| D1 | **clean-room scenario 2 loses A1-A3, A4, A5 and C1.** `clean-room/script.js:490-498` reads them with `field(record, "A1-A3", 2)` (duplicate-header occurrence 2), but the published header is `A1-A3.1`, so the lookup returns `""` → `null`. Scenario 2's A1-C4 total is therefore missing its whole production + construction block. Present since the first commit of that file. | UI **and** PDF understate scenario 2. Numeric fix — flagged for explicit approval. |
| D2 | **Boden EPD is matched by product type only.** `findEpdRecord()` ignores `epd.csv`'s variant column, so every LIGNA variant shows the first LIGNA row — which is the one with no EPD file and no dates, even though `LIGNA B 28` has `epd-gm-b-002-ligna--en.pdf`, issued 13.06.2025. | UI, PDF and ARIA all report "no EPD" for products that have one. |
| D3 | **Hardcoded EPD dates in ARIA context builders.** `ceiling/script.js` (`20.08.2025`/`19.08.2030`), `clean-room/script.js` (same), `wall/script.js` (two date pairs chosen by wall type), `stutzen/script.js` (`17.02.2026`/`16.02.2031`). These strings exist in no CSV. `admin.db` has 44 `epd_documents` but `publish.py` emits no EPD file for those modules. | ARIA was being fed unverifiable data. Real fix is to publish EPD data for those modules. |
| D4 | `other/products.csv` uses a TODO sentence as an image filename → `404 …/other/TODO - not obtainable from EPD; product photograph required…`. | Missing product image in UI and PDF. |
| D5 | `competitor/knauf.png` referenced by `competitor_epd.csv` does not exist → 404. | Missing competitor image. |
| D6 | German narrative content is empty for boden, ceiling, wall, stutzen and other (`scenario_info_de.csv` / `module_info_de.csv` hold only a header). Only clean-room is translated. Platform default language is `de`. | In German the UI, ARIA and PDF have no scenario descriptions at all. Content gap, not a code defect. |
| D7 | `wall/index.html` throws twice on load: `Cannot set properties of undefined (setting 'textContent')`. | Pre-existing console error, unrelated to ARIA. |

### Rules held throughout
- No change to environmental calculations, declared units, conversion factors, numeric precision, or scenario ordering.
- No new runtime dependency; no data duplication.
- Diagnostics removed before each commit.
