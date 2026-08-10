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

## Open — needs a decision or Lindner content, not fixed here

| # | Module(s) | Issue | Class | Why not fixed |
|---|---|---|---|---|
| A | clean-room | **Scenario 2 loses A1-A3, A4, A5 and C1.** `clean-room/script.js:490-498` reads them as duplicate-header occurrence 2 (`field(record,"A1-A3",2)`) but the published header is `A1-A3.1`, so the lookup returns `""`. Scenario 2's A1-C4 total is missing its whole production + construction block, in the UI and the PDF alike. | D | Changes displayed numbers. Needs explicit approval per CLAUDE.md. |
| B | boden | **EPD matched by product type only.** `findEpdRecord()` ignores `epd.csv`'s variant column, so every LIGNA variant gets the first LIGNA row — the one with no EPD file and no dates — even though LIGNA B 28 has `epd-gm-b-002-ligna--en.pdf`, valid 13.06.2025–12.06.2030. PDF prints "EPD dates not available". | D | Changes displayed content. Same reason. |
| C | other | `other/impacts.csv` repeats the headers `D` and `D/1`; the second pair holds `TODO`, and the plain parser keeps the last occurrence, so **Module D is null for every `other` product** — 0.00 in the table, absent from the chart. | D | CSV authoring defect. Fixing it in the parser would hide the real problem. |
| D | ceiling, clean-room, wall, stutzen | EPD dates in the PDF come from **hardcoded literals in each module's script**, not from any CSV (`20.08.2025`, `03.06.2025`, `17.02.2026`, …). `admin.db` holds 44 `epd_documents`, but `publish.py` emits no EPD file for these modules. | D | Real fix is to publish EPD data for those modules — a publish-pipeline change. |
| E | other, competitor | Missing images: `other/products.csv` uses a TODO sentence as an image filename (404), `competitor/knauf.png` does not exist (404). | D | Content owned by Lindner. |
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
