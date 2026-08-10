// Database -> UI -> ARIA -> PDF consistency check.
//
//   node tools/validation/compass-browser-audit.cjs --pdf
//   node tools/validation/pdf-render.cjs
//   node tools/validation/consistency-check.cjs
//
// For every module it takes the A1-A3 value three ways and requires them to
// agree: what the page renders, what ARIA's grounded facts report, and what
// the exported PDF actually contains. Read-only.

const fs = require("fs");
const path = require("path");

const REPORT = path.join(__dirname, "report");
const PDF_DIR = path.join(REPORT, "pdf");

const audit = JSON.parse(fs.readFileSync(path.join(REPORT, "compass-browser-audit.json"), "utf8"));
const rows = [];
let failures = 0;

for (const entry of audit) {
  const ui = entry.uiValues && entry.uiValues["A1-A3"];
  const aria = entry.uiVsAria && entry.uiVsAria.aria;
  const textFile = path.join(PDF_DIR, `${entry.module}.txt`);
  const pdfText = fs.existsSync(textFile) ? fs.readFileSync(textFile, "utf8") : null;

  let pdf = null;
  if (pdfText && ui) {
    // The PDF prints module values at 2 decimals, exactly like the tile the
    // page renders, so the rendered string must appear verbatim.
    pdf = pdfText.includes(ui) ? ui : "NOT FOUND";
  }

  const agree = ui && aria && pdf === ui && Math.abs(Number(ui) - Number(aria)) < 0.005;
  if (!agree) failures += 1;
  rows.push({ module: entry.module, ui: ui || "-", aria: aria || "-", pdf: pdf || "-", agree });
}

const lines = [
  "# CO2 Compass consistency — A1-A3 across UI, ARIA and PDF",
  "",
  "Same product, same value, three consumers of the published CSVs.",
  "",
  "| module | UI tile | ARIA grounded facts | PDF text | |",
  "|---|---|---|---|---|",
];
rows.forEach((r) => lines.push(`| ${r.module} | ${r.ui} | ${r.aria} | ${r.pdf} | ${r.agree ? "MATCH" : "**MISMATCH**"} |`));
lines.push("", `${rows.length} modules checked, ${failures} mismatch(es).`);

const report = lines.join("\n");
fs.writeFileSync(path.join(REPORT, "consistency.md"), report, "utf8");
console.log(report);
process.exit(failures ? 1 : 0);
