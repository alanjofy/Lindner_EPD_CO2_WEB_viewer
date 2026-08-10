// ARIA knowledge test matrix — read-only.
//
// Runs platform/services/compass-knowledge.js in Node against the REAL
// published CSVs and asserts every answer against the raw CSV cell it must
// come from. No browser, no network, no writes to application files.
//
//   node tools/validation/aria-knowledge-matrix.mjs
//
// Exit code 0 = all checks passed. Report is printed to stdout and written to
// tools/validation/report/aria-matrix.md.

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

/* ── Browser shims: file-backed fetch + a window the classic engines attach to ── */

const win = {};
globalThis.window = win;
globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {} }),
  head: { appendChild() { throw new Error("engine script was not preloaded"); } },
};
globalThis.fetch = async (url) => {
  const rel = String(url).replace(/^\//, "");
  const abs = path.resolve(ROOT, rel);
  if (!fs.existsSync(abs)) return { ok: false, status: 404, async text() { return ""; } };
  const text = fs.readFileSync(abs, "utf8");
  return { ok: true, status: 200, async text() { return text; } };
};

// Load the two calculation engines exactly as the browser would.
for (const engine of ["boden/floor-engine.js", "stutzen/pedestal-engine.js"]) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, engine), "utf8"), { filename: engine });
}

const CK = await import(pathToFileURL(path.join(ROOT, "platform/services/compass-knowledge.js")).href);

/* ── Raw CSV reader used ONLY to build expected values independently ── */

function readCsv(rel) {
  const text = fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i], n = text[i + 1];
    if (c === '"') { if (quoted && n === '"') { cell += '"'; i += 1; } else quoted = !quoted; }
    else if (c === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) { if (c === "\r" && n === "\n") i += 1; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const header = rows[0].map((h) => h.normalize("NFKC").replace(/\s+/g, " ").trim());
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => {
    const rec = {};
    header.forEach((h, i) => { rec[h] = (r[i] ?? "").normalize("NFKC").replace(/\s+/g, " ").trim(); });
    return rec;
  });
}

/* ── Tiny assertion harness ── */

const results = [];
let failures = 0;

function check(module, item, expected, actual) {
  const pass = String(expected) === String(actual);
  if (!pass) failures += 1;
  results.push({ module, item, expected: String(expected), actual: String(actual), pass });
}

async function safe(module, item, fn) {
  try { await fn(); }
  catch (error) { failures += 1; results.push({ module, item, expected: "no error", actual: String(error.message || error), pass: false }); }
}

/* ────────────────────────────────────────────────────────────────────
   MATRIX — one representative REAL product per module
   ──────────────────────────────────────────────────────────────────── */

const LANG = "en";

// 1. BODEN
await safe("boden", "product discovery", async () => {
  const catalog = await CK.moduleCatalog("boden", { lang: LANG });
  const raw = readCsv("boden/product.csv");
  check("boden", "product count", raw.length, catalog.productCount);
  check("boden", "families", [...new Set(raw.map((r) => r.floortype))].sort().join(","),
    catalog.families.map((f) => f.family).sort().join(","));
});

const BODEN_REF = { module: "boden", family: "Raised floor", type: "LIGNA", variant: "LIGNA B 28 Wood-based panels for raised floor" };

await safe("boden", "product details / impacts / EPD / scenarios", async () => {
  const detail = await CK.productDetail(BODEN_REF, { lang: LANG });
  const impacts = readCsv("boden/impacts.csv").find((r) => r.productvariant === BODEN_REF.variant);
  const product = readCsv("boden/product.csv").find((r) => r.productvariant === BODEN_REF.variant);
  const epd = readCsv("boden/epd.csv").find((r) => r.producttype === "LIGNA");
  const info = readCsv("boden/scenario_info_en.csv").filter((r) => r.producttype === "LIGNA");

  check("boden", "variant", BODEN_REF.variant, detail.variant);
  check("boden", "declared unit", product["declared unit"], detail.specs["Declared unit"]);
  check("boden", "scenario count", product["Scenario 2"] ? 2 : 1, detail.scenarios.length);
  check("boden", "scenario 1 name", info.find((r) => r.position === "1").scenario_name, detail.scenarios[0].name);
  check("boden", "scenario 1 description", info.find((r) => r.position === "1").description, detail.scenarios[0].description);
  check("boden", "A1-A3 (scenario 1)", Number(impacts["A1-A3"]), detail.impacts[1]["A1-A3"]);
  check("boden", "C3 scenario 1", Number(impacts["C3"]), detail.impacts[1]["C3"]);
  check("boden", "C3 scenario 2", Number(impacts["C3/1"]), detail.impacts[2]["C3"]);
  check("boden", "D scenario 2", Number(impacts["D/1"]), detail.impacts[2]["D"]);
  check("boden", "A1-C4 scenario 1", Number(impacts["(A1-C4)"]), detail.impacts[1]["A1-C4"]);
  check("boden", "net carbon scenario 1",
    Number(impacts["(A1-C4)"]) + Number(impacts["D"]), detail.impacts[1].netCarbon);
  check("boden", "EPD issue date", epd["Issue date"], detail.documents.epdIssueDate);
  check("boden", "EPD file", epd["epd"], detail.documents.epdFile);
  check("boden", "module descriptions present", true, Object.keys(detail.moduleDescriptions).length > 0);
});

await safe("boden", "localization", async () => {
  const de = await CK.productDetail(BODEN_REF, { lang: "de" });
  const row = readCsv("boden/scenario_info_de.csv").find((r) => r.producttype === "LIGNA" && r.position === "1");
  check("boden", "DE scenario 1 description", row ? row.description : "", de.scenarios[0].description);
});

await safe("boden", "missing-data behaviour", async () => {
  const detail = await CK.productDetail({ module: "boden", type: "LIGNA", variant: "LIGNA Wood-based panels for raised floor" }, { lang: LANG });
  // epd.csv has no epd file / dates for this variant's product type row order —
  // whatever the CSV says, the service must not invent a value.
  const epd = readCsv("boden/epd.csv").find((r) => r.producttype === "LIGNA");
  check("boden", "no invented EPD file", epd["epd"] || "", detail.documents.epdFile);
});

// 2. WALL
await safe("wall", "product details", async () => {
  const ref = { module: "wall", type: "Lindner Life Stereo 125" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const types = readCsv("wall/types.csv").find((r) => r.product === ref.type);
  const results_ = readCsv("wall/results.csv").find((r) => r.product === ref.type);
  const info = readCsv("wall/scenario_info_en.csv").find((r) => r.producttype === ref.type && r.position === "1");
  const pdfMap = readCsv("wall/pdf_map.csv").find((r) => r.product === ref.type);
  check("wall", "family", types.type, detail.family);
  check("wall", "scenario 1 name", info.scenario_name, detail.scenarios[0].name);
  check("wall", "A1-A3", Number(results_["A1-A3"]), detail.impacts[1]["A1-A3"]);
  check("wall", "D", Number(results_["D"]), detail.impacts[1]["D"]);
  check("wall", "A1-C4", Number(results_["(A1-C4)"]), detail.impacts[1]["A1-C4"]);
  check("wall", "EPD file", pdfMap.epd, detail.documents.epdFile);
  check("wall", "LCA report", types.lca, detail.documents.lcaReportFile);
});

// 3. CEILING
await safe("ceiling", "product details", async () => {
  const ref = { module: "ceiling", type: "LMD-B 100" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const row = readCsv("ceiling/products.csv").find((r) => r.Produkttyp === ref.type);
  const info = readCsv("ceiling/scenario_info_en.csv").filter((r) => r.producttype === ref.type);
  const lca = readCsv("ceiling/filename.csv").find((r) => r.Produkttyp === ref.type);
  check("ceiling", "family", row.Produktfamilie, detail.family);
  check("ceiling", "scenario count", info.length, detail.scenarios.length);
  check("ceiling", "scenario 2 name", info.find((r) => r.position === "2").scenario_name, detail.scenarios[1].name);
  check("ceiling", "C1 fixed across scenarios", detail.impacts[1]["C1"], detail.impacts[2]["C1"]);
  check("ceiling", "C3 scenario 2", Number(row["C3/1"]), detail.impacts[2]["C3"]);
  check("ceiling", "D scenario 2", Number(row["D/1"]), detail.impacts[2]["D"]);
  const expectedTotal = ["A1-A3", "A4", "A5", "C1"].reduce((a, k) => a + Number(row[k]), 0)
    + ["C2", "C3", "C4"].reduce((a, k) => a + Number(row[k]), 0);
  check("ceiling", "A1-C4 scenario 1 (summed)", expectedTotal, detail.impacts[1]["A1-C4"]);
  check("ceiling", "LCA report", lca["lca-specific"], detail.documents.lcaReportFile);
  check("ceiling", "no EPD published", "", detail.documents.epdFile);
});

// 4. CLEAN ROOM
await safe("clean-room", "product details", async () => {
  const ref = { module: "clean-room", type: "LINE_80S_typ_2" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const row = readCsv("clean-room/products.csv").find((r) => r.Produkttyp === ref.type);
  check("clean-room", "family", row.Produktfamilie, detail.family);
  check("clean-room", "scenario 1 name", row["Scenario 1"], detail.scenarios[0].name);
  check("clean-room", "scenario 2 name", row["Scenario 2"], detail.scenarios[1].name);
  check("clean-room", "A1-A3 scenario 1", Number(row["A1-A3"]), detail.impacts[1]["A1-A3"]);
  check("clean-room", "A1-A3 scenario 2 (A1-A3.1 column)", Number(row["A1-A3.1"]), detail.impacts[2]["A1-A3"]);
  check("clean-room", "C1 scenario 2 (C1.1 column)", Number(row["C1.1"]), detail.impacts[2]["C1"]);
  check("clean-room", "D scenario 2", Number(row["D/1"]), detail.impacts[2]["D"]);
});

// 5. STUTZEN
await safe("stutzen", "product details", async () => {
  const ref = { module: "stutzen", family: "Raised floor pedestals", type: "M1", variant: "M1 15 mm" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const row = readCsv("stutzen/typesTable.csv").find((r) => r.Variant === ref.variant);
  const info = readCsv("stutzen/scenario_info_en.csv").find((r) => r.producttype === "ALL" && r.position === "1");
  const expected = win.PedestalEngine.calculate({ "wtofinstallationkit(kg)": row["Wt of installation kit (kg)"] });
  check("stutzen", "scenario name from ALL row", info.scenario_name, detail.scenarios[0].name);
  check("stutzen", "A1-A3 matches PedestalEngine", expected["A1-A3"], detail.impacts[1]["A1-A3"]);
  check("stutzen", "D matches PedestalEngine", expected["D"], detail.impacts[1]["D"]);
  check("stutzen", "A1-C4 matches PedestalEngine", expected["A1-C4"], detail.impacts[1]["A1-C4"]);
  check("stutzen", "LCA report", row.pdf, detail.documents.lcaReportFile);
});

// 6. OTHER
await safe("other", "product details + TODO handling", async () => {
  const ref = { module: "other", family: "RIBline", type: "S1", variant: "S1-100" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const impacts = readCsv("other/impacts.csv").find((r) => r.Produktvariante === ref.variant);
  const epd = readCsv("other/epd.csv").find((r) => r.producttype === "S1");
  check("other", "A1-A3", Number(impacts["A1-A3"]), detail.impacts[1]["A1-A3"]);
  check("other", "EPD declaration number", epd.declaration_number, detail.documents.declarationNumber);
  check("other", "TODO LCA report treated as missing", "", detail.documents.lcaReportFile);
});

// 7. COMPETITOR
await safe("competitor", "product details + no narrative", async () => {
  const ref = { module: "competitor", type: "KNAUF", variant: "Knauf GIFAfloor DB 30 green" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const impacts = readCsv("competitor/floor_comparison_impacts.csv").find((r) => r.productvariant_comparable === ref.variant);
  const epd = readCsv("competitor/competitor_epd.csv").find((r) => r.competitor === "KNAUF");
  check("competitor", "A1-A3", Number(impacts["A1-A3"]), detail.impacts[1]["A1-A3"]);
  check("competitor", "A1-C4 scenario 2", Number(impacts["(A1-C4)/1"]), detail.impacts[2]["A1-C4"]);
  check("competitor", "EPD valid to", epd["Valid to"], detail.documents.epdValidTo);
  check("competitor", "scenario description unavailable", "", detail.scenarios[0].description);
});

// 8. RAISED FLOOR SYSTEM — floor-only and with pedestal
await safe("raised-floor-system", "floor-only equals boden", async () => {
  const system = await CK.systemDetail({ floor: BODEN_REF }, { lang: LANG });
  const boden = await CK.productDetail(BODEN_REF, { lang: LANG });
  check("raised-floor-system", "pedestal excluded", false, system.includePedestal);
  check("raised-floor-system", "combined A1-C4 == floor A1-C4", boden.impacts[1]["A1-C4"], system.combined[1]["A1-C4"]);
  check("raised-floor-system", "combined D == floor D", boden.impacts[1]["D"], system.combined[1]["D"]);
});

await safe("raised-floor-system", "with pedestal sums both components", async () => {
  const pedestalRef = { module: "stutzen", family: "Raised floor pedestals", type: "M1", variant: "M1 15 mm" };
  const system = await CK.systemDetail({ floor: BODEN_REF, pedestal: pedestalRef }, { lang: LANG });
  const boden = await CK.productDetail(BODEN_REF, { lang: LANG });
  const pedestal = await CK.productDetail(pedestalRef, { lang: LANG });
  check("raised-floor-system", "pedestal included", true, system.includePedestal);
  check("raised-floor-system", "combined A1-A3",
    boden.impacts[1]["A1-A3"] + pedestal.impacts[1]["A1-A3"], system.combined[1]["A1-A3"]);
  check("raised-floor-system", "combined A1-C4",
    boden.impacts[1]["A1-C4"] + pedestal.impacts[1]["A1-C4"], system.combined[1]["A1-C4"]);
  check("raised-floor-system", "floor and pedestal reported separately", true,
    Boolean(system.floor && system.pedestal));
});

// 9. RETRIEVAL / anti-hallucination
await safe("retrieval", "unknown product is reported as a miss, not resolved", async () => {
  const hits = await CK.search("Zzzz Nonexistent Panel 999", { lang: LANG });
  check("retrieval", "no match for unknown product", 0, hits.length);
});

await safe("retrieval", "module question retrieves the real catalogue", async () => {
  const result = await CK.retrieve("Which products exist in Boden?", { lang: LANG });
  const catalog = result.facts.find((f) => f.kind === "catalog");
  check("retrieval", "boden catalogue retrieved", "boden", catalog ? catalog.data.module : "none");
  const text = CK.format(result);
  check("retrieval", "formatted block is grounded", true, text.includes("=== CO2 COMPASS GROUNDED FACTS ==="));
  check("retrieval", "overview lists every module", true,
    CK.MODULE_IDS.every((id) => text.includes(`- ${id} (`)));
});

await safe("retrieval", "named product is retrieved with values", async () => {
  const result = await CK.retrieve("What are the C modules for LIGNA B 28 Wood-based panels for raised floor?", { lang: LANG });
  const product = result.facts.find((f) => f.kind === "product");
  check("retrieval", "product retrieved", "LIGNA", product ? product.data.type : "none");
});

// 10. LOCALIZATION — structure must survive an untranslated narrative file.
//     German narrative content is not fully populated yet (only clean-room),
//     so DE is the case that catches "availability derived from the language
//     file" regressions.
await safe("localization", "ceiling keeps both scenarios in German", async () => {
  const detail = await CK.productDetail({ module: "ceiling", type: "LMD-B 100" }, { lang: "de" });
  const row = readCsv("ceiling/products.csv").find((r) => r.Produkttyp === "LMD-B 100");
  check("localization", "ceiling DE scenario count", 2, detail.scenarios.length);
  check("localization", "ceiling DE D scenario 2 still resolved", Number(row["D/1"]), detail.impacts[2]["D"]);
  check("localization", "ceiling DE description reported missing, not faked", "", detail.scenarios[0].description);
});

await safe("localization", "stutzen keeps its scenario in German", async () => {
  const detail = await CK.productDetail({ module: "stutzen", family: "Raised floor pedestals", type: "M1", variant: "M1 15 mm" }, { lang: "de" });
  check("localization", "stutzen DE scenario count", 1, detail.scenarios.length);
  check("localization", "stutzen DE impacts still modelled", true, detail.impacts[1]["A1-A3"] !== null);
});

await safe("localization", "clean-room German narrative is used when present", async () => {
  const detail = await CK.productDetail({ module: "clean-room", type: "LINE_80S_typ_2" }, { lang: "de" });
  const row = readCsv("clean-room/scenario_info_de.csv").find((r) => r.producttype === "LINE_80S_typ_2" && r.position === "1");
  check("localization", "clean-room DE scenario 1 description", row ? row.description : "", detail.scenarios[0].description);
});

// 11. Catalogue coverage for every module.
await safe("catalog", "every module publishes a catalogue", async () => {
  for (const moduleId of CK.MODULE_IDS) {
    const catalog = await CK.moduleCatalog(moduleId, { lang: LANG });
    check("catalog", `${moduleId} has products`, true, catalog.productCount > 0);
    check("catalog", `${moduleId} has families`, true, catalog.families.length > 0);
  }
});

/* ── Report ── */

const byModule = new Map();
results.forEach((r) => {
  if (!byModule.has(r.module)) byModule.set(r.module, []);
  byModule.get(r.module).push(r);
});

const lines = ["# ARIA Knowledge Matrix", "", `Checks: ${results.length} · Failures: ${failures}`, ""];
for (const [module, rows] of byModule) {
  lines.push(`## ${module}`, "", "| check | expected | actual | |", "|---|---|---|---|");
  rows.forEach((r) => lines.push(`| ${r.item} | \`${r.expected}\` | \`${r.actual}\` | ${r.pass ? "PASS" : "**FAIL**"} |`));
  lines.push("");
}
const report = lines.join("\n");
fs.mkdirSync(path.join(HERE, "report"), { recursive: true });
fs.writeFileSync(path.join(HERE, "report", "aria-matrix.md"), report, "utf8");

console.log(report);
console.log(failures ? `FAILED: ${failures} check(s)` : `OK: ${results.length} checks passed`);
process.exit(failures ? 1 : 0);
