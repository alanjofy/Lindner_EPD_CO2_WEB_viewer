// platform/services/compass-knowledge.js
// Read-only knowledge/retrieval layer over the PUBLISHED CO2 Compass CSVs -
// the exact same files every module's script.js fetches and every PDF export
// reads. Nothing here duplicates business data: it loads those CSVs, applies
// each module's own already-agreed key-matching and scenario-column rules,
// and hands back plain facts. admin.db is the authoring store and is NOT a
// runtime source; publish.py is what turns it into these CSVs.
//
// Why a browser-side service and not a server endpoint: the Compass pages are
// static and the only backend in the repo (aria/server.js) is a local-dev LLM
// proxy that serves aria/ alone. A module that runs in the page works in every
// hosting setup and reads byte-identical data to the UI by construction.
//
// The two calculation engines (window.FloorEngine, window.PedestalEngine) are
// LOADED, never reimplemented - impact resolution and pedestal modelling must
// stay single-sourced, so this file injects the existing classic scripts on
// demand instead of copying their column rules or coefficients.

import {
  fetchCsv,
  parseCsv,
  parseCsvUniqueHeaders,
  field,
  cleanKeyText,
  normalizeText,
} from "./csv.js";
import { toNumber } from "./numeric.js";

/** EN 15804+A2 module codes, in the fixed order every module renders them. */
export const EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"];

/** Cells that mean "no data" even though the CSV has a value there.
 *  other/*.csv legitimately carries authoring placeholders. */
const MISSING_TOKENS = new Set(["", "-", "--", "n/a", "na", "tbd"]);

/**
 * @param {unknown} value
 * @returns {string} the value, or "" when the cell means "not available"
 */
function present(value) {
  const text = normalizeText(value);
  const key = text.toLowerCase();
  if (MISSING_TOKENS.has(key)) return "";
  if (key.startsWith("todo")) return "";
  return text;
}

/* ────────────────────────────────────────────────────────────────────
   ENGINE LOADING — reuse, never reimplement
   ──────────────────────────────────────────────────────────────────── */

const scriptPromises = new Map();

function loadClassicScript(src) {
  if (scriptPromises.has(src)) return scriptPromises.get(src);
  const promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-compass-knowledge="${src}"]`);
    if (existing) return resolve();
    const el = document.createElement("script");
    el.src = src;
    el.dataset.compassKnowledge = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(el);
  });
  scriptPromises.set(src, promise);
  return promise;
}

async function floorEngine() {
  if (!window.FloorEngine) await loadClassicScript("/boden/floor-engine.js");
  return window.FloorEngine;
}

async function pedestalEngine() {
  if (!window.PedestalEngine) await loadClassicScript("/stutzen/pedestal-engine.js");
  return window.PedestalEngine;
}

/* ────────────────────────────────────────────────────────────────────
   SCENARIO-COLUMN CONVENTIONS
   Each module's split of "fixed" vs "scenario-dependent" modules is its
   own dataset's property - see the comments in boden/floor-engine.js and
   ceiling/script.js, which explicitly warn against unifying them.
   ──────────────────────────────────────────────────────────────────── */

/**
 * boden / wall / other / competitor: FloorEngine's generic reader, plus the
 * platform's own A1-C4 rule for datasets whose "(A1-C4)" column was never
 * filled in.
 *
 * FloorEngine is a pure column reader by design (see its header comment) and
 * has no fallback. That is right for boden and wall, whose published totals
 * cover every existing scenario, but other/impacts.csv has "(A1-C4)" as TODO
 * on every row while carrying a complete set of module values - so ARIA
 * reported the total and net carbon as unavailable while the Other page and
 * its PDF export both derived and displayed them (other/script.js
 * getA1C4Total()). Same product, two answers.
 *
 * The derivation is not a new rule: publish.py generates "(A1-C4)" as
 * round(sum(A1-A3, A4, A5, C1..C4), 6) with module D excluded, and boden's
 * published column matches that sum exactly on all 67 rows. This reproduces
 * the publisher's formula AND its all-or-nothing missing-value rule
 * (publish.py: "if any(v is None for v in totals[pos]): append('')").
 *
 * Strictness matters: competitor has 16 published scenarios that carry no
 * total AND an incomplete module set, and its own UI shows "--" for them. A
 * partial sum would invent a figure there from a subset of the life cycle.
 */
async function readFloorConvention(row, position) {
  const engine = await floorEngine();
  const values = engine.getImpact(row, position);
  if (values["A1-C4"] === null) {
    values["A1-C4"] = strictA1C4(values);
  }
  return values;
}

/**
 * A1-C4 = A1-A3 + A4 + A5 + C1 + C2 + C3 + C4, module D excluded per
 * EN 15804. Null unless ALL seven are present. Rounded to 6 decimals, the
 * same precision publish.py writes, so a derived total can never show float
 * summation noise a published one wouldn't have.
 * @param {Record<string, number|null>} values
 * @returns {number|null}
 */
function strictA1C4(values) {
  const parts = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"].map((key) => values[key]);
  if (parts.some((value) => value === null || value === undefined || !Number.isFinite(value))) {
    return null;
  }
  return Math.round(parts.reduce((a, b) => a + b, 0) * 1e6) / 1e6;
}

/** ceiling: A1-A3/A4/A5/C1 fixed, C2/C3/C4/D suffixed, total summed. */
function readCeilingConvention(row, position) {
  const fixed = ["A1-A3", "A4", "A5", "C1"];
  const out = {};
  EN15804_MODULES.forEach((key) => {
    const column = fixed.includes(key) ? key : (position === 1 ? key : `${key}/${position - 1}`);
    out[key] = toNumber(field(row, column));
  });
  out["A1-C4"] = sumModules(out);
  return out;
}

/** clean-room: every module has its own scenario-2 column
 *  (A1-A3.1 / A4.1 / A5.1 / C1.1 for the fixed block, C2/1 … D/1 for the
 *  rest - see publish.py's SCENARIO2_COLUMN map, which authors them). */
function readCleanRoomConvention(row, position) {
  const scenario2Column = {
    "A1-A3": "A1-A3.1", "A4": "A4.1", "A5": "A5.1", "C1": "C1.1",
    "C2": "C2/1", "C3": "C3/1", "C4": "C4/1", "D": "D/1",
  };
  const out = {};
  EN15804_MODULES.forEach((key) => {
    out[key] = toNumber(field(row, position === 1 ? key : scenario2Column[key]));
  });
  out["A1-C4"] = sumModules(out);
  return out;
}

/** A1-C4 = A1-A3 + A4 + A5 + C1..C4 (module D is excluded by EN 15804). */
function sumModules(values) {
  const parts = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"]
    .map((key) => values[key])
    .filter((value) => value !== null && Number.isFinite(value));
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}

function withNetCarbon(values) {
  if (!values) return null;
  const total = values["A1-C4"];
  const benefit = values["D"];
  values.netCarbon = (total !== null && benefit !== null && Number.isFinite(total) && Number.isFinite(benefit))
    ? total + benefit
    : null;
  return values;
}

/* ────────────────────────────────────────────────────────────────────
   MODULE SPECS
   ──────────────────────────────────────────────────────────────────── */

/**
 * @typedef {Object} CompassProduct
 * @property {string} module
 * @property {string} family
 * @property {string} type
 * @property {string} variant
 * @property {string} label      human-readable identity
 * @property {Record<string,string>} specs
 * @property {{position:number,name:string}[]} scenarios
 */

const SPECS = {
  boden: {
    label: { en: "Floor Panels", de: "Doppelböden" },
    path: "/boden/",
    narrative: true,
    files: {
      products: { file: "product.csv" },
      impacts: { file: "impacts.csv" },
      epd: { file: "epd.csv" },
      lca: { file: "pdf_map.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "floortype"),
        type: field(row, "producttype"),
        variant: field(row, "productvariant"),
        specs: {
          "Layer thickness": present(field(row, "Layer thickness")),
          Density: present(field(row, "Density")),
          "Declared unit": present(field(row, "declared unit")),
        },
        scenarioNames: [1, 2, 3].map((position) => present(field(row, `Scenario ${position}`))),
        _row: row,
      }));
    },
    impactRow(data, product) {
      return data.impacts.find((row) =>
        cleanKeyText(field(row, "floortype")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "producttype")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "productvariant")) === cleanKeyText(product.variant));
    },
    readImpacts: readFloorConvention,
    documents(data, product) {
      // boden/epd.csv is published one row per product type AND variant - its
      // second column has no header name but carries the variant (publish.py
      // BODEN_EPD_HEADER). Match the variant first, fall back to the type's
      // first row only when no variant row exists. Mirrors boden/script.js's
      // findEpdRecord(), so UI and ARIA resolve the same EPD.
      const rowsForType = data.epd.filter((row) =>
        cleanKeyText(field(row, "producttype")) === cleanKeyText(product.type));
      const epdRow = rowsForType.find((row) =>
        cleanKeyText(row[""]) === cleanKeyText(product.variant)) || rowsForType[0];
      const lcaRow = data.lca.find((row) =>
        cleanKeyText(field(row, "floortype")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "producttype")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "productvariant")) === cleanKeyText(product.variant));
      return {
        epdFile: present(field(epdRow, "epd")),
        epdIssueDate: present(field(epdRow, "Issue date")),
        epdValidTo: present(field(epdRow, "Valid to")),
        image: present(field(epdRow, "image")),
        lcaReportFile: present(field(lcaRow, "pdf")),
      };
    },
  },

  wall: {
    label: { en: "Partition Wall Systems", de: "Trennwandsysteme" },
    path: "/wall/",
    narrative: true,
    files: {
      products: { file: "types.csv" },
      impacts: { file: "results.csv" },
      // pdf_map.csv maps a product to its EPD document; epd.csv adds that
      // document's issue/validity dates (published from admin.db since Phase
      // C - before that the wall page printed hardcoded dates).
      epd: { file: "pdf_map.csv" },
      epdMeta: { file: "epd.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "type"),
        type: field(row, "product"),
        variant: "",
        specs: {
          Grammage: present(field(row, "Grammage  (kg/m2)")),
          "Declared unit": present(field(row, "dU (m2)")),
          "Layer thickness": present(field(row, "Layer thickness (mm)")),
        },
        scenarioNames: [1, 2, 3].map((position) => present(field(row, `Scenario ${position}`))),
        _row: row,
      }));
    },
    impactRow(data, product) {
      return data.impacts.find((row) =>
        cleanKeyText(field(row, "product")) === cleanKeyText(product.type));
    },
    readImpacts: readFloorConvention,
    documents(data, product) {
      const epdRow = data.epd.find((row) =>
        cleanKeyText(field(row, "product")) === cleanKeyText(product.type));
      const metaRow = (data.epdMeta || []).find((row) =>
        cleanKeyText(field(row, "product")) === cleanKeyText(product.type));
      return {
        epdFile: present(field(epdRow, "epd")) || present(field(metaRow, "epd")),
        epdIssueDate: present(field(metaRow, "Issue date")),
        epdValidTo: present(field(metaRow, "Valid to")),
        image: present(field(product._row, "image")),
        lcaReportFile: present(field(product._row, "lca")),
      };
    },
  },

  ceiling: {
    label: { en: "Metal Ceilings", de: "Metalldecken" },
    path: "/ceiling/",
    narrative: true,
    parse: parseCsvUniqueHeaders,
    files: {
      products: { file: "products.csv" },
      lca: { file: "filename.csv" },
      // Published since Phase C: the EPD document reference plus its
      // issue/validity dates, from admin.db via publish.py.
      epd: { file: "epd.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "Produktfamilie"),
        type: field(row, "Produkttyp"),
        variant: present(field(row, "Gewicht")),
        specs: { Weight: present(field(row, "Gewicht")) },
        // Ceiling products.csv carries no scenario-name columns - the names
        // live in scenario_info_<lang>.csv (see publish.py's ceiling builder),
        // so they come from scenarioFallback below plus any narrative row.
        scenarioNames: null,
        _row: row,
      }));
    },
    // Every ceiling product has exactly these two scenarios - the same fixed
    // pair, with the same fallback names, that ceiling/script.js's
    // getAvailableScenarios() hardcodes. Structure must not depend on whether
    // the narrative file for the active language has been translated yet.
    scenarioFallback: [{ position: 1, name: "Recycling" }, { position: 2, name: "Reuse" }],
    impactRow(data, product) {
      return product._row;
    },
    readImpacts: readCeilingConvention,
    documents(data, product) {
      const lcaRow = data.lca.find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Gewicht")) === cleanKeyText(product.variant));
      const epdRow = (data.epd || []).find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Gewicht")) === cleanKeyText(product.variant));
      return {
        epdFile: present(field(epdRow, "epd")),
        epdIssueDate: present(field(epdRow, "Issue date")),
        epdValidTo: present(field(epdRow, "Valid to")),
        image: "",
        lcaReportFile: present(field(lcaRow, "lca-specific")),
      };
    },
  },

  "clean-room": {
    label: { en: "Clean Room", de: "Reinraum" },
    path: "/clean-room/",
    narrative: true,
    parse: parseCsvUniqueHeaders,
    files: {
      products: { file: "products.csv" },
      lca: { file: "filename.csv" },
      // Published since Phase C: the EPD document reference plus its
      // issue/validity dates, from admin.db via publish.py.
      epd: { file: "epd.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "Produktfamilie"),
        type: field(row, "Produkttyp"),
        variant: present(field(row, "Gewicht")),
        specs: { Weight: present(field(row, "Gewicht")) },
        scenarioNames: [1, 2].map((position) => present(field(row, `Scenario ${position}`))),
        _row: row,
      }));
    },
    impactRow(data, product) {
      return product._row;
    },
    readImpacts: readCleanRoomConvention,
    documents(data, product) {
      const lcaRow = data.lca.find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Gewicht")) === cleanKeyText(product.variant));
      const epdRow = (data.epd || []).find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Gewicht")) === cleanKeyText(product.variant));
      return {
        epdFile: present(field(epdRow, "epd")),
        epdIssueDate: present(field(epdRow, "Issue date")),
        epdValidTo: present(field(epdRow, "Valid to")),
        image: present(field(product._row, "image")),
        lcaReportFile: present(field(lcaRow, "lca-specific")),
      };
    },
  },

  stutzen: {
    label: { en: "Floor Pedestals", de: "Bodenstützen" },
    path: "/stutzen/",
    narrative: true,
    // Pedestal impacts are MODELLED, not declared per row - stutzen is the
    // one module whose modules.data_source_type is 'modeled'. The single
    // source of that model is stutzen/pedestal-engine.js.
    files: {
      products: { file: "typesTable.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "classification"),
        type: field(row, "Pedestal type"),
        variant: field(row, "Variant"),
        specs: {
          "Weight of installation kit": present(field(row, "Wt of installation kit (kg)")),
        },
        scenarioNames: null,
        _row: row,
      }));
    },
    impactRow(data, product) {
      return product._row;
    },
    async readImpacts(row) {
      const engine = await pedestalEngine();
      return engine.calculate(row);
    },
    // Pedestal narrative rows are authored once for the whole module under
    // the producttype key "ALL" (see stutzen/scenario_info_en.csv).
    narrativeKey: () => "ALL",
    // One scenario for every pedestal, same fallback name stutzen/script.js's
    // getScenario() uses.
    scenarioFallback: [{ position: 1, name: "95% Recycling · 5% landfilling" }],
    documents(data, product) {
      return {
        epdFile: "", epdIssueDate: "", epdValidTo: "",
        image: "",
        lcaReportFile: present(field(product._row, "pdf")),
      };
    },
  },

  other: {
    label: { en: "Other Products", de: "Weitere Produkte" },
    path: "/other/",
    narrative: true,
    // impacts.csv repeats the headers "D" and "D/1" (indices 10/15 hold the
    // published values, 17-23 are an unfinished trailing block that is mostly
    // "TODO" and, where numeric, holds another row's value). The plain parser
    // keeps the LAST occurrence, which wiped Module D for every product - the
    // deduplicating parser keeps the first, which is the published one.
    parse: parseCsvUniqueHeaders,
    files: {
      products: { file: "products.csv" },
      impacts: { file: "impacts.csv" },
      epd: { file: "epd.csv" },
      lca: { file: "filename.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: field(row, "Produktfamilie"),
        type: field(row, "Produkttyp"),
        variant: field(row, "Produktvariante"),
        specs: {
          "Layer thickness": present(field(row, "Layer thickness")),
          Density: present(field(row, "Density")),
          Dimensions: present(field(row, "Dimensions")),
          "Declared unit": present(field(row, "declared unit")),
        },
        scenarioNames: [1, 2, 3].map((position) => present(field(row, `Scenario ${position}`))),
        _row: row,
      }));
    },
    impactRow(data, product) {
      return data.impacts.find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Produktvariante")) === cleanKeyText(product.variant));
    },
    readImpacts: readFloorConvention,
    documents(data, product) {
      const epdRow = data.epd.find((row) =>
        cleanKeyText(field(row, "producttype")) === cleanKeyText(product.type));
      const lcaRow = data.lca.find((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(product.family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "Produktvariante")) === cleanKeyText(product.variant));
      return {
        epdFile: present(field(epdRow, "epd")),
        epdIssueDate: present(field(epdRow, "Issue date")),
        epdValidTo: present(field(epdRow, "Valid to")),
        image: present(field(epdRow, "image")),
        lcaReportFile: present(field(lcaRow, "lca-specific")),
        declarationNumber: present(field(epdRow, "declaration_number")),
        declaredUnitBasis: present(field(epdRow, "declared_unit_basis")),
      };
    },
  },

  competitor: {
    label: { en: "Competitor Comparison", de: "Wettbewerbsvergleich" },
    path: "/competitor/",
    // Competitor rows carry no per-scenario narrative content at all - see
    // platform/localization/csv-language.js, which excludes this module.
    narrative: false,
    files: {
      products: { file: "competitor_product.csv" },
      impacts: { file: "floor_comparison_impacts.csv" },
      epd: { file: "competitor_epd.csv" },
      lca: { file: "competitor_pdf_map.csv" },
    },
    products(data) {
      return data.products.map((row) => ({
        family: `${field(row, "division")} / ${field(row, "product_family")}`,
        type: field(row, "competitor"),
        variant: field(row, "productvariant_comparable"),
        specs: {
          "Layer thickness": present(field(row, "Layer thickness")),
          Density: present(field(row, "Density")),
          "Declared unit": present(field(row, "declared unit")),
        },
        scenarioNames: [1, 2, 3].map((position) => present(field(row, `Scenario ${position}`))),
        _row: row,
      }));
    },
    impactRow(data, product) {
      const row0 = product._row;
      return data.impacts.find((row) =>
        cleanKeyText(field(row, "division")) === cleanKeyText(field(row0, "division")) &&
        cleanKeyText(field(row, "product_family")) === cleanKeyText(field(row0, "product_family")) &&
        cleanKeyText(field(row, "producttype_comparable")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "productvariant_comparable")) === cleanKeyText(product.variant));
    },
    readImpacts: readFloorConvention,
    documents(data, product) {
      const row0 = product._row;
      const epdRow = data.epd.find((row) =>
        cleanKeyText(field(row, "division")) === cleanKeyText(field(row0, "division")) &&
        cleanKeyText(field(row, "product_family")) === cleanKeyText(field(row0, "product_family")) &&
        cleanKeyText(field(row, "competitor")) === cleanKeyText(product.type));
      const lcaRow = data.lca.find((row) =>
        cleanKeyText(field(row, "division")) === cleanKeyText(field(row0, "division")) &&
        cleanKeyText(field(row, "product_family")) === cleanKeyText(field(row0, "product_family")) &&
        cleanKeyText(field(row, "competitor")) === cleanKeyText(product.type) &&
        cleanKeyText(field(row, "productvariant_comparable")) === cleanKeyText(product.variant));
      return {
        epdFile: present(field(epdRow, "epd")),
        epdIssueDate: present(field(epdRow, "Issue date")),
        epdValidTo: present(field(epdRow, "Valid to")),
        image: present(field(epdRow, "image")),
        lcaReportFile: present(field(lcaRow, "pdf")),
      };
    },
  },
};

/** raised-floor-system is a COMPOSITE view, not a database module: a Boden
 *  floor product optionally combined with a Stutzen pedestal. It is handled
 *  separately (see systemDetail) rather than given a SPECS entry, so that
 *  "which products exist" never invents a third product catalogue. */
export const MODULE_IDS = Object.keys(SPECS);
export const COMPOSITE_MODULE_ID = "raised-floor-system";

/* ────────────────────────────────────────────────────────────────────
   LOADING + CACHING
   ──────────────────────────────────────────────────────────────────── */

const cache = new Map(); // `${moduleId}:${lang}` -> loaded module data

function activeLang() {
  if (window.CO2Lang && typeof window.CO2Lang.activeLang === "function") {
    return window.CO2Lang.activeLang();
  }
  return window.L10n && window.L10n.lang === "en" ? "en" : "de";
}

async function loadModule(moduleId, lang) {
  const spec = SPECS[moduleId];
  if (!spec) throw new Error(`Unknown CO2 Compass module: ${moduleId}`);
  const key = `${moduleId}:${lang}`;
  if (cache.has(key)) return cache.get(key);

  const promise = (async () => {
    const parse = spec.parse || parseCsv;
    const data = {};
    const jobs = Object.entries(spec.files).map(async ([name, entry]) => {
      data[name] = await fetchCsv(spec.path + entry.file, parse);
    });
    if (spec.narrative) {
      jobs.push(
        fetchCsv(`${spec.path}scenario_info_${lang}.csv`, parse)
          .then((rows) => { data.scenarioInfo = rows; })
          .catch(() => { data.scenarioInfo = []; }),
        fetchCsv(`${spec.path}module_info_${lang}.csv`, parse)
          .then((rows) => { data.moduleInfo = rows; })
          .catch(() => { data.moduleInfo = []; })
      );
    } else {
      data.scenarioInfo = [];
      data.moduleInfo = [];
    }
    await Promise.all(jobs);

    const products = spec.products(data).map((product) => ({
      ...product,
      module: moduleId,
      label: [product.family, product.type, product.variant].filter(Boolean).join(" / "),
    }));
    return { spec, data, products };
  })();

  cache.set(key, promise);
  return promise;
}

/* ────────────────────────────────────────────────────────────────────
   FACT BUILDERS
   ──────────────────────────────────────────────────────────────────── */

function narrativeKeyFor(spec, product) {
  return spec.narrativeKey ? spec.narrativeKey(product) : product.type;
}

function scenarioInfoRow(data, spec, product, position) {
  const key = narrativeKeyFor(spec, product);
  return data.scenarioInfo.find((row) =>
    cleanKeyText(field(row, "producttype")) === cleanKeyText(key) &&
    String(field(row, "position")) === String(position));
}

/**
 * Scenario list for a product, resolved exactly the way the UI resolves it:
 * the published name from the product row when the module has one, with the
 * localized name from scenario_info_<lang>.csv taking precedence, and the
 * description from the same narrative row.
 */
function scenariosFor(data, spec, product) {
  // Which scenarios exist is structural and must never depend on how far the
  // active language's narrative file has been translated - hence the product
  // row first, then the module's fixed set, and only then the narrative file.
  const positions = product.scenarioNames
    ? product.scenarioNames.map((name, index) => (name ? index + 1 : null)).filter(Boolean)
    : spec.scenarioFallback
      ? spec.scenarioFallback.map((entry) => entry.position)
      : data.scenarioInfo
          .filter((row) => cleanKeyText(field(row, "producttype")) === cleanKeyText(narrativeKeyFor(spec, product)))
          .map((row) => Number(field(row, "position")))
          .filter((position) => Number.isFinite(position) && position > 0)
          .sort((a, b) => a - b);

  return [...new Set(positions)].map((position) => {
    const row = scenarioInfoRow(data, spec, product, position);
    const published = product.scenarioNames
      ? product.scenarioNames[position - 1]
      : (spec.scenarioFallback || []).find((entry) => entry.position === position)?.name || "";
    return {
      position,
      name: present(field(row, "scenario_name")) || published || "",
      description: present(field(row, "description")),
    };
  });
}

function moduleDescriptionsFor(data, spec, product) {
  const key = narrativeKeyFor(spec, product);
  const rows = data.moduleInfo.filter((row) =>
    cleanKeyText(field(row, "producttype")) === cleanKeyText(key));
  const out = {};
  rows.forEach((row) => {
    const code = present(field(row, "module"));
    if (!code) return;
    out[code] = {
      general: present(field(row, "description_general")),
      a1: present(field(row, "description_a1")),
      a2: present(field(row, "description_a2")),
      a3: present(field(row, "description_a3")),
      s1: present(field(row, "description_s1")),
      s2: present(field(row, "description_s2")),
      s3: present(field(row, "description_s3")),
    };
  });
  return out;
}

/**
 * Full grounded fact sheet for one product.
 * @param {{module:string,family?:string,type:string,variant?:string}} ref
 * @param {{lang?:string}} [options]
 */
export async function productDetail(ref, options = {}) {
  const lang = options.lang || activeLang();
  const { spec, data, products } = await loadModule(ref.module, lang);
  const product = matchProduct(products, ref);
  if (!product) return null;

  const scenarios = scenariosFor(data, spec, product);
  const impactRow = spec.impactRow(data, product);
  const impacts = {};
  for (const scenario of scenarios.length ? scenarios : [{ position: 1 }]) {
    const values = impactRow ? await spec.readImpacts(impactRow, scenario.position) : null;
    impacts[scenario.position] = withNetCarbon(values ? { ...values } : null);
  }

  return {
    source: `${spec.path}${spec.files.products.file}`,
    module: ref.module,
    moduleLabel: spec.label[lang] || spec.label.en,
    lang,
    family: product.family,
    type: product.type,
    variant: product.variant,
    label: product.label,
    specs: product.specs,
    scenarios,
    impacts,
    moduleDescriptions: moduleDescriptionsFor(data, spec, product),
    documents: spec.documents(data, product),
    unit: "kg CO2eq per declared unit",
  };
}

function matchProduct(products, ref) {
  const wanted = {
    family: ref.family ? cleanKeyText(ref.family) : null,
    type: cleanKeyText(ref.type || ""),
    variant: ref.variant !== undefined && ref.variant !== null ? cleanKeyText(ref.variant) : null,
  };
  return products.find((product) =>
    (wanted.family === null || cleanKeyText(product.family) === wanted.family) &&
    cleanKeyText(product.type) === wanted.type &&
    (wanted.variant === null || cleanKeyText(product.variant) === wanted.variant));
}

/**
 * Catalogue for one module: families, types and variants actually published.
 * @param {string} moduleId
 * @param {{lang?:string}} [options]
 */
export async function moduleCatalog(moduleId, options = {}) {
  const lang = options.lang || activeLang();
  const { spec, products } = await loadModule(moduleId, lang);
  const families = new Map();
  products.forEach((product) => {
    if (!families.has(product.family)) families.set(product.family, new Map());
    const types = families.get(product.family);
    if (!types.has(product.type)) types.set(product.type, []);
    if (product.variant) types.get(product.type).push(product.variant);
  });
  return {
    module: moduleId,
    moduleLabel: spec.label[lang] || spec.label.en,
    source: spec.path + spec.files.products.file,
    productCount: products.length,
    families: [...families.entries()].map(([name, types]) => ({
      family: name,
      types: [...types.entries()].map(([type, variants]) => ({ type, variants })),
    })),
  };
}

/** All modules with their product counts. Cheap enough to always inject. */
export async function overview(options = {}) {
  const lang = options.lang || activeLang();
  const entries = await Promise.all(MODULE_IDS.map(async (moduleId) => {
    try {
      const { spec, products } = await loadModule(moduleId, lang);
      return {
        module: moduleId,
        label: spec.label[lang] || spec.label.en,
        productCount: products.length,
        families: [...new Set(products.map((p) => p.family))],
      };
    } catch (error) {
      return { module: moduleId, label: moduleId, productCount: null, families: [], error: String(error.message || error) };
    }
  }));
  entries.push({
    module: COMPOSITE_MODULE_ID,
    label: lang === "de" ? "Doppelbodensystem" : "Raised Floor System",
    productCount: null,
    families: [],
    note: "Composite view: a Boden floor product optionally combined with a Stutzen pedestal. It has no catalogue of its own.",
  });
  return entries;
}

/** Minimum share of a product's own label tokens that must appear in the
 *  query before it counts as a match. Scoring deliberately runs product ->
 *  query, not query -> product: a question is full of words that belong to
 *  no product ("what are the C modules for ..."), so scoring the query's
 *  words would let one incidental word ("panel") match everything. */
const MATCH_THRESHOLD = 0.6;

function labelTokens(label) {
  return cleanKeyText(label)
    .split(/[^a-z0-9äöüß.-]+/)
    .filter((token) => token.length >= 2);
}

/**
 * Free-text product search across modules. Deterministic token scoring - no
 * fuzzy guessing, so an unknown product yields no hit at all and the caller
 * reports a miss rather than answering about the nearest-looking product.
 */
export async function search(text, options = {}) {
  const lang = options.lang || activeLang();
  const needle = cleanKeyText(text);
  if (!needle) return [];
  const queryTokens = new Set(labelTokens(needle));
  const modules = options.modules && options.modules.length ? options.modules : MODULE_IDS;

  const results = [];
  await Promise.all(modules.map(async (moduleId) => {
    let loaded;
    try {
      loaded = await loadModule(moduleId, lang);
    } catch {
      return;
    }
    loaded.products.forEach((product) => {
      const identity = [product.type, product.variant].filter(Boolean).join(" ");
      const tokens = labelTokens(identity);
      if (!tokens.length) return;
      const matched = tokens.filter((token) => queryTokens.has(token)).length;
      const coverage = matched / tokens.length;
      const exact = needle.includes(cleanKeyText(identity));
      if (!exact && (coverage < MATCH_THRESHOLD || matched < 2)) return;
      results.push({
        score: (exact ? 10 : 0) + coverage * 5 + matched,
        module: moduleId,
        family: product.family,
        type: product.type,
        variant: product.variant,
        label: product.label,
      });
    });
  }));

  return results.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, options.limit || 12);
}

/* ────────────────────────────────────────────────────────────────────
   RAISED FLOOR SYSTEM — composite
   ──────────────────────────────────────────────────────────────────── */

/**
 * Combined floor + pedestal facts. The combination rule is the one the RFS
 * page itself uses (raised-floor-system/script.js combineImpacts): per-module
 * sums, but A1-C4 taken as the sum of each component's OWN authoritative
 * total so a floor-only system stays byte-identical to Boden's own figure.
 */
export async function systemDetail(ref, options = {}) {
  const lang = options.lang || activeLang();
  const floor = await productDetail({ ...ref.floor, module: "boden" }, { lang });
  if (!floor) return null;

  let pedestal = null;
  if (ref.pedestal) {
    pedestal = await productDetail({ ...ref.pedestal, module: "stutzen" }, { lang });
  }

  const combined = {};
  Object.keys(floor.impacts).forEach((position) => {
    const floorValues = floor.impacts[position];
    const pedestalValues = pedestal ? pedestal.impacts[1] : null;
    if (!floorValues) { combined[position] = null; return; }
    const merged = {};
    EN15804_MODULES.forEach((key) => {
      const parts = [floorValues[key], pedestalValues ? pedestalValues[key] : null]
        .filter((value) => value !== null && Number.isFinite(value));
      merged[key] = parts.length ? parts.reduce((a, b) => a + b, 0) : null;
    });
    const totals = [floorValues["A1-C4"], pedestalValues ? pedestalValues["A1-C4"] : null]
      .filter((value) => value !== null && Number.isFinite(value));
    merged["A1-C4"] = totals.length ? totals.reduce((a, b) => a + b, 0) : null;
    combined[position] = withNetCarbon(merged);
  });

  return {
    module: COMPOSITE_MODULE_ID,
    moduleLabel: lang === "de" ? "Doppelbodensystem" : "Raised Floor System",
    lang,
    includePedestal: Boolean(pedestal),
    floor,
    pedestal,
    combined,
    note: pedestal
      ? "Combined values = floor + pedestal. Floor-only and pedestal-only figures are listed separately above."
      : "Pedestal not included: combined values equal the floor product's own values.",
  };
}

/* ────────────────────────────────────────────────────────────────────
   RETRIEVAL — question in, grounded facts out
   ──────────────────────────────────────────────────────────────────── */

const MODULE_ALIASES = [
  { module: "boden", words: ["boden", "floor panel", "floor panels", "raised floor", "hollow floor", "doppelboden", "hohlboden", "bodenplatte"] },
  { module: "wall", words: ["wall", "partition", "trennwand", "wand"] },
  { module: "ceiling", words: ["ceiling", "decke", "metalldecke", "deckensegel", "lamellendecke"] },
  { module: "clean-room", words: ["clean room", "cleanroom", "clean-room", "reinraum"] },
  { module: "stutzen", words: ["stutzen", "stütze", "pedestal", "pedestals", "bodenstütze"] },
  { module: "other", words: ["other", "ribline", "weitere"] },
  { module: "competitor", words: ["competitor", "competitors", "wettbewerb", "knauf"] },
  { module: COMPOSITE_MODULE_ID, words: ["raised floor system", "floor system", "doppelbodensystem", "system"] },
];

function detectModules(question) {
  const text = cleanKeyText(question);
  const hits = MODULE_ALIASES.filter((entry) => entry.words.some((word) => text.includes(word)))
    .map((entry) => entry.module);
  return [...new Set(hits)];
}

const CATALOG_INTENT = /(which|what|list|show|welche|was für|alle)\s+.*(product|products|produkt|produkte|famil|variant|type|typen|available|verfügbar)/i;

/**
 * @param {string} question
 * @param {{module?:string, lang?:string, selection?:object}} [options]
 * @returns {Promise<{lang:string, facts:object[], misses:string[], overview:object[]}>}
 */
export async function retrieve(question, options = {}) {
  const lang = options.lang || activeLang();
  const facts = [];
  const misses = [];

  const modulesInQuestion = detectModules(question);
  const pageModule = options.module && (SPECS[options.module] || options.module === COMPOSITE_MODULE_ID)
    ? options.module
    : null;

  // 1. Always give the model the platform shape, so "what modules exist" and
  //    "is X covered" never need a guess.
  const modulesOverview = await overview({ lang });

  // 2. Catalogue requests -> the real published catalogue of the module(s).
  const catalogTargets = modulesInQuestion.filter((id) => id !== COMPOSITE_MODULE_ID);
  if (CATALOG_INTENT.test(question) || catalogTargets.length) {
    const targets = catalogTargets.length ? catalogTargets : (pageModule && pageModule !== COMPOSITE_MODULE_ID ? [pageModule] : []);
    for (const moduleId of targets) {
      try {
        const catalog = await moduleCatalog(moduleId, { lang });
        facts.push({ kind: "catalog", source: catalog.source, data: catalog });
      } catch (error) {
        misses.push(`catalog:${moduleId}`);
      }
    }
  }

  // 3. Named products mentioned in the question.
  const hits = await search(question, { lang, modules: modulesInQuestion.filter((id) => SPECS[id]), limit: 4 });
  for (const hit of hits.slice(0, 3)) {
    const detail = await productDetail(hit, { lang });
    if (detail) facts.push({ kind: "product", source: detail.source, data: detail });
    else misses.push(`product:${hit.label}`);
  }

  // 4. The product currently selected in the UI always counts as context.
  //    Two accepted shapes: a product ref {module?,family?,type,variant?} or a
  //    Raised Floor System ref {module:'raised-floor-system', floor, pedestal?}.
  const selection = options.selection;
  if (selection) {
    const selectionModule = selection.module || pageModule;
    if (selectionModule === COMPOSITE_MODULE_ID && selection.floor) {
      const system = await systemDetail({
        floor: { ...selection.floor, module: "boden" },
        pedestal: selection.pedestal ? { ...selection.pedestal, module: "stutzen" } : null,
      }, { lang });
      if (system) facts.push({ kind: "system", source: "/boden/ + /stutzen/", data: system });
      else misses.push("system:selected");
    } else if (selection.type && selectionModule && SPECS[selectionModule]) {
      const detail = await productDetail({ ...selection, module: selectionModule }, { lang });
      if (detail) {
        const already = facts.some((f) => f.kind === "product" && f.data.label === detail.label);
        if (!already) facts.push({ kind: "selection", source: detail.source, data: detail });
      } else {
        misses.push(`selection:${[selection.type, selection.variant].filter(Boolean).join(" / ")}`);
      }
    }
  }

  return { lang, facts, misses, overview: modulesOverview };
}

/* ────────────────────────────────────────────────────────────────────
   SERIALISATION — the block injected into the prompt
   ──────────────────────────────────────────────────────────────────── */

/** Values are emitted at full precision on purpose: rounding here would put a
 *  number in front of the user that neither the UI nor the PDF shows. */
function formatNumber(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "not available";
  return String(value);
}

function formatProduct(detail, lines, heading) {
  lines.push(`${heading}: ${detail.label}`);
  lines.push(`  module: ${detail.module} (${detail.moduleLabel})`);
  lines.push(`  family: ${detail.family || "not available"}`);
  lines.push(`  product type: ${detail.type || "not available"}`);
  lines.push(`  variant: ${detail.variant || "not available"}`);
  Object.entries(detail.specs).forEach(([key, value]) => {
    lines.push(`  ${key}: ${value || "not available"}`);
  });
  const documents = detail.documents || {};
  lines.push(`  EPD document: ${documents.epdFile || "not available in CO2 Compass"}`);
  lines.push(`  EPD issue date: ${documents.epdIssueDate || "not available in CO2 Compass"}`);
  lines.push(`  EPD valid to: ${documents.epdValidTo || "not available in CO2 Compass"}`);
  lines.push(`  LCA report: ${documents.lcaReportFile || "not available in CO2 Compass"}`);
  if (documents.declarationNumber) lines.push(`  EPD declaration number: ${documents.declarationNumber}`);
  lines.push(`  values below are GWP in ${detail.unit}`);

  if (!detail.scenarios.length) {
    lines.push("  scenarios: none published for this product");
  }
  detail.scenarios.forEach((scenario) => {
    lines.push(`  scenario ${scenario.position}: ${scenario.name || "unnamed"}`);
    lines.push(`    description: ${scenario.description || "not available in CO2 Compass"}`);
    const values = detail.impacts[scenario.position];
    if (!values) {
      lines.push("    impacts: not available in CO2 Compass");
      return;
    }
    EN15804_MODULES.forEach((key) => {
      lines.push(`    ${key}: ${formatNumber(values[key])}`);
    });
    lines.push(`    A1-C4 total: ${formatNumber(values["A1-C4"])}`);
    lines.push(`    net carbon (A1-C4 + D): ${formatNumber(values.netCarbon)}`);
  });

  const descriptions = detail.moduleDescriptions || {};
  const codes = Object.keys(descriptions);
  if (codes.length) {
    lines.push("  module descriptions:");
    codes.forEach((code) => {
      const entry = descriptions[code];
      const parts = [entry.general, entry.a1, entry.a2, entry.a3, entry.s1, entry.s2, entry.s3].filter(Boolean);
      if (parts.length) lines.push(`    ${code}: ${parts.join(" | ")}`);
    });
  } else {
    lines.push("  module descriptions: not available in CO2 Compass");
  }
  lines.push(`  source: ${detail.source}`);
}

/**
 * @param {{lang:string, facts:object[], misses:string[], overview:object[]}} result
 * @returns {string}
 */
export function format(result) {
  const lines = [];
  lines.push("=== CO2 COMPASS GROUNDED FACTS ===");
  lines.push(`content language: ${result.lang}`);
  lines.push("");
  lines.push("MODULES PUBLISHED IN CO2 COMPASS:");
  result.overview.forEach((entry) => {
    const count = entry.productCount === null ? "composite view" : `${entry.productCount} products`;
    lines.push(`- ${entry.module} (${entry.label}) - ${count}${entry.families.length ? `; families: ${entry.families.join(", ")}` : ""}`);
    if (entry.note) lines.push(`  note: ${entry.note}`);
  });

  result.facts.forEach((fact) => {
    lines.push("");
    if (fact.kind === "catalog") {
      const catalog = fact.data;
      lines.push(`CATALOG - ${catalog.module} (${catalog.moduleLabel}), ${catalog.productCount} published products`);
      catalog.families.forEach((family) => {
        lines.push(`  family: ${family.family}`);
        family.types.forEach((type) => {
          lines.push(`    type: ${type.type}${type.variants.length ? ` -> variants: ${type.variants.join("; ")}` : ""}`);
        });
      });
      lines.push(`  source: ${catalog.source}`);
    } else if (fact.kind === "system") {
      const system = fact.data;
      lines.push(`RAISED FLOOR SYSTEM (pedestal included: ${system.includePedestal ? "yes" : "no"})`);
      formatProduct(system.floor, lines, "  FLOOR COMPONENT");
      if (system.pedestal) formatProduct(system.pedestal, lines, "  PEDESTAL COMPONENT");
      lines.push("  COMBINED SYSTEM VALUES:");
      Object.entries(system.combined).forEach(([position, values]) => {
        const scenario = system.floor.scenarios.find((s) => String(s.position) === String(position));
        lines.push(`    scenario ${position} (${scenario ? scenario.name : "unnamed"}):`);
        if (!values) { lines.push("      not available in CO2 Compass"); return; }
        EN15804_MODULES.forEach((key) => lines.push(`      ${key}: ${formatNumber(values[key])}`));
        lines.push(`      A1-C4 total: ${formatNumber(values["A1-C4"])}`);
        lines.push(`      net carbon (A1-C4 + D): ${formatNumber(values.netCarbon)}`);
      });
      lines.push(`  note: ${system.note}`);
    } else {
      formatProduct(fact.data, lines, fact.kind === "selection" ? "CURRENTLY SELECTED PRODUCT" : "PRODUCT");
    }
  });

  if (result.misses.length) {
    lines.push("");
    lines.push("NOT FOUND IN CO2 COMPASS (say so explicitly if asked about these):");
    result.misses.forEach((miss) => lines.push(`- ${miss}`));
  }

  lines.push("");
  lines.push("=== END CO2 COMPASS GROUNDED FACTS ===");
  return lines.join("\n");
}

export const CompassKnowledge = {
  EN15804_MODULES,
  MODULE_IDS,
  COMPOSITE_MODULE_ID,
  activeLang,
  overview,
  moduleCatalog,
  productDetail,
  systemDetail,
  search,
  retrieve,
  format,
};

export default CompassKnowledge;
