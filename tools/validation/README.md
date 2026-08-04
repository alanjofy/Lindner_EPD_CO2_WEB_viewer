# Validation Suite (read-only)

Baseline validator for the EPD/CO₂ viewer. **Never modifies application files.**
It only reads project files and writes reports into `tools/validation/report/`.

## Tiers & the approval gate

| Tier | Script | Starts server? | Opens browser? | Approval needed to RUN |
|------|--------|----------------|----------------|------------------------|
| A | `validate-static.js` | No | No | No — safe anytime |
| B | `serve-and-check-http.js` | Yes (127.0.0.1) | No | **Yes** |
| C | `check-console.js` (+ `serve-only.js`) | Yes | Yes (Playwright) | **Yes** + opt-in install |

## What each checklist item maps to

| # | Item | Tier |
|---|------|------|
| 1 | Start project locally | B (`serve-only.js` / `serve-and-check-http.js`) |
| 2 | Every primary page returns HTTP 200 | B |
| 3 | Every JS file loads | A (presence) + C (executes clean) |
| 4 | Every CSV referenced by each module exists | A |
| 5 | Every image/PDF/CSS reference exists | A |
| 6 | Detect broken relative paths | A |
| 7 | Report missing files | A |
| 8 | JS console errors where practical | C |
| 9 | Validation report | A (`report/static-report.md` + `.json`), B/C to stdout |

## Usage

Tier A (safe):
```
node tools/validation/validate-static.js
```

Tier B (**ask first**):
```
node tools/validation/serve-and-check-http.js
```

Tier C (**ask first**; requires Playwright, kept out of the app):
```
npm --prefix tools/validation init -y
npm --prefix tools/validation i -D playwright && npx playwright install chromium
node tools/validation/check-console.js
```

## Guarantees
- GET-only server; path traversal blocked; binds to `127.0.0.1` only.
- No dependency is installed automatically. Tier C exits cleanly if Playwright is absent.
- No application file is written or renamed by any script here.

## Known limitations
- Tier A cannot verify data-driven image paths that are built dynamically in JS
  (only assets that appear literally in HTML or CSV text are checked).
- LCA calculation *correctness* is out of scope here — that needs a golden-output
  baseline captured separately.
