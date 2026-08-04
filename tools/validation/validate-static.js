// TIER A — static, read-only validator. Starts NO server, opens NO browser.
// Covers checklist items 3,4,5,6,7 (JS presence, CSV refs, assets, broken
// relative paths, missing files) plus reference integrity for item 2.
// Safe to run at any time; only writes a report file inside tools/validation/.
const fs = require("fs");
const path = require("path");
const { ROOT, ENTRY_PAGES, MODULES, ASSET_EXT } = require("./config");
const { htmlRefs, scriptCsvRefs, csvAssetRefs, resolveAndCheck, exists, indexBasenames, resolveAsset } = require("./lib");

const results = []; // {category, source, ref, target, status}
function record(category, source, r) {
  results.push({
    category,
    source: path.relative(ROOT, source).replace(/\\/g, "/"),
    ref: r.ref,
    target: path.relative(ROOT, r.target).replace(/\\/g, "/"),
    status: r.exists ? "OK" : "MISSING",
  });
}

function checkHtml(relHtml, category) {
  const abs = path.join(ROOT, relHtml);
  if (!exists(abs)) {
    results.push({ category, source: relHtml, ref: "(page)", target: relHtml, status: "PAGE_MISSING" });
    return;
  }
  for (const ref of htmlRefs(abs)) record(category, abs, resolveAndCheck(abs, ref));
}

// 2/5/6/7 — entry page references
for (const p of ENTRY_PAGES) checkHtml(p, "entry-page-ref");

for (const mod of MODULES) {
  const htmlAbs = path.join(ROOT, mod.html);
  const scriptAbs = path.join(ROOT, mod.script);

  // 3 — JavaScript file presence
  results.push({
    category: "module-script",
    source: mod.name,
    ref: mod.script,
    target: mod.script,
    status: exists(scriptAbs) ? "OK" : "MISSING",
  });

  // 5/6/7 — module HTML references
  checkHtml(mod.html, `module-html-ref:${mod.name}`);

  // 4 — CSVs the module fetches
  if (exists(scriptAbs)) {
    for (const csv of scriptCsvRefs(scriptAbs)) {
      record(`module-csv:${mod.name}`, scriptAbs, resolveAndCheck(scriptAbs, csv));
    }
  }

  // 5/7 — assets (pdf/png/...) referenced inside the module's own CSV data,
  // resolved relative to the module folder.
  if (exists(htmlAbs)) {
    const modDir = path.dirname(htmlAbs);
    const basenameIndex = indexBasenames(modDir); // models JS subfolder-prefixing
    let csvFiles = [];
    try {
      csvFiles = fs.readdirSync(modDir).filter((f) => f.toLowerCase().endsWith(".csv"));
    } catch (_) {}
    for (const csvName of csvFiles) {
      const csvAbs = path.join(modDir, csvName);
      for (const asset of csvAssetRefs(csvAbs, ASSET_EXT)) {
        const r = resolveAsset(csvAbs, asset, basenameIndex);
        record(`module-asset:${mod.name}`, csvAbs, r);
      }
    }
  }
}

// ---- Report ----
const missing = results.filter((r) => r.status !== "OK");
const byStatus = results.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});

const lines = [];
lines.push("# Static Validation Report (Tier A — read-only)");
lines.push("");
lines.push(`Generated: ${new Date().toISOString()}`);
lines.push(`Repo root: ${ROOT}`);
lines.push("");
lines.push("## Summary");
lines.push("");
lines.push("| Status | Count |");
lines.push("|--------|-------|");
for (const k of Object.keys(byStatus).sort()) lines.push(`| ${k} | ${byStatus[k]} |`);
lines.push(`| **TOTAL** | ${results.length} |`);
lines.push("");
lines.push("## Problems (non-OK)");
lines.push("");
if (missing.length === 0) {
  lines.push("None. All references resolved.");
} else {
  lines.push("| Status | Category | Source | Reference | Resolved target |");
  lines.push("|--------|----------|--------|-----------|-----------------|");
  for (const r of missing) {
    lines.push(`| ${r.status} | ${r.category} | ${r.source} | ${r.ref} | ${r.target} |`);
  }
}
lines.push("");

const outDir = path.join(__dirname, "report");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "static-report.md"), lines.join("\n"), "utf8");
fs.writeFileSync(path.join(outDir, "static-report.json"), JSON.stringify(results, null, 2), "utf8");

// Console output
console.log(lines.join("\n"));
console.log(`\nWrote: tools/validation/report/static-report.md and .json`);
process.exitCode = missing.length ? 1 : 0;
