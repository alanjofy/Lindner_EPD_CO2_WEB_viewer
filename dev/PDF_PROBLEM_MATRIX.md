# PDF Export — Problem Matrix

Generated from real exports, not source reading:

```
node tools/validation/compass-browser-audit.cjs --pdf   # drives the real pages, saves the PDFs
node tools/validation/pdf-render.cjs                    # renders every page to PNG + text layer
node tools/validation/consistency-check.cjs             # UI vs ARIA vs PDF
```

Representative products: one real product per module (see `dev/PHASE_ARIA_PDF_PLAN.md` §4),
plus the Raised Floor System in both configurations.

Classification key: **T** shared template · **M** module-specific · **D** product data ·
**C** content limitation · **R** rendering · **F** formatting · **I** intentional.

---

## Fixed in this milestone

| # | Module(s) | Defect (observed in the generated PDF) | Class | Fix |
|---|---|---|---|---|
| 1 | all | Scenario names cut mid-word — "Refurbishment for reus", "95% Recycling · 5% lan", "Refurbishment and Reus" — from fixed `.substring(0, 22)` / `(0, 26)` chops applied regardless of available column width. | T | New `fit()` helper truncates on measured width with an ellipsis; all four chop sites replaced. |
| 2 | wall, ceiling, clean-room, stutzen | **Wrong product in the title.** The engine rendered `titleLine2 \|\| titleLine1`, so the page was headed by the family ("Glass partition walls", "Raised floor pedestals") instead of the product ("Lindner Life Stereo 125", "M1 15 mm"). | T | Engine now titles `titleLine1` and puts `titleLine2` on the meta line; boden and other, which passed the pair the other way round, were swapped so their output is unchanged. |
| 3 | all | **Donut ring always read "0.0% SAVED" with an empty ring** for the best-performing products. Formula was `100 - abs(net / A1-C4) * 100`, which goes negative — then clamped to 0 — as soon as the module D credit exceeds the A1-C4 burden. | T | `abs(D) / A1-C4 * 100`, arc capped at one full turn. No LCA value changes; this is the report's own derived percentage. |
| 4 | all | Ring arc drawn as a spiked starburst (thick butt-capped segments). Only visible once #3 made arcs appear at all. | R | Round line caps. |
| 5 | all | Module table header rendered `Module !'` — U+2192 was in `ascii()`'s keep list but helvetica has no glyph for it. | R | Arrow removed from the keep list so it maps to `->`. |
| 6 | other | **Text ran off both page edges.** "Not declared in EPD (rib cross-section given only for…)" overflowed the metric card past the right margin; two right-aligned technical-spec values overflowed past the LEFT margin. | T | Metric-card and technical-spec values clamped to their column with `fit()`. |
| 7 | raised-floor-system | "System configuration" label and its value collided with no gap. | T | Same clamp: label limited to 45% of the column, value to the remainder. |
| 8 | boden, wall, ceiling, clean-room, stutzen, RFS | `"-- mm"`, `"-- kg/m³"`, `"-- kg/m²"` printed wherever a spec was absent (unit concatenated to the placeholder). 21 call sites. | F | `LindnerPDF.utils.withUnit(value, unit)` returns `--` alone when there is no value. |
| 9 | all | **Disclaimer missing entirely from page 2** and the KEY INSIGHT box met the footer rule — page-2 content flowed past the bottom of the page. | T | Insight box height follows its text; box clamped above the footer; disclaimer pinned above the footer. |
| 10 | all | KEY INSIGHT box was a fixed 30 mm while up to 4 lines were drawn into it. | T | Height computed from the wrapped line count. |
| 11 | all | **Report was English-only** although the platform's default language is German: every heading, table band, phase name, footer, disclaimer and the export date. | T | New `pdf` localization namespace (`platform/localization/messages/modules/pdf.{en,de}.json`), engine reads `window.L10n` with the English string as fallback and loads the namespace itself, so no page had to change. Date now follows the active language. |
| 12 | all | German text lost its umlauts ("EPD gltig", "Beitrge") — `ascii()` stripped everything above U+007F. | R | Latin-1 Supplement (U+00A0–U+00FF) kept; it is inside jsPDF's built-in WinAnsi encoding. |

## Verified correct (no change needed)

| Check | Result |
|---|---|
| PDF generation succeeds | 9/9 exports, every module |
| Lifecycle module values, totals, Module D | match the CSV and the UI in all 9 (see `report/consistency.md`) |
| Negative values, decimal formatting | `pdfFmt` renders 2 dp, more for very small magnitudes; consistent across modules |
| Scenario ordering, module ordering | published order preserved (position 1..3; A1-A3 → D) |
| Scenario colours | one shared `SERIES` palette; table swatch, chart legend and cards agree |
| Page breaks / blank pages | exactly 2 pages per report, no blanks |
| Header, footer, margins, logo | identical across the 8 shared-engine modules |
| Raised Floor System, floor-only | combined figures equal the Boden product's own figures |
| Raised Floor System, with pedestal | floor + pedestal summed once; pedestal type and variant listed; no duplication |

## Resolved in Phase C (commit follows this milestone)

| # | Module(s) | Issue | Resolution |
|---|---|---|---|
| A | clean-room | Scenario 2 lost A1-A3, A4, A5 and C1 — read as duplicate-header occurrence 2 while the publisher writes distinct `A1-A3.1` columns. | Reader now uses `publish.py`'s own `SCENARIO2_COLUMN` mapping. Scenario 2 A1-C4 for LINE_80S_typ_2: **1.77 → 97.34**. |
| B | boden | EPD matched by product type only, so every LIGNA variant got the one row that has no EPD. | `findEpdRecord()` matches type + variant (epd.csv's header-less 2nd column), falling back to the type's first row. LIGNA B 28: **no EPD → `epd-gm-b-002-ligna--en.pdf`, 13.06.2025–12.06.2030**. |
| C | other | Duplicated `D` / `D/1` headers; last-occurrence-wins resolved Module D to the trailing `TODO` block. | `other/impacts.csv` is parsed with the deduplicating parser so the published first occurrence wins. S1-100 Module D: **null → -3.8 (scenario 1) / -13 (scenario 2)**. |
| D | ceiling, clean-room, wall, stutzen | EPD dates came from hardcoded literals in each module's script, present in no source. | `publish.py` now emits `epd.csv` for ceiling/clean-room/wall from admin.db; the three modules and stutzen read published data and render "—" when absent. admin.db holds **no** dates for these modules, so they now correctly read as unavailable. |
| E | other | A TODO sentence was used as an image filename and as an LCA-report filename, producing a 404 and a dead download link. | `isPlaceholder()` now rejects TODO-prefixed sentences, not just the bare word. `other` 404s: **1 → 0**. |

## Open — needs Lindner content input

| # | Module(s) | Issue | Class | Why not fixed |
|---|---|---|---|---|
| E2 | competitor | All 15 referenced competitor images are absent from the repo (`knauf.png`, `kingspan.png`, `nesite.png`, `jameshardley.png`, `jvp.png`, `armstrong.png`, `rockfon.png`, `saintgobain.png`, `hunterdouglas.png`, `dormahuppe.png`, `modernfold.png`, `assaabloy.png`, `gyproc.png`, `buzon.png`, `eterno.png`). The filenames are valid; the assets do not exist. The page already falls back to its placeholder, so there is no broken-image state — only the request itself 404s. | D | Content owned by Lindner. Substituting another product's image would misrepresent the product. |
| E3 | other | All 9 product types reference the same TODO sentence instead of a photograph; no image assets exist in `other/`. | D | Photographs required from Lindner marketing assets. |
| D2 | ceiling, clean-room, wall | admin.db's 26 EPD documents for these modules all carry `issue_date = NULL` and `valid_to_date = NULL`. The publishing path now exists end to end; the dates themselves must be entered in the admin tool. | D | Entering a date would be inventing it. |
| D3 | stutzen | No `epd_documents` row exists at all (`data_source_type = 'modeled'`). | D | Business decision whether a pedestal EPD exists. |
| C2 | other | `(A1-C4)` is `TODO` on every row, so the A1-C4 total stays unavailable; the trailing block after `note` also holds stray values copied from other rows and should be cleaned up at source. | D | Totals must come from the EPD, not be derived. |
| F | all | Chart module sub-labels ("Product stage", "Transport to site", …) and metric-card labels ("Floor type", "Pedestal type", …) are still English — they are supplied by each module's `buildModGroups()`/`techItems`, not by the engine. | M | Next step: pass them through the existing `impact.stage.*` catalog keys, which already have German. |
| G | stutzen | Unit strings say `kg CO2eq / m²`, but a pedestal is declared per installation kit. | C | Needs the declared unit per module in the published data. |
| H | competitor (standalone viewer) | `competitor/competitor_index.html` does **not** use the shared engine: its own jsPDF implementation, dark navy palette, blue/orange/green scenario colours, no CO₂ Compass branding, half of page 1 blank, 74 KB vs 1.7 MB. | M | Migrating it onto the shared engine is a self-contained follow-up; it produces correct values today. |
| I | German PDF copy | The German strings in `pdf.de.json` were authored here and have not been reviewed by Lindner. | C | Needs sign-off. |

## Template decision

**B + D from the brief's options: targeted fixes to the shared engine, plus module-side adapters where the data genuinely differs.**

Not a refactor. The shared engine already serves 8 of 9 exports and its output is correct once the
defects above are fixed; extracting it further would risk working output for no gain. The one real
architectural gap is the standalone competitor viewer (item H), which is a migration onto the
existing engine rather than a new abstraction.
