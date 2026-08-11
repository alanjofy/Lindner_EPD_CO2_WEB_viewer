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

/* ────────────────────────────────────────────────────────────────────
   MODULE REGISTRATION — from the published manifest, not from a literal

   Every module used to be described by a hand-written entry here: its
   directory, file names, identity columns and impact convention. Adding a
   module therefore meant editing ARIA, even though all the facts it serves
   already come from the published CSVs.

   platform/data/compass-manifest.json now carries that structure. It is
   generated by co2-admin/backend/publish.py (build_manifest()) from admin.db's
   modules table plus the same builder configuration that writes the CSVs, so
   it cannot drift from a hand-maintained copy - there isn't one. The manifest
   holds STRUCTURE ONLY: no product, family, scenario or impact data, so it is
   not a second catalogue.

   The four impact conventions stay in code below, because the EN 15804 column
   layouts are genuinely different datasets (see the warnings in
   boden/floor-engine.js and ceiling/script.js against unifying them). The
   manifest picks one by name; it never merges them.
   ──────────────────────────────────────────────────────────────────── */

const MANIFEST_URL = "/platform/data/compass-manifest.json";

const IMPACT_READERS = {
  floor: readFloorConvention,
  ceiling: readCeilingConvention,
  "clean-room": readCleanRoomConvention,
  modeled: async (row) => {
    const engine = await pedestalEngine();
    return engine.calculate(row);
  },
};

/** raised-floor-system is a COMPOSITE view, not a database module: a Boden
 *  floor product optionally combined with a Stutzen pedestal. It is handled
 *  separately (see systemDetail) rather than given a manifest entry, so that
 *  "which products exist" never invents a third product catalogue. */
export const COMPOSITE_MODULE_ID = "raised-floor-system";

let manifestPromise = null;
/** "manifest" once the published file has been read, "missing" when it could
 *  not be fetched. Production validation asserts this is "manifest". */
let manifestState = "unloaded";

export function manifestStatus() {
  return manifestState;
}

async function loadManifest() {
  if (manifestPromise) return manifestPromise;
  manifestPromise = (async () => {
    try {
      const response = await fetch(MANIFEST_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const manifest = JSON.parse(await response.text());
      manifestState = "manifest";
      return manifest;
    } catch (error) {
      // Development fallback only: without the manifest ARIA serves nothing,
      // which is louder and safer than silently reverting to a stale literal.
      console.error("[CompassKnowledge] manifest unavailable:", error.message || error);
      manifestState = "missing";
      return { modules: [] };
    }
  })();
  return manifestPromise;
}

let specsPromise = null;

/** moduleId -> runtime spec, built from the manifest entry. */
async function specs() {
  if (specsPromise) return specsPromise;
  specsPromise = loadManifest().then((manifest) => {
    const out = {};
    (manifest.modules || []).forEach((entry) => {
      if (entry.unsupported || !entry.files || !entry.identity) return;
      out[entry.id] = buildSpec(entry);
    });
    return out;
  });
  return specsPromise;
}

/** Module ids ARIA can serve, discovered from the manifest. */
export async function moduleIds() {
  return Object.keys(await specs());
}

function firstOf(row, columns) {
  for (const column of columns) {
    const value = field(row, column);
    if (value) return value;
  }
  return "";
}

/** Rows of `rows` whose columns match `product`'s row on every [source,target]
 *  pair. Matching is by cleanKeyText, the same comparison the modules use. */
function matchRows(rows, productRow, pairs) {
  return (rows || []).filter((row) =>
    (pairs || []).every(([source, target]) =>
      cleanKeyText(field(row, target)) === cleanKeyText(field(productRow, source))));
}

/**
 * Turns one manifest entry into the spec the rest of this file consumes.
 * Everything here is generic: no module id is named, so a newly published
 * module is served by exactly this code.
 * @param {object} entry manifest module entry
 */
function buildSpec(entry) {
  const identity = entry.identity;
  const familyColumns = identity.family || [];
  const separator = identity.familySeparator || " ";

  return {
    id: entry.id,
    label: entry.label || { en: entry.id, de: entry.id },
    path: entry.path.endsWith("/") ? entry.path : `${entry.path}/`,
    narrative: entry.narrative !== false,
    parse: entry.parser === "unique-headers" ? parseCsvUniqueHeaders : parseCsv,
    files: entry.files,
    scenarioFallback: entry.scenarioFallback || null,
    narrativeKeyValue: entry.narrativeKey || null,
    readImpacts: IMPACT_READERS[entry.impactConvention] || readFloorConvention,

    products(data) {
      return (data.products || []).map((row) => ({
        family: familyColumns.map((column) => field(row, column)).filter(Boolean).join(separator),
        type: field(row, identity.type),
        variant: identity.variant ? present(field(row, identity.variant)) : "",
        specs: Object.fromEntries(
          Object.entries(entry.specs || {}).map(([label, column]) => [label, present(field(row, column))])
        ),
        // A module either names its scenarios in the product row or has a
        // fixed set (declared in the manifest); narrative files only ever
        // translate them, never decide whether they exist.
        scenarioNames: entry.scenarioNameColumns
          ? entry.scenarioNameColumns.map((column) => present(field(row, column)))
          : null,
        _row: row,
      }));
    },

    impactRow(data, product) {
      const spec = entry.impacts || { join: "same-row" };
      if (spec.join === "same-row") return product._row;
      return matchRows(data.impacts, product._row, spec.match)[0];
    },

    documents(data, product) {
      const out = { epdFile: "", epdIssueDate: "", epdValidTo: "", image: "", lcaReportFile: "" };
      const epd = entry.epd;

      if (epd && epd.source === "file") {
        let row = matchRows(data.epd, product._row, epd.match)[0];
        if (!row && epd.fallbackToFirstTypeRow && epd.match.length) {
          // Only the first pair is the coarse key (product type); fall back to
          // its first row when no exact variant row exists.
          row = matchRows(data.epd, product._row, [epd.match[0]])[0];
        }
        const columns = epd.columns || {};
        out.epdFile = present(field(row, columns.file));
        out.epdIssueDate = present(field(row, columns.issue));
        out.epdValidTo = present(field(row, columns.validTo));
        if (columns.image) out.image = present(field(row, columns.image));
        Object.entries(columns).forEach(([key, column]) => {
          if (["file", "issue", "validTo", "image"].includes(key)) return;
          out[key] = present(field(row, column));
        });

        // A module may keep the document reference and its dates in two files
        // (wall: pdf_map.csv + epd.csv).
        if (epd.metaMatch && data.epdMeta) {
          const metaRow = matchRows(data.epdMeta, product._row, epd.metaMatch)[0];
          out.epdFile = out.epdFile || present(field(metaRow, columns.file));
          out.epdIssueDate = out.epdIssueDate || present(field(metaRow, columns.issue));
          out.epdValidTo = out.epdValidTo || present(field(metaRow, columns.validTo));
        }
      }

      const lca = entry.lca;
      if (lca) {
        out.lcaReportFile = lca.source === "product-row"
          ? present(field(product._row, lca.column))
          : present(field(matchRows(data.lca, product._row, lca.match)[0], lca.column));
      }

      const image = entry.image;
      if (image && image.source === "product-row") {
        out.image = present(field(product._row, image.column));
      }
      return out;
    },
  };
}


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
  const spec = (await specs())[moduleId];
  if (!spec) throw new Error(`Unknown CO2 Compass module: ${moduleId}`);
  const key = `${moduleId}:${lang}`;
  if (cache.has(key)) return cache.get(key);

  const promise = (async () => {
    const parse = spec.parse || parseCsv;
    const data = {};
    // The manifest maps a role (products/impacts/epd/lca/...) to a filename.
    // A file listed but not yet present resolves to an empty table rather than
    // failing the whole module.
    const jobs = Object.entries(spec.files).map(async ([name, filename]) => {
      data[name] = await fetchCsv(spec.path + filename, parse).catch(() => []);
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

/** Which key a module's narrative CSVs are written against: the product type,
 *  or a single module-wide key (stutzen authors one set under "ALL"). */
function narrativeKeyFor(spec, product) {
  return spec.narrativeKeyValue || product.type;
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
    source: `${spec.path}${spec.files.products}`,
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
    source: spec.path + spec.files.products,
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
  const entries = await Promise.all((await moduleIds()).map(async (moduleId) => {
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
  const modules = options.modules && options.modules.length ? options.modules : await moduleIds();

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

/**
 * Human words for a module that appear in NO data field - the everyday and
 * German terms a user types instead of the module's own name. Product families
 * and product types are deliberately absent: those are discovered from the
 * published catalogue below, so a newly published family routes without anyone
 * editing this list.
 *
 * This list used to also carry family names, which made routing look
 * data-driven while actually depending on someone remembering to extend it for
 * every new family. Three published families that nobody had added were
 * unroutable as a result; see the "routing" group in
 * tools/validation/aria-knowledge-matrix.mjs, which now names them and proves
 * they route. No family name belongs in this file.
 */
const MODULE_SYNONYMS = {
  boden: ["boden", "floor panel", "floor panels", "doppelboden", "bodenplatte"],
  wall: ["wall", "partition", "trennwand", "wand"],
  ceiling: ["ceiling", "decke"],
  "clean-room": ["clean room", "cleanroom", "reinraum"],
  stutzen: ["stutzen", "stütze", "pedestal", "pedestals", "bodenstütze"],
  other: ["other", "weitere"],
  competitor: ["competitor", "competitors", "wettbewerb"],
  [COMPOSITE_MODULE_ID]: ["raised floor system", "floor system", "doppelbodensystem"],
};

/** Phrases shorter than this are too ambiguous to route on - product types
 *  like "S1", "M1" or "D" would otherwise match half the questions asked. */
const MIN_ROUTING_PHRASE = 3;

const routingIndexes = new Map(); // lang -> [{ module, phrase }]

/**
 * Builds the question -> module index from the published data itself: module
 * ids, module labels in both languages, every product family and every product
 * type, plus the human synonyms above. Rebuilt per language, cached per
 * language, and derived entirely from what has been published - so a new
 * family or module is routable as soon as it appears in the data.
 */
async function routingIndex(lang) {
  if (routingIndexes.has(lang)) return routingIndexes.get(lang);
  const entries = [];
  const add = (module, phrase) => {
    const cleaned = cleanKeyText(phrase);
    if (cleaned.length >= MIN_ROUTING_PHRASE) entries.push({ module, phrase: cleaned });
  };

  Object.entries(MODULE_SYNONYMS).forEach(([module, words]) => words.forEach((w) => add(module, w)));

  const known = await specs();
  await Promise.all(Object.keys(known).map(async (moduleId) => {
    add(moduleId, moduleId);
    const spec = known[moduleId];
    Object.values(spec.label || {}).forEach((label) => add(moduleId, label));
    let loaded;
    try {
      loaded = await loadModule(moduleId, lang);
    } catch {
      return;
    }
    const seen = new Set();
    loaded.products.forEach((product) => {
      [product.family, product.type].forEach((value) => {
        if (!value || seen.has(value)) return;
        seen.add(value);
        add(moduleId, value);
      });
    });
  }));

  // Longest phrase first: "clean room" must win over "room" fragments.
  entries.sort((a, b) => b.phrase.length - a.phrase.length);
  routingIndexes.set(lang, entries);
  return entries;
}

async function detectModules(question, lang) {
  const text = cleanKeyText(question);
  const index = await routingIndex(lang);
  const hits = index.filter((entry) => text.includes(entry.phrase)).map((entry) => entry.module);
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

  const modulesInQuestion = await detectModules(question, lang);
  const known = await specs();
  const pageModule = options.module && (known[options.module] || options.module === COMPOSITE_MODULE_ID)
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
  const hits = await search(question, { lang, modules: modulesInQuestion.filter((id) => known[id]), limit: 4 });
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
    } else if (selection.type && selectionModule && known[selectionModule]) {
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
  moduleIds,
  manifestStatus,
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
