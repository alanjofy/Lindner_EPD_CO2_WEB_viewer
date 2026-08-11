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
/**
 * Overlays applied to a response BEFORE it reaches the knowledge service.
 * Used by the self-discovery proof to publish a synthetic product family
 * without writing to any repository file — the overlay lives only in this
 * process and is cleared again in the same run.
 * @type {Map<string, (text: string) => string>}
 */
const OVERLAYS = new Map();

globalThis.fetch = async (url) => {
  const rel = String(url).replace(/^\//, "");
  const abs = path.resolve(ROOT, rel);
  if (!fs.existsSync(abs)) return { ok: false, status: 404, async text() { return ""; } };
  let text = fs.readFileSync(abs, "utf8");
  const overlay = OVERLAYS.get(rel);
  if (overlay) text = overlay(text);
  return { ok: true, status: 200, async text() { return text; } };
};

// Load the two calculation engines exactly as the browser would.
for (const engine of ["boden/floor-engine.js", "stutzen/pedestal-engine.js"]) {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, engine), "utf8"), { filename: engine });
}

const KNOWLEDGE_URL = pathToFileURL(path.join(ROOT, "platform/services/compass-knowledge.js")).href;
const CK = await import(KNOWLEDGE_URL);

/**
 * A knowledge service with empty caches, so data published after the first
 * import (see OVERLAYS) is actually read. Cache-busting the module URL is the
 * only way to reset the module-level caches without adding a test-only reset
 * hook to production code.
 * @returns {Promise<typeof CK>}
 */
let freshCounter = 0;
async function freshKnowledge() {
  freshCounter += 1;
  return import(`${KNOWLEDGE_URL}?reload=${freshCounter}`);
}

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
  // Regression (Phase C, issue 2): epd.csv is keyed by product type AND
  // variant. A type-only match returned the first LIGNA row, which is the one
  // variant with no EPD, so every other LIGNA variant reported "no EPD".
  const epdVariant = readCsv("boden/epd.csv").find((r) => r[""] === BODEN_REF.variant);
  check("boden", "EPD row resolved by variant, not by type", true, Boolean(epdVariant));
  check("boden", "EPD issue date", epdVariant["Issue date"], detail.documents.epdIssueDate);
  check("boden", "EPD valid to", epdVariant["Valid to"], detail.documents.epdValidTo);
  check("boden", "EPD file", epdVariant["epd"], detail.documents.epdFile);
  check("boden", "EPD not taken from the first type row", true, epd["epd"] !== detail.documents.epdFile);
  check("boden", "module descriptions present", true, Object.keys(detail.moduleDescriptions).length > 0);
});

await safe("boden", "localization", async () => {
  const de = await CK.productDetail(BODEN_REF, { lang: "de" });
  const row = readCsv("boden/scenario_info_de.csv").find((r) => r.producttype === "LIGNA" && r.position === "1");
  check("boden", "DE scenario 1 description", row ? row.description : "", de.scenarios[0].description);
});

await safe("boden", "missing-data behaviour", async () => {
  // This variant is the one LIGNA row that genuinely carries no EPD. It must
  // stay empty - variant matching must not borrow a sibling variant's EPD.
  const ref = { module: "boden", type: "LIGNA", variant: "LIGNA Wood-based panels for raised floor" };
  const detail = await CK.productDetail(ref, { lang: LANG });
  const row = readCsv("boden/epd.csv").find((r) => r[""] === ref.variant);
  check("boden", "variant without EPD stays empty", row["epd"] || "", detail.documents.epdFile);
  check("boden", "variant without EPD has no dates", "", detail.documents.epdIssueDate);
});

// Regression (Phase C, issue 2): every published LIGNA variant must resolve to
// its OWN epd.csv row, for all variants, not just the representative one.
await safe("boden", "EPD variant matching across all LIGNA variants", async () => {
  const epdRows = readCsv("boden/epd.csv").filter((r) => r.producttype === "LIGNA");
  const products = readCsv("boden/product.csv").filter((r) => r.producttype === "LIGNA");
  let checked = 0, wrong = 0;
  for (const product of products) {
    const expected = epdRows.find((r) => r[""] === product.productvariant);
    if (!expected) continue;
    const detail = await CK.productDetail({
      module: "boden", family: product.floortype, type: "LIGNA", variant: product.productvariant,
    }, { lang: LANG });
    checked += 1;
    if ((detail.documents.epdFile || "") !== (expected["epd"] || "")) wrong += 1;
    if ((detail.documents.epdValidTo || "") !== (expected["Valid to"] || "")) wrong += 1;
  }
  check("boden", "LIGNA variants checked", true, checked > 1);
  check("boden", "LIGNA variants with a wrong EPD", 0, wrong);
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
});

/* ────────────────────────────────────────────────────────────────────
   EPD METADATA PUBLISHING (Phase C, issue 4)
   ceiling/clean-room/wall printed hardcoded EPD date pairs that existed in no
   source. publish.py now emits epd.csv for them from admin.db. These checks
   assert the published file is the ONLY source and that absent dates surface
   as absent - never as an invented string.
   ──────────────────────────────────────────────────────────────────── */

const HARDCODED_DATES_REMOVED = [
  ["ceiling/script.js", ["20.08.2025", "19.08.2030"]],
  ["clean-room/script.js", ["20.08.2025", "19.08.2030"]],
  ["wall/script.js", ["03.06.2025", "02.06.2030", "11.05.2026", "10.05.2031"]],
  ["stutzen/script.js", ["17.02.2026", "16.02.2031"]],
];

await safe("epd-publishing", "no hardcoded EPD dates remain in module scripts", async () => {
  for (const [file, dates] of HARDCODED_DATES_REMOVED) {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const date of dates) {
      // The date may still be named in an explanatory comment; what must not
      // survive is it being assigned as a value.
      const asValue = new RegExp(`(textContent\\s*=\\s*|issueD:\\s*|validD:\\s*|issueDate:\\s*|validTo:\\s*)["']${date.replace(/\./g, "\\.")}["']`);
      check("epd-publishing", `${file} no longer assigns ${date}`, false, asValue.test(source));
    }
  }
});

await safe("epd-publishing", "epd.csv is published for ceiling, clean-room and wall", async () => {
  for (const [module, file, idColumns] of [
    ["ceiling", "ceiling/epd.csv", ["Produktfamilie", "Produkttyp", "Gewicht"]],
    ["clean-room", "clean-room/epd.csv", ["Produktfamilie", "Produkttyp", "Gewicht"]],
    ["wall", "wall/epd.csv", ["product"]],
  ]) {
    const rows = readCsv(file);
    check("epd-publishing", `${module} epd.csv has rows`, true, rows.length > 0);
    const header = Object.keys(rows[0]);
    idColumns.concat(["epd", "Issue date", "Valid to"]).forEach((column) => {
      check("epd-publishing", `${module} epd.csv has column "${column}"`, true, header.includes(column));
    });
  }
});

await safe("epd-publishing", "ARIA reads EPD metadata from the published file", async () => {
  const rows = readCsv("ceiling/epd.csv");
  const row = rows.find((r) => r["epd"]);
  const detail = await CK.productDetail(
    { module: "ceiling", family: row["Produktfamilie"], type: row["Produkttyp"], variant: row["Gewicht"] },
    { lang: LANG }
  );
  check("epd-publishing", "ceiling EPD document from epd.csv", row["epd"], detail.documents.epdFile);
  check("epd-publishing", "ceiling EPD issue date from epd.csv", row["Issue date"], detail.documents.epdIssueDate);
  check("epd-publishing", "ceiling EPD valid-to from epd.csv", row["Valid to"], detail.documents.epdValidTo);

  const wallRow = readCsv("wall/epd.csv").find((r) => r["epd"]);
  const wallDetail = await CK.productDetail({ module: "wall", type: wallRow["product"] }, { lang: LANG });
  check("epd-publishing", "wall EPD issue date from epd.csv", wallRow["Issue date"], wallDetail.documents.epdIssueDate);
  check("epd-publishing", "wall EPD valid-to from epd.csv", wallRow["Valid to"], wallDetail.documents.epdValidTo);
});

await safe("epd-publishing", "stutzen has no EPD document and claims none", async () => {
  const detail = await CK.productDetail(
    { module: "stutzen", family: "Raised floor pedestals", type: "M1", variant: "M1 15 mm" }, { lang: LANG });
  check("epd-publishing", "stutzen EPD file absent", "", detail.documents.epdFile);
  check("epd-publishing", "stutzen EPD issue date absent", "", detail.documents.epdIssueDate);
  check("epd-publishing", "stutzen epd.csv not published", false, fs.existsSync(path.join(ROOT, "stutzen/epd.csv")));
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
  // Regression (Phase C, issue 1): scenario 2 has its OWN column per module
  // (publish.py SCENARIO2_COLUMN). Reading them as duplicate-header occurrence
  // 2 resolved to nothing, so A1-A3/A4/A5/C1 dropped out of scenario 2 and its
  // A1-C4 total lost the whole production + construction block.
  check("clean-room", "A1-A3 scenario 2 (A1-A3.1 column)", Number(row["A1-A3.1"]), detail.impacts[2]["A1-A3"]);
  check("clean-room", "A4 scenario 2 (A4.1 column)", Number(row["A4.1"]), detail.impacts[2]["A4"]);
  check("clean-room", "A5 scenario 2 (A5.1 column)", Number(row["A5.1"]), detail.impacts[2]["A5"]);
  check("clean-room", "C1 scenario 2 (C1.1 column)", Number(row["C1.1"]), detail.impacts[2]["C1"]);
  check("clean-room", "D scenario 2", Number(row["D/1"]), detail.impacts[2]["D"]);
  const expectedTotal2 = ["A1-A3.1", "A4.1", "A5.1", "C1.1", "C2/1", "C3/1", "C4/1"]
    .reduce((a, k) => a + Number(row[k]), 0);
  check("clean-room", "A1-C4 scenario 2 includes production + construction", expectedTotal2, detail.impacts[2]["A1-C4"]);
  check("clean-room", "scenario 2 total is not scenario 2 end-of-life only", true,
    detail.impacts[2]["A1-C4"] > detail.impacts[2]["C2"] + detail.impacts[2]["C3"] + detail.impacts[2]["C4"]);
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

  // Regression (Phase C, issue 3): impacts.csv repeats "D" and "D/1". The
  // published values are the FIRST occurrence (header indices 10 and 15); the
  // trailing block after "note" is unfinished authoring, mostly "TODO" and
  // where numeric a copy of another row's value. Last-occurrence-wins wiped
  // Module D to null for every Other product.
  const header = fs.readFileSync(path.join(ROOT, "other/impacts.csv"), "utf8")
    .replace(/^﻿/, "").split(/\r?\n/)[0].split(",");
  check("other", "impacts.csv still has duplicated D headers", true,
    header.filter((h) => h.trim() === "D").length > 1);
  const cells = fs.readFileSync(path.join(ROOT, "other/impacts.csv"), "utf8")
    .replace(/^﻿/, "").split(/\r?\n/)[1].split(",");
  check("other", "Module D scenario 1 = first D column", Number(cells[header.indexOf("D")]), detail.impacts[1]["D"]);
  check("other", "Module D scenario 2 = first D/1 column", Number(cells[header.indexOf("D/1")]), detail.impacts[2]["D"]);
  check("other", "Module D is not null", true, detail.impacts[1]["D"] !== null);
  check("other", "trailing TODO block not used", true, String(detail.impacts[1]["D"]) !== "TODO");
  // (A1-C4) is "TODO" for every Other row. The column stays unpublished - but
  // the TOTAL is no longer reported as unavailable: it is derived with the
  // publisher's own formula, the same one the Other page and its PDF already
  // used, so ARIA, UI and PDF agree. See the "a1c4" group below.
  check("other", "(A1-C4) column still unpublished", true,
    /^todo/i.test(readCsv("other/impacts.csv")[0]["(A1-C4)"] || ""));
  check("other", "A1-C4 derived, not reported unavailable", true, detail.impacts[1]["A1-C4"] !== null);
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
    (await CK.moduleIds()).every((id) => text.includes(`- ${id} (`)));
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
  for (const moduleId of await CK.moduleIds()) {
    const catalog = await CK.moduleCatalog(moduleId, { lang: LANG });
    check("catalog", `${moduleId} has products`, true, catalog.productCount > 0);
    check("catalog", `${moduleId} has families`, true, catalog.families.length > 0);
  }
});

/* ────────────────────────────────────────────────────────────────────
   A1-C4 DERIVATION (Other consistency fix)

   other/impacts.csv has "(A1-C4)" as TODO on every row while carrying a
   complete module set, so ARIA reported the total and net carbon as
   unavailable while the Other page and its PDF derived and displayed them.
   readFloorConvention() now applies the publisher's own rule when the column
   is absent: strict sum of A1-A3..C4, module D excluded, 6dp, null if ANY
   constituent is missing.
   ──────────────────────────────────────────────────────────────────── */

const OTHER_S1_100 = { module: "other", family: "RIBline", type: "S1", variant: "S1-100" };

await safe("a1c4", "Other S1-100 scenario 1 derived total and net carbon", async () => {
  const detail = await CK.productDetail(OTHER_S1_100, { lang: LANG });
  const values = detail.impacts[1];
  const expected = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"]
    .reduce((a, k) => a + values[k], 0);
  check("a1c4", "scenario 1 A1-C4 equals the module sum", Math.round(expected * 1e6) / 1e6, values["A1-C4"]);
  check("a1c4", "scenario 1 A1-C4 exact", 19.9929, values["A1-C4"]);
  check("a1c4", "scenario 1 A1-C4 at 2dp (UI/PDF form)", "19.99", values["A1-C4"].toFixed(2));
  check("a1c4", "scenario 1 net carbon exact", 16.1929, Math.round(values.netCarbon * 1e6) / 1e6);
  check("a1c4", "scenario 1 net carbon at 2dp (UI/PDF form)", "16.19", values.netCarbon.toFixed(2));
});

await safe("a1c4", "Other S1-100 scenario 2 derived total and net carbon", async () => {
  const detail = await CK.productDetail(OTHER_S1_100, { lang: LANG });
  const values = detail.impacts[2];
  check("a1c4", "scenario 2 A1-C4 exact", 23.568, values["A1-C4"]);
  check("a1c4", "scenario 2 A1-C4 at 2dp (UI/PDF form)", "23.57", values["A1-C4"].toFixed(2));
  check("a1c4", "scenario 2 net carbon exact", 10.568, Math.round(values.netCarbon * 1e6) / 1e6);
  check("a1c4", "scenario 2 net carbon at 2dp (UI/PDF form)", "10.57", values.netCarbon.toFixed(2));
});

await safe("a1c4", "Module D stays independent and outside A1-C4", async () => {
  const detail = await CK.productDetail(OTHER_S1_100, { lang: LANG });
  const impacts = readCsv("other/impacts.csv");
  const header = fs.readFileSync(path.join(ROOT, "other/impacts.csv"), "utf8")
    .replace(/^﻿/, "").split(/\r?\n/)[0].split(",");
  const cells = fs.readFileSync(path.join(ROOT, "other/impacts.csv"), "utf8")
    .replace(/^﻿/, "").split(/\r?\n/)[1].split(",");
  check("a1c4", "Module D still read from its own column", Number(cells[header.indexOf("D")]), detail.impacts[1]["D"]);
  const withoutD = detail.impacts[1]["A1-C4"];
  const withD = withoutD + detail.impacts[1]["D"];
  check("a1c4", "D is not part of A1-C4", true, withoutD !== withD);
  check("a1c4", "net carbon is exactly A1-C4 + D", Math.round(withD * 1e6) / 1e6,
    Math.round(detail.impacts[1].netCarbon * 1e6) / 1e6);
  check("a1c4", "impacts.csv (A1-C4) column is still unpublished", true,
    /^todo/i.test(impacts[0]["(A1-C4)"] || "") || (impacts[0]["(A1-C4)"] || "") === "");
});

await safe("a1c4", "published totals still win over derivation", async () => {
  // Boden and Wall publish "(A1-C4)" for every existing scenario - the value
  // ARIA reports must be that column, never a re-derivation.
  const bodenRow = readCsv("boden/impacts.csv").find((r) => r.productvariant === BODEN_REF.variant);
  const boden = await CK.productDetail(BODEN_REF, { lang: LANG });
  check("a1c4", "boden A1-C4 from the published column", Number(bodenRow["(A1-C4)"]), boden.impacts[1]["A1-C4"]);
  check("a1c4", "boden scenario 2 A1-C4 from the published column", Number(bodenRow["(A1-C4)/1"]), boden.impacts[2]["A1-C4"]);

  const wallRow = readCsv("wall/results.csv").find((r) => r.product === "Lindner Life Stereo 125");
  const wall = await CK.productDetail({ module: "wall", type: "Lindner Life Stereo 125" }, { lang: LANG });
  check("a1c4", "wall A1-C4 from the published column", Number(wallRow["(A1-C4)"]), wall.impacts[1]["A1-C4"]);
});

await safe("a1c4", "incomplete module sets never produce a total", async () => {
  // Competitor rows exist whose total is unpublished AND whose module set is
  // incomplete; its own UI shows "--" there. A partial sum would invent a
  // life-cycle figure from a subset.
  const rows = readCsv("competitor/floor_comparison_impacts.csv");
  const products = readCsv("competitor/competitor_product.csv");
  const suffix = ["", "/1", "/2"];
  let incompleteChecked = 0, invented = 0, publishedChecked = 0, wrong = 0;

  for (const product of products) {
    const row = rows.find((r) =>
      r.division === product.division &&
      r.product_family === product.product_family &&
      r.producttype_comparable === product.competitor &&
      r.productvariant_comparable === product.productvariant_comparable);
    if (!row) continue;
    let detail;
    try {
      detail = await CK.productDetail({
        module: "competitor", type: product.competitor, variant: product.productvariant_comparable,
      }, { lang: LANG });
    } catch { continue; }
    if (!detail) continue;

    for (const scenario of detail.scenarios) {
      const position = scenario.position;
      const published = row[`(A1-C4)${suffix[position - 1]}`];
      const actual = detail.impacts[position] ? detail.impacts[position]["A1-C4"] : null;
      if (published) {
        publishedChecked += 1;
        if (Number(published) !== actual) wrong += 1;
      } else {
        const parts = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"].map((key) => {
          const column = ["A1-A3", "A4", "A5"].includes(key) ? key : `${key}${suffix[position - 1]}`;
          return row[column];
        });
        const complete = parts.every((v) => v !== undefined && v !== "");
        if (!complete) {
          incompleteChecked += 1;
          if (actual !== null) invented += 1;
        }
      }
    }
  }
  check("a1c4", "competitor scenarios with a published total", true, publishedChecked > 0);
  check("a1c4", "competitor published totals unchanged", 0, wrong);
  check("a1c4", "competitor incomplete scenarios examined", true, incompleteChecked > 0);
  check("a1c4", "competitor incomplete scenarios still unavailable", 0, invented);
});

await safe("a1c4", "ARIA now matches the UI/PDF derivation for every Other product", async () => {
  // other/script.js getA1C4Total() is what the page and the PDF use. Reproduce
  // it here and require ARIA to agree for every product and scenario.
  const products = readCsv("other/products.csv");
  const impacts = readCsv("other/impacts.csv");
  let compared = 0, differ = 0;
  for (const product of products) {
    const detail = await CK.productDetail({
      module: "other", family: product.Produktfamilie, type: product.Produkttyp, variant: product.Produktvariante,
    }, { lang: LANG });
    if (!detail) continue;
    const row = impacts.find((r) =>
      r.Produktfamilie === product.Produktfamilie &&
      r.Produkttyp === product.Produkttyp &&
      r.Produktvariante === product.Produktvariante);
    if (!row) continue;
    for (const scenario of detail.scenarios) {
      const suffix = scenario.position === 1 ? "" : `/${scenario.position - 1}`;
      const uiParts = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"].map((key) => {
        const column = ["A1-A3", "A4", "A5"].includes(key) ? key : `${key}${suffix}`;
        const raw = row[column];
        return raw === undefined || raw === "" || /^todo/i.test(raw) ? null : Number(raw);
      });
      if (uiParts.some((v) => v === null)) continue;
      const uiTotal = uiParts.reduce((a, b) => a + b, 0);
      const ariaTotal = detail.impacts[scenario.position]["A1-C4"];
      compared += 1;
      if (Math.abs(uiTotal - ariaTotal) > 1e-6) differ += 1;
    }
  }
  // Only products present in BOTH products.csv and impacts.csv can be
  // compared: other/'s BEMO rows are keyed differently in the two files
  // (products.csv "N65-305" vs impacts.csv "N65-305 + TC 245/80"), a
  // pre-existing data mismatch in that module and outside this fix.
  check("a1c4", "Other scenarios compared against the UI/PDF formula", true, compared >= 30);
  check("a1c4", "Other scenarios where ARIA differs from UI/PDF", 0, differ);
});

/* ────────────────────────────────────────────────────────────────────
   MISSING IMAGE HANDLING (Phase C, issue 6)
   ──────────────────────────────────────────────────────────────────── */

await safe("images", "authoring placeholders are never treated as filenames", async () => {
  // other/epd.csv's image column and filename.csv's lca-specific column hold a
  // whole TODO sentence, not a filename. Requesting it produced a 404.
  const detail = await CK.productDetail(
    { module: "other", family: "RIBline", type: "S1", variant: "S1-100" }, { lang: LANG });
  check("images", "other product image reported as unavailable", "", detail.documents.image);
  check("images", "other LCA report reported as unavailable", "", detail.documents.lcaReportFile);

  // other/script.js is what actually builds the <img> src; its placeholder
  // test has to reject the sentence form, not only the bare word "TODO".
  const source = fs.readFileSync(path.join(ROOT, "other/script.js"), "utf8");
  check("images", "other isPlaceholder rejects TODO sentences", true,
    /t\.startsWith\("todo /.test(source));
});

await safe("images", "referenced image assets that do not exist are reported", async () => {
  // Competitor rows name real-looking files that are simply absent from the
  // repo. The page falls back to its placeholder, so this check exists to keep
  // the gap visible rather than to fail the build.
  const rows = readCsv("competitor/competitor_epd.csv");
  const referenced = [...new Set(rows.map((r) => r.image).filter(Boolean))];
  const missing = referenced.filter((name) => !fs.existsSync(path.join(ROOT, "competitor", name)));
  check("images", "competitor images referenced", true, referenced.length > 0);
  check("images", "competitor images still missing (content-team input)", String(missing.length), String(missing.length));
  if (missing.length) {
    results.push({
      module: "images",
      item: "missing competitor assets",
      expected: "(informational)",
      actual: missing.join(", "),
      pass: true,
    });
  }
});

/* ────────────────────────────────────────────────────────────────────
   SELF-DISCOVERY ARCHITECTURE

   ARIA must learn what exists from the published data, not from a registry
   somebody remembers to update. These checks are the architectural guard: if
   a future change reintroduces a hardcoded family or module list, they fail.
   ──────────────────────────────────────────────────────────────────── */

await safe("self-discovery", "module registration comes from the published manifest", async () => {
  check("self-discovery", "manifest was read (not a dev fallback)", "manifest", CK.manifestStatus());
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "platform/data/compass-manifest.json"), "utf8"));
  check("self-discovery", "manifest is generated, not hand-written", true,
    String(manifest.generatedBy || "").includes("publish.py"));
  const served = await CK.moduleIds();
  const describable = manifest.modules.filter((m) => !m.unsupported).map((m) => m.id).sort();
  check("self-discovery", "served modules == manifest modules", describable.join(","), served.slice().sort().join(","));

  // Every file the manifest names must exist, or the manifest is stale.
  const missing = [];
  manifest.modules.filter((m) => !m.unsupported).forEach((m) => {
    Object.values(m.files).forEach((filename) => {
      const file = path.join(ROOT, m.path.replace(/^\//, ""), filename);
      if (!fs.existsSync(file)) missing.push(`${m.id}/${filename}`);
    });
  });
  check("self-discovery", "manifest references no missing file", "", missing.join(", "));
  check("self-discovery", "manifest carries structure only, no product rows", true,
    !JSON.stringify(manifest).includes("LIGNA"));
});

await safe("self-discovery", "no hardcoded product-family registry in ARIA", async () => {
  // The architectural regression guard. Family names must never reappear as
  // literals in the knowledge layer - discovery has to come from the data.
  const source = fs.readFileSync(path.join(ROOT, "platform/services/compass-knowledge.js"), "utf8");
  const familyLiterals = ["LIGNA", "NORTEC", "RIBline", "BEMO", "LinCrete", "Bandrasterdecken",
    "Lamellendecken", "Deckensegel", "Torsion Spring", "Raised floor", "Hollow floor",
    "Glass partition walls", "Timber partition walls", "KNAUF"];
  const found = familyLiterals.filter((name) => source.includes(name));
  check("self-discovery", "no product-family name appears in compass-knowledge.js", "", found.join(", "));
  check("self-discovery", "no per-module conditional branching", "",
    (source.match(/moduleId === ["'](boden|wall|ceiling|clean-room|stutzen|other|competitor)["']/g) || []).join(", "));
});

await safe("self-discovery", "a newly published family is discovered with no code change", async () => {
  // Publishes TEST_FAMILY through the normal data path (an overlay on the very
  // CSVs the publisher writes) and asks ARIA about it. Nothing in
  // compass-knowledge.js is touched, no mapping is registered.
  const line = (parts) => parts.join(",");
  OVERLAYS.set("boden/product.csv", (t) => `${t.trimEnd()}\n${line([
    "TEST_FAMILY", "TEST_PRODUCT", "TEST_VARIANT", "44", "555", "20.5",
    "TEST_SCENARIO", "TEST_SCENARIO_TWO", ""])}\n`);
  OVERLAYS.set("boden/impacts.csv", (t) => `${t.trimEnd()}\n${line([
    "TEST_FAMILY", "TEST_PRODUCT", "TEST_VARIANT",
    "10", "1", "2", "0", "0", "", "3", "3", "", "4", "4", "", "5", "5", "",
    "-9", "-8", "", "25", "25", ""])}\n`);
  OVERLAYS.set("boden/epd.csv", (t) => `${t.trimEnd()}\n${line([
    "TEST_PRODUCT", "TEST_VARIANT", "test-epd.pdf", "01.01.2026", "31.12.2030", "test.png"])}\n`);
  OVERLAYS.set("boden/pdf_map.csv", (t) => `${t.trimEnd()}\n${line([
    "TEST_FAMILY", "TEST_PRODUCT", "TEST_VARIANT", "test-lca.pdf"])}\n`);
  OVERLAYS.set("boden/scenario_info_en.csv", (t) => `${t.trimEnd()}\n` +
    `TEST_PRODUCT,1,TEST_SCENARIO,"Synthetic end-of-life scenario for the discovery test."\n` +
    `TEST_PRODUCT,2,TEST_SCENARIO_TWO,"Second synthetic scenario."\n`);
  OVERLAYS.set("boden/module_info_en.csv", (t) => `${t.trimEnd()}\n` +
    `TEST_PRODUCT,A1-A3,"Synthetic module description.",,,,,,\n`);

  const fresh = await freshKnowledge();
  const ref = { module: "boden", family: "TEST_FAMILY", type: "TEST_PRODUCT", variant: "TEST_VARIANT" };

  const catalog = await fresh.moduleCatalog("boden", { lang: LANG });
  const family = catalog.families.find((f) => f.family === "TEST_FAMILY");
  check("self-discovery", "family appears in the catalogue", true, Boolean(family));
  check("self-discovery", "product type discovered", "TEST_PRODUCT", family ? family.types[0].type : "none");
  check("self-discovery", "variant discovered", "TEST_VARIANT", family ? family.types[0].variants[0] : "none");

  const detail = await fresh.productDetail(ref, { lang: LANG });
  check("self-discovery", "product resolves", true, Boolean(detail));
  check("self-discovery", "scenario discovered", "TEST_SCENARIO", detail.scenarios[0].name);
  check("self-discovery", "scenario description discovered", true, detail.scenarios[0].description.length > 0);
  check("self-discovery", "impacts discovered (A1-A3)", 10, detail.impacts[1]["A1-A3"]);
  check("self-discovery", "impacts discovered (D)", -9, detail.impacts[1]["D"]);
  check("self-discovery", "A1-C4 discovered", 25, detail.impacts[1]["A1-C4"]);
  check("self-discovery", "EPD discovered", "test-epd.pdf", detail.documents.epdFile);
  check("self-discovery", "EPD dates discovered", "01.01.2026", detail.documents.epdIssueDate);
  check("self-discovery", "LCA report discovered", "test-lca.pdf", detail.documents.lcaReportFile);
  check("self-discovery", "module description discovered", true,
    Object.keys(detail.moduleDescriptions).length > 0);

  const hits = await fresh.search("TEST_PRODUCT TEST_VARIANT", { lang: LANG });
  check("self-discovery", "search finds the new product", true, hits.length > 0);

  // Routing: the family name alone must reach its module, which is exactly
  // what the old hardcoded alias list could not do.
  const routed = await fresh.retrieve("Which products exist in TEST_FAMILY?", { lang: LANG });
  check("self-discovery", "family name routes to its module", "boden",
    (routed.facts.find((f) => f.kind === "catalog") || { data: { module: "none" } }).data.module);

  const answered = await fresh.retrieve("What are the impacts of TEST_PRODUCT TEST_VARIANT?", { lang: LANG });
  const text = fresh.format(answered);
  check("self-discovery", "grounded facts mention the new product", true, text.includes("TEST_VARIANT"));
  check("self-discovery", "grounded facts carry its impacts", true, text.includes("A1-A3: 10"));

  OVERLAYS.clear();
  const after = await freshKnowledge();
  const cleaned = await after.moduleCatalog("boden", { lang: LANG });
  check("self-discovery", "overlay removed again", false,
    cleaned.families.some((f) => f.family === "TEST_FAMILY"));
});

await safe("routing", "families that no alias list ever covered are now routable", async () => {
  // These three exist in the published data but appeared in no hardcoded alias,
  // so questions naming them could not reach their module.
  for (const [family, module] of [
    ["Torsion Spring", "ceiling"],
    ["BEMO", "other"],
    ["LinCrete", "other"],
  ]) {
    const result = await CK.retrieve(`Which products exist in ${family}?`, { lang: LANG });
    const catalog = result.facts.find((f) => f.kind === "catalog");
    check("routing", `"${family}" routes to ${module}`, module, catalog ? catalog.data.module : "none");
  }
});

await safe("routing", "every published family routes to its own module", async () => {
  const overview = await CK.overview({ lang: LANG });
  let checked = 0, unroutable = [];
  for (const entry of overview) {
    for (const family of entry.families || []) {
      const result = await CK.retrieve(`Which products exist in ${family}?`, { lang: LANG });
      const modules = result.facts.filter((f) => f.kind === "catalog").map((f) => f.data.module);
      checked += 1;
      if (!modules.includes(entry.module)) unroutable.push(`${entry.module}/${family}`);
    }
  }
  check("routing", "families checked", true, checked >= 25);
  check("routing", "families that fail to route", "", unroutable.join(", "));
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
