/* ════════════════════════════════════════════════════════════════════
   RAISED FLOOR SYSTEM — Boden UI + optional Pedestal add-on
   ────────────────────────────────────────────────────────────────────
   This page is Boden's dashboard (config panel, welcome panel,
   expandable lifecycle tiles, chart interactions, info popups, theme
   toggle) reused as-is, with one addition: an optional "Include
   Pedestal" block inside the same config panel.

   CALCULATION ENGINE — UNCHANGED, do not edit when touching UI:
   window.FloorEngine (../boden/floor-engine.js), window.PedestalEngine
   (../stutzen/pedestal-engine.js), SYSTEM_COMPONENTS / combineImpacts /
   getActiveComponentResults / getCombinedForScenario below. These are
   the Combination Engine and are ported verbatim from the previous
   version of this file.

   RENDERING LAYER — ported from boden/script.js, adapted only where
   Boden reads a single raw CSV impact row (`field(impact, key)` /
   `impactColumnForScenario`) — this page instead reads the combination
   engine's already-resolved per-scenario object via getCombinedValue().
   Tile/chart layout, class names and interaction logic are otherwise
   identical to Boden.
   ════════════════════════════════════════════════════════════════════ */

const MODULE_KEYS = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"];

const COMMON_MODULES = [
  { key: "A1-A3", code: "A1-A3", title: "Product stage",
    desc: "Raw materials, transport and manufacturing.",
    titleKey: "impact.stage.a1a3", descKey: "impact.desc.a1a3", stdKey: "standards.a1a3",
    area: "area-a13", tone: "tone-production", codeClass: "code-production" },
  { key: "A4", code: "A4", title: "Transport to site",
    desc: "Transport to construction site.",
    titleKey: "impact.stage.a4", descKey: "impact.desc.a4", stdKey: "standards.a4",
    area: "area-a4", tone: "tone-construction", codeClass: "code-construction" },
  { key: "A5", code: "A5", title: "Installation",
    desc: "Assembly and installation.",
    titleKey: "impact.stage.a5", descKey: "impact.desc.a5", stdKey: "standards.a5",
    area: "area-a5", tone: "tone-construction", codeClass: "code-construction" }
];

const SCENARIO_MODULES = [
  { base: "C1", code: "C1", title: "Deconstruction / demolition",
    desc: "Removal at end of life.",
    titleKey: "impact.stage.c1", descKey: "impact.desc.c1", stdKey: "standards.c1",
    area: "area-c1", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C2", code: "C2", title: "Transport",
    desc: "Transport after removal.",
    titleKey: "impact.stage.c2", descKey: "impact.desc.c2", stdKey: "standards.c2",
    area: "area-c2", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C3", code: "C3", title: "Waste processing",
    desc: "Sorting or processing before final treatment.",
    titleKey: "impact.stage.c3", descKey: "impact.desc.c3", stdKey: "standards.c3",
    area: "area-c3", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C4", code: "C4", title: "Disposal",
    desc: "Final disposal stage.",
    titleKey: "impact.stage.c4", descKey: "impact.desc.c4", stdKey: "standards.c4",
    area: "area-c4", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "D", code: "D", title: "Benefits beyond life cycle stage",
    desc: "Potential benefits or loads beyond the system boundary.",
    titleKey: "impact.benefit_d", descKey: "boden.benefit.desc", stdKey: "standards.d",
    area: "area-d", tone: "tone-benefits", codeClass: "code-benefits" }
];

const state = {
  floor: { products: [], impacts: [], epds: [], pdfMap: [], scenarioInfo: [], moduleInfo: [] },
  pedestal: { rows: [], scenarioInfo: [] },
  selectedScenarios: [],
  includePedestal: false,
  theme: "dark",
  expandedProductStage: false,
  expandedConstruction: false,
  expandedEndOfLife: false,
  expandedBenefits: false,
  chartView: "modules",
  chartDisplayMode: "values",
  activeModules: null
};

const dom = {};

/* ────────────────────────────────────────────────────────────────────
   COMPETITOR LAYER — separate data source, same UI components.
   ────────────────────────────────────────────────────────────────────
   FloorEngine, PedestalEngine and the Combination Engine below
   (SYSTEM_COMPONENTS / combineImpacts / getActiveComponentResults /
   getCombinedForScenario) are NOT touched by anything in this section.
   Competitor CSVs (competitor/) use the identical column convention as
   boden/impacts.csv and boden/product.csv, for both the "Floor Panels"
   and "Floor Pedestals" divisions, so this layer reuses window.FloorEngine
   generic column reader (via window.CompetitorEngine, competitor-engine.js)
   and the existing combineImpacts() function unchanged — only a parallel
   COMPETITOR_SYSTEM_COMPONENTS registry and competitor-scoped state/dom
   are new.
   ──────────────────────────────────────────────────────────────────── */

const CMP_DIVISION_FLOOR = "Floor Panels";
const CMP_DIVISION_PEDESTAL = "Floor Pedestals";

const cmpState = {
  impacts: [], products: [], epds: [], pdfMap: [],
  selectedScenarios: [],
  includePedestal: false,
  expandedProductStage: false,
  expandedConstruction: false,
  expandedEndOfLife: false,
  expandedBenefits: false,
  chartView: "modules",
  chartDisplayMode: "values",
  activeModules: null,
  _loaded: false
};

const cmpDom = {};

/** Which mode's chart/result controls the shared delegated click handlers
 *  should act on. Set by toggleCompetitorPanel(). */
let activeMode = "lindner";

/** A "context" bundles everything the shared rendering functions need so
 *  they can run unmodified against either data source — this is the reuse
 *  mechanism requirement 9 asks for: one set of render functions, two
 *  contexts, no duplicated rendering logic. */
const LINDNER_CTX = {
  dom, state,
  imageBasePath: ["..", "boden"],
  getProductType: () => { const p = findSelectedFloorProduct(); return p ? field(p, "producttype") : ""; },
  getScenarioInfoRows: () => state.floor.scenarioInfo,
  getModuleInfoRows: () => state.floor.moduleInfo,
  rerender: () => renderDashboard()
};

const COMPETITOR_CTX = {
  dom: cmpDom, state: cmpState,
  imageBasePath: ["..", "competitor"],
  getProductType: () => { const p = findSelectedCompetitorFloorRecord(); return p ? field(p, "producttype_comparable") : ""; },
  // Competitor CSVs carry no scenario/module explanation text (that's
  // Lindner's own value-add content) — the shared "i" info buttons simply
  // find nothing and render without them.
  getScenarioInfoRows: () => [],
  getModuleInfoRows: () => [],
  rerender: () => renderCompetitorDashboard()
};

/* ────────────────────────────────────────────────────────────────────
   CSV / TEXT UTILITIES
   ──────────────────────────────────────────────────────────────────── */

// normalizeText/canonicalHeader/cleanKeyTextPlain/field now come from
// platform/services/csv.js, exposed as window.* by index.html's
// module block. Not stripping (R)/(TM) - wired to cleanKeyTextPlain.

// toNumber/sumValues now come from platform/services/numeric.js, exposed
// as window.toNumber/window.sumValues by index.html's module block
// (loaded before DOMContentLoaded, same bridge pattern as L10n).

function formatMetric(value) {
  const number = typeof value === "number" ? value : toNumber(value);
  if (number === null) return "—";
  return number.toFixed(2);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function buildKey(...parts) {
  return parts.map((part) => cleanKeyText(part)).join("||");
}

function buildPath(...parts) {
  return parts
    .filter(Boolean)
    .flatMap((part) => String(part).split("/"))
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

// csvToRows/parseCsv/fetchCsv now come from platform/services/csv.js,
// exposed as window.* by index.html's module block.

function setOptions(select, items, placeholder, enabled = true) {
  select.innerHTML = "";
  const first = document.createElement("option");
  first.value = "";
  first.textContent = placeholder;
  select.appendChild(first);
  items.forEach((item) => {
    const option = document.createElement("option");
    option.value = item;
    option.textContent = item;
    select.appendChild(option);
  });
  select.disabled = !enabled;
}

function applyL10n(el) {
  if (window.__l10nApply) window.__l10nApply(el);
}

/* ────────────────────────────────────────────────────────────────────
   DATA LOADING
   ──────────────────────────────────────────────────────────────────── */

async function loadData() {
  // Narrative content (scenario_info/module_info) is published one file
  // per language - same convention as boden/wall/ceiling/stutzen/clean-room/
  // other. window.CO2Lang.activeLang() (platform/localization/
  // csv-language.js) is the one shared place every module resolves this.
  const lang = window.CO2Lang.activeLang();
  try {
    const [products, impacts, epds, pdfMap, scenarioInfo, moduleInfo, pedestalRows, pedestalScenarioInfo] = await Promise.all([
      fetchCsv("../boden/product.csv"),
      fetchCsv("../boden/impacts.csv"),
      fetchCsv("../boden/epd.csv"),
      fetchCsv("../boden/pdf_map.csv"),
      fetchCsv(`../boden/scenario_info_${lang}.csv`).catch(() => []),
      fetchCsv(`../boden/module_info_${lang}.csv`).catch(() => []),
      fetchCsv("../stutzen/typesTable.csv"),
      // Pedestal add-on: Scenario Information only, for its single default
      // scenario (position 1, producttype "ALL" - see stutzen/script.js's
      // own getScenarioInfoRow). Not a full narrative dataset - the add-on
      // has no scenario picker of its own, by design.
      fetchCsv(`../stutzen/scenario_info_${lang}.csv`).catch(() => [])
    ]);
    state.floor.products = products;
    state.floor.impacts = impacts;
    state.floor.epds = epds;
    state.floor.pdfMap = pdfMap;
    state.floor.scenarioInfo = scenarioInfo;
    state.floor.moduleInfo = moduleInfo;
    state.pedestal.rows = pedestalRows;
    state.pedestal.scenarioInfo = pedestalScenarioInfo;
  } catch (error) {
    console.error(error);
    setDynSummary(dom.selectionSummary, "Unable to load CSV files. Use VS Code Live Server and verify the CSV names and paths.");
  }
}

/* ────────────────────────────────────────────────────────────────────
   FLOOR CASCADE (Floor Type -> Product Type -> Product Variant)
   — identical to Boden's cascade logic.
   ──────────────────────────────────────────────────────────────────── */

function populateFloorTypes() {
  const floorTypes = uniqueSorted(state.floor.products.map((row) => field(row, "floortype")));
  setOptions(dom.floorTypeSelect, floorTypes, "Select floor type", true);
  setOptions(dom.productTypeSelect, [], "Select product type", false);
  setOptions(dom.productVariantSelect, [], "Select product variant", false);
}

function resetExpansionState() {
  state.expandedProductStage = false;
  state.expandedConstruction = false;
  state.expandedEndOfLife = false;
  state.expandedBenefits = false;
}

function onFloorTypeChange() {
  const floorType = dom.floorTypeSelect.value;
  state.selectedScenarios = [];
  resetExpansionState();
  setOptions(dom.productVariantSelect, [], "Select product variant", false);
  // Floor type determines which pedestal classifications are compatible —
  // reload the pedestal cascade from scratch so no incompatible selection
  // can survive a floor type change.
  populateClassifications(floorType);
  if (!floorType) {
    setOptions(dom.productTypeSelect, [], "Select product type", false);
    updateSelectionSummary();
    updateDashboardVisibility();
    renderEmptyState(LINDNER_CTX, "Choose a floor type, product type and product variant to load the dashboard.");
    return;
  }
  const productTypes = uniqueSorted(
    state.floor.products
      .filter((row) => cleanKeyText(field(row, "floortype")) === cleanKeyText(floorType))
      .map((row) => field(row, "producttype"))
  );
  setOptions(dom.productTypeSelect, productTypes, "Select product type", true);
  updateSelectionSummary();
  updateDashboardVisibility();
  renderEmptyState(LINDNER_CTX, "Floor type selected. Choose a product type and product variant.");
}

function onProductTypeChange() {
  const floorType = dom.floorTypeSelect.value;
  const productType = dom.productTypeSelect.value;
  state.selectedScenarios = [];
  resetExpansionState();
  if (!floorType || !productType) {
    setOptions(dom.productVariantSelect, [], "Select product variant", false);
    updateSelectionSummary();
    updateDashboardVisibility();
    renderEmptyState(LINDNER_CTX, "Choose a product variant to continue.");
    return;
  }
  const variants = uniqueSorted(
    state.floor.products
      .filter((row) =>
        cleanKeyText(field(row, "floortype")) === cleanKeyText(floorType) &&
        cleanKeyText(field(row, "producttype")) === cleanKeyText(productType))
      .map((row) => field(row, "productvariant"))
  );
  setOptions(dom.productVariantSelect, variants, "Select product variant", true);
  updateSelectionSummary();
  updateDashboardVisibility();
  renderEmptyState(LINDNER_CTX, "Product type selected. Choose a product variant.");
}

function onProductVariantChange() {
  updateSelectionSummary();
  updateDashboardVisibility();
  if (!dom.productVariantSelect.value) {
    renderEmptyState(LINDNER_CTX, "Choose a product variant to continue.");
    return;
  }
  const product = findSelectedFloorProduct();
  if (!product) {
    renderEmptyState(LINDNER_CTX, "No matching product was found for the selected combination.");
    return;
  }
  resetExpansionState();
  state.selectedScenarios = getAvailableFloorScenarios(product).map((s) => s.id);
  renderDashboard();
}

function findSelectedFloorProduct() {
  const targetKey = buildKey(dom.floorTypeSelect.value, dom.productTypeSelect.value, dom.productVariantSelect.value);
  return state.floor.products.find((row) => targetKey === buildKey(
    field(row, "floortype"), field(row, "producttype"), field(row, "productvariant")
  ));
}

function findSelectedFloorImpact() {
  const targetKey = buildKey(dom.floorTypeSelect.value, dom.productTypeSelect.value, dom.productVariantSelect.value);
  return state.floor.impacts.find((row) => targetKey === buildKey(
    field(row, "floortype"), field(row, "producttype"), field(row, "productvariant")
  ));
}

// Same contract as boden/script.js's findEpdRecord: boden/epd.csv is published
// one row per product type AND variant (publish.py BODEN_EPD_HEADER's second,
// header-less column is the variant), so a type-only match returned the first
// variant row - for LIGNA the one variant with no EPD at all.
const EPD_VARIANT_COLUMN = "";

function findEpdRecord(productType, productVariant) {
  const type = cleanKeyText(productType);
  const rowsForType = state.floor.epds.filter(
    (row) => cleanKeyText(field(row, "producttype")) === type
  );
  if (!rowsForType.length) return undefined;
  if (productVariant) {
    const variant = cleanKeyText(productVariant);
    const exact = rowsForType.find((row) => cleanKeyText(row[EPD_VARIANT_COLUMN]) === variant);
    if (exact) return exact;
  }
  return rowsForType[0];
}

function findPdfRecord() {
  const targetKey = buildKey(dom.floorTypeSelect.value, dom.productTypeSelect.value, dom.productVariantSelect.value);
  return state.floor.pdfMap.find((row) => targetKey === buildKey(
    field(row, "floortype"), field(row, "producttype"), field(row, "productvariant")
  ));
}

function getAvailableFloorScenarios(product) {
  return [1, 2, 3]
    .map((id) => {
      const name = field(product, `Scenario ${id}`);
      return name ? { id, name } : null;
    })
    .filter(Boolean);
}

function toggleScenarioSelection(ctx, scenarioId, scenarios) {
  const selected = new Set(ctx.state.selectedScenarios);
  if (selected.has(scenarioId)) {
    if (selected.size === 1) return;
    selected.delete(scenarioId);
  } else {
    selected.add(scenarioId);
  }
  ctx.state.selectedScenarios = scenarios.map((s) => s.id).filter((id) => selected.has(id));
  ctx.rerender();
}

/* ────────────────────────────────────────────────────────────────────
   PEDESTAL ADD-ON (Classification -> Pedestal Type -> Variant)
   — optional; only affects the combined values, never Boden's own
   floor-only figures.
   ──────────────────────────────────────────────────────────────────── */

// A pedestal classification is compatible with a floor type when its name is
// that floor type + "pedestals" (e.g. "Raised floor" <-> "Raised floor
// pedestals", "Hollow floor" <-> "Hollow floor pedestals"). This is the only
// place pairing is decided — filtering here and the guard in SYSTEM_COMPONENTS
// below both call it, so the two can never disagree.
function pedestalClassificationMatchesFloorType(classification, floorType) {
  if (!classification || !floorType) return false;
  const classificationBase = cleanKeyText(classification).replace(/\s*pedestals$/, "").trim();
  return classificationBase === cleanKeyText(floorType).trim();
}

function populateClassifications(floorType = "") {
  const compatibleRows = floorType
    ? state.pedestal.rows.filter((row) => pedestalClassificationMatchesFloorType(field(row, "classification"), floorType))
    : [];
  const classifications = uniqueSorted(compatibleRows.map((row) => field(row, "classification")));
  setOptions(dom.classificationSelect, classifications, "Select classification", Boolean(floorType));
  setOptions(dom.pedestalSelect, [], "Select pedestal type", false);
  setOptions(dom.variantSelect, [], "Select variant", false);
  updatePedestalSelectionSummary();
}

function onClassificationChange() {
  const classification = dom.classificationSelect.value;
  setOptions(dom.variantSelect, [], "Select variant", false);
  if (!classification) {
    setOptions(dom.pedestalSelect, [], "Select pedestal type", false);
    updatePedestalSelectionSummary();
    renderDashboard();
    return;
  }
  const pedestalTypes = uniqueSorted(
    state.pedestal.rows
      .filter((row) => cleanKeyText(field(row, "classification")) === cleanKeyText(classification))
      .map((row) => field(row, "Pedestal type"))
  );
  setOptions(dom.pedestalSelect, pedestalTypes, "Select pedestal type", true);
  updatePedestalSelectionSummary();
  renderDashboard();
}

function onPedestalChange() {
  const classification = dom.classificationSelect.value;
  const pedestal = dom.pedestalSelect.value;
  if (!classification || !pedestal) {
    setOptions(dom.variantSelect, [], "Select variant", false);
    updatePedestalSelectionSummary();
    renderDashboard();
    return;
  }
  const variants = uniqueSorted(
    state.pedestal.rows
      .filter((row) =>
        cleanKeyText(field(row, "classification")) === cleanKeyText(classification) &&
        cleanKeyText(field(row, "Pedestal type")) === cleanKeyText(pedestal))
      .map((row) => field(row, "Variant"))
  );
  setOptions(dom.variantSelect, variants, "Select variant", true);
  updatePedestalSelectionSummary();
  renderDashboard();
}

function onVariantChange() {
  updatePedestalSelectionSummary();
  renderDashboard();
}

function findSelectedPedestalRecord() {
  const classification = dom.classificationSelect.value;
  const pedestal = dom.pedestalSelect.value;
  const variant = dom.variantSelect.value;
  if (!classification || !pedestal || !variant) return null;
  return state.pedestal.rows.find((row) =>
    cleanKeyText(field(row, "classification")) === cleanKeyText(classification) &&
    cleanKeyText(field(row, "Pedestal type")) === cleanKeyText(pedestal) &&
    cleanKeyText(field(row, "Variant")) === cleanKeyText(variant)
  );
}

function onIncludePedestalToggle() {
  state.includePedestal = dom.includePedestalToggle.checked;
  dom.pedestalAddonBody.classList.toggle("is-open", state.includePedestal);
  renderDashboard();
}

// Pedestal add-on has no scenario picker of its own (see the
// rfs-pedestal-note in index.html) - one info icon for its single
// default scenario (position 1, producttype "ALL"), hidden when no
// description exists, same hasInfo pattern every other module uses.
function updatePedestalScenarioInfoVisibility() {
  if (!dom.pedestalScenarioInfoBtn) return;
  const hasInfo = !!getScenarioInfo(state.pedestal.scenarioInfo, "ALL", 1);
  dom.pedestalScenarioInfoBtn.style.display = hasInfo ? "" : "none";
}

function updatePedestalSelectionSummary() {
  if (!state.includePedestal) {
    dom.pedestalSelectionSummary.textContent = "Pedestals excluded from this result.";
    return;
  }
  const record = findSelectedPedestalRecord();
  dom.pedestalSelectionSummary.textContent = record
    ? `${field(record, "classification")} → ${field(record, "Pedestal type")} – ${field(record, "Variant")}`
    : dom.classificationSelect.value
      ? "Choose a pedestal type and variant to continue."
      : "Choose a classification to begin.";
}

/* ────────────────────────────────────────────────────────────────────
   COMBINATION ENGINE — unchanged. The only place a future optional
   component (stringers, accessories, ...) needs to be added.
   ──────────────────────────────────────────────────────────────────── */

const SYSTEM_COMPONENTS = [
  {
    id: "floor",
    required: true,
    userToggleable: false,
    getValues: (scenarioId) => {
      const impact = findSelectedFloorImpact();
      return impact ? window.FloorEngine.getImpact(impact, scenarioId) : null;
    }
  },
  {
    id: "pedestal",
    required: false,
    defaultIncluded: true,
    userToggleable: true,
    // Pedestal has one built-in default scenario today (see PedestalEngine /
    // stutzen's getScenario()); it does not vary with the floor's scenarioId.
    getValues: () => {
      if (!state.includePedestal) return null;
      const record = findSelectedPedestalRecord();
      if (!record) return null;
      // Belt-and-braces: the UI cascade already restricts classification
      // options to the selected floor type, but never combine an
      // incompatible pairing even if a stale record slipped through.
      const product = findSelectedFloorProduct();
      if (!product || !pedestalClassificationMatchesFloorType(field(record, "classification"), field(product, "floortype"))) {
        return null;
      }
      return window.PedestalEngine.calculate(record);
    }
  }
  // Future components: add a registry entry + its own engine file here.
];

function getActiveComponentResults(scenarioId) {
  return SYSTEM_COMPONENTS.map((c) => ({ id: c.id, values: c.getValues(scenarioId) }));
}

/**
 * Sums per-module keys across all currently-active components for one floor
 * scenario, then derives A1-C4 and net carbon the same way boden/stutzen do.
 */
function combineImpacts(componentsResults) {
  const active = componentsResults.filter((c) => c.values);
  if (!active.some((c) => c.id === "floor")) return null;

  const combined = {};
  MODULE_KEYS.forEach((key) => {
    const nums = active
      .map((c) => c.values[key])
      .filter((v) => v !== null && v !== undefined && Number.isFinite(v));
    combined[key] = nums.length ? nums.reduce((a, b) => a + b, 0) : null;
  });

  // Use each component's OWN authoritative "A1-C4" total (both engines already
  // report one) rather than re-summing the 8 detail keys — the floor's total
  // can carry its own source-EPD rounding that a from-parts sum would not
  // reproduce exactly, so this keeps floor-only combined figures identical to
  // Boden's own standalone total.
  const totalNums = active
    .map((c) => c.values["A1-C4"])
    .filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  combined["A1-C4"] = totalNums.length ? totalNums.reduce((a, b) => a + b, 0) : null;
  combined["netCarbon"] = (combined["A1-C4"] !== null && combined["D"] !== null)
    ? combined["A1-C4"] + combined["D"] : null;
  return combined;
}

function getCombinedForScenario(scenarioId) {
  return combineImpacts(getActiveComponentResults(scenarioId));
}

/** Read one module value for one scenario from an already-built
 *  {scenarioId: combinedValues} map — the RFS equivalent of Boden's
 *  `field(impact, impactColumnForScenario(key, scenarioId))`, except the
 *  combination engine has already resolved the scenario, so no column
 *  lookup is needed here. */
function getCombinedValue(combined, scenarioId, key) {
  return combined[scenarioId]?.[key] ?? null;
}

function buildCombinedByScenario(scenarios) {
  const combined = {};
  scenarios.forEach((s) => { combined[s.id] = getCombinedForScenario(s.id); });
  return combined;
}

/* ────────────────────────────────────────────────────────────────────
   DASHBOARD RENDERING — ported from Boden, reading combined values
   ──────────────────────────────────────────────────────────────────── */

function updateDashboardVisibility() {
  const ready = Boolean(findSelectedFloorProduct());
  dom.selectionSummary.classList.toggle("hidden-until-ready", !ready);
  dom.mainLayout.classList.toggle("hidden-until-ready", !ready);
  if (dom.bottomSection) dom.bottomSection.classList.toggle("hidden-until-ready", !ready);
  if (dom.welcomePanel) dom.welcomePanel.classList.toggle("hidden-until-ready", ready);
}

function renderDashboard() {
  const product = findSelectedFloorProduct();
  if (!product) {
    renderEmptyState(LINDNER_CTX, "No matching product was found for the selected combination.");
    return;
  }
  const epdRecord = findEpdRecord(field(product, "producttype"), field(product, "productvariant"));
  const pdfRecord = findPdfRecord();
  const scenarios = getAvailableFloorScenarios(product);
  if (!state.selectedScenarios.length) {
    state.selectedScenarios = scenarios.map((s) => s.id);
  }
  const combined = buildCombinedByScenario(scenarios);
  const productType = field(product, "producttype");
  const epdHref = field(epdRecord, "epd") ? buildPath("..", "boden", "epd", productType, field(epdRecord, "epd")) : "";
  const reportHref = field(pdfRecord, "pdf") ? buildPath("..", "boden", "reports", productType, field(pdfRecord, "pdf")) : "";
  renderDownloads(epdHref, reportHref);
  const pedestalRecord = findSelectedPedestalRecord();
  const pedestalLabel = !state.includePedestal
    ? "Excluded"
    : pedestalRecord
      ? `${field(pedestalRecord, "Pedestal type")} – ${field(pedestalRecord, "Variant")}`
      : "Not selected";
  renderProductOverview(LINDNER_CTX, product, epdRecord, pedestalLabel);
  renderTechnicalDetails(LINDNER_CTX, product);
  renderScenarios(LINDNER_CTX, scenarios);
  renderResults(LINDNER_CTX, combined, scenarios);
}

/** Shared by both modes — enables/disables the one shared action bar
 *  (EPD/Report/PDF buttons live outside either panel, per the "no
 *  duplicate action bar" requirement — there is only ever one instance). */
function renderDownloads(epdHref, reportHref) {
  setLinkState(dom.epdDownloadBtn, epdHref);
  setLinkState(dom.reportDownloadBtn, reportHref);
  dom.exportPdfBtn.classList.remove("disabled");
  dom.exportPdfBtn.setAttribute("aria-disabled", "false");
}

function setLinkState(link, href) {
  if (href) {
    link.href = href;
    link.classList.remove("disabled");
    link.setAttribute("aria-disabled", "false");
    link.setAttribute("download", "");
  } else {
    link.href = "#";
    link.classList.add("disabled");
    link.setAttribute("aria-disabled", "true");
    link.removeAttribute("download");
  }
}

/** Shared by both modes. `pedestalLabel` is already resolved by the caller
 *  (each mode has its own pedestal-record finder), so this function itself
 *  stays data-source-agnostic. */
function renderProductOverview(ctx, product, epdRecord, pedestalLabel) {
  const productType = field(product, "producttype") || field(product, "producttype_comparable");
  const productVariant = field(product, "productvariant") || field(product, "productvariant_comparable");
  ctx.dom.selectedProductType.textContent = productType || "-";
  ctx.dom.selectedProductVariant.textContent = productVariant || "-";
  ctx.dom.issueDateValue.textContent = field(epdRecord, "Issue date") || field(epdRecord, "issuedate") || "-";
  ctx.dom.validToValue.textContent = field(epdRecord, "Valid to") || field(epdRecord, "validto") || "-";
  ctx.dom.pedestalMetaValue.textContent = pedestalLabel;

  const imageName = field(epdRecord, "image");
  const imagePath = imageName ? buildPath(...ctx.imageBasePath, imageName) : "";
  ctx.dom.productImage.style.display = "none";
  ctx.dom.productImagePlaceholder.style.display = "grid";
  ctx.dom.productImagePlaceholder.textContent = "Product image will appear here";
  if (!imagePath) {
    ctx.dom.productImage.removeAttribute("src");
    return;
  }
  ctx.dom.productImage.onload = () => {
    ctx.dom.productImage.style.display = "block";
    ctx.dom.productImagePlaceholder.style.display = "none";
  };
  ctx.dom.productImage.onerror = () => {
    ctx.dom.productImage.style.display = "none";
    ctx.dom.productImagePlaceholder.style.display = "grid";
    ctx.dom.productImagePlaceholder.textContent = "Product image will appear here";
  };
  ctx.dom.productImage.src = imagePath;
}

function renderTechnicalDetails(ctx, product) {
  const items = [
    { label: "Layer thickness (mm)",
      value: field(product, "Layer thickness") || field(product, "layerthickness") },
    { label: "Density (kg/m³)",
      value: field(product, "Density") || field(product, "density") },
    { label: "Declared unit (kg/m²)",
      value: field(product, "declared unit") || field(product, "declaredunit") }
  ];
  ctx.dom.technicalGrid.classList.remove("empty-grid");
  ctx.dom.technicalGrid.innerHTML = items
    .map((item) => `
      <div class="metric-box">
        <div>
          <span class="metric-label">${item.label}</span>
          <div class="metric-value">${item.value || "-"}</div>
        </div>
      </div>`)
    .join("");
}

function getScenarioEmoji(name) {
  const text = normalizeText(name).toLowerCase();
  if (text.includes("reuse") || text.includes("refurb")) return "R";
  if (text.includes("recycl")) return "RC";
  if (text.includes("inciner")) return "IN";
  if (text.includes("landfill") || text.includes("landfil")) return "LF";
  if (text.includes("shredd")) return "SH";
  if (text.includes("disposal")) return "DS";
  if (text.includes("transport")) return "TR";
  return "SC";
}

function renderScenarios(ctx, scenarios) {
  if (!scenarios.length) {
    ctx.dom.scenarioList.classList.add("empty-grid");
    ctx.dom.scenarioList.innerHTML = `<div class="dash-empty" data-i18n="boden.empty.no_scenario_details">No scenario details are available for this variant.</div>`;
    ctx.dom.scenarioPicker.innerHTML = "";
    applyL10n(ctx.dom.scenarioList);
    return;
  }
  const productType = ctx.getProductType();
  const scenarioInfoRows = ctx.getScenarioInfoRows();
  ctx.dom.scenarioList.classList.remove("empty-grid");
  ctx.dom.scenarioList.innerHTML = scenarios.map((scenario) => {
    const active = ctx.state.selectedScenarios.includes(scenario.id);
    const hasInfo = !!getScenarioInfo(scenarioInfoRows, productType, scenario.id);
    return `
      <div class="scenario-info-card ${active ? "selected" : ""}">
        <div class="scenario-title-row">
          <div class="scenario-name">${scenario.name}</div>
          ${hasInfo ? `<button class="info-icon-btn" data-scenario-id="${scenario.id}" data-scenario-name="${escapeHtml(scenario.name)}" data-product-type="${escapeHtml(productType)}" aria-label="Learn more about this scenario" data-i18n-attr="aria-label:boden.info.learn_more">
            <svg viewBox="0 0 20 20" fill="none" width="16" height="16"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><text x="10" y="14.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Helvetica,Arial,sans-serif">i</text></svg>
          </button>` : ""}
        </div>
      </div>`;
  }).join("");

  applyL10n(ctx.dom.scenarioList);
  ctx.dom.scenarioList.querySelectorAll(".info-icon-btn[data-scenario-id]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const scenarioId = Number(btn.dataset.scenarioId);
      const name = btn.dataset.scenarioName;
      const pType = btn.dataset.productType;
      const desc = getScenarioInfo(scenarioInfoRows, pType, scenarioId);
      const scenario = scenarios.find(s => s.id === scenarioId);
      if (desc) {
        openInfoPopup(name, scenario ? getScenarioEmoji(scenario.name) : "i", "info-badge-scenario", `<p>${desc}</p>`);
      }
    });
  });

  ctx.dom.scenarioPicker.innerHTML = scenarios.map((scenario) => {
    const active = ctx.state.selectedScenarios.includes(scenario.id);
    return `
      <button type="button" class="scenario-filter-btn ${active ? "active" : ""}" data-scenario-id="${scenario.id}">
        ${scenario.name}
      </button>`;
  }).join("");
  ctx.dom.scenarioPicker.querySelectorAll("[data-scenario-id]").forEach((button) => {
    button.addEventListener("click", () => toggleScenarioSelection(ctx, Number(button.dataset.scenarioId), scenarios));
  });
}

function renderResults(ctx, combined, scenarios) {
  if (!combined) {
    ctx.dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
    ctx.dom.resultsLifecycleGrid.innerHTML = `<div class="dash-empty" data-i18n="boden.empty.no_result_data">No matching result was found for this selected variant.</div>`;
    applyL10n(ctx.dom.resultsLifecycleGrid);
    return;
  }
  const selectedScenarios = scenarios.filter((scenario) => ctx.state.selectedScenarios.includes(scenario.id));
  const fixedScenarioId = selectedScenarios[0]?.id ?? scenarios[0]?.id;
  const parts = [];

  parts.push(createExpandableSummaryTile({
    area: "area-a13", tone: "tone-production", codeClass: "code-production", code: "A1-A3",
    title: "Product stage", value: getCombinedValue(combined, fixedScenarioId, "A1-A3"),
    desc: "Raw materials, transport and manufacturing.",
    expanded: ctx.state.expandedProductStage, toggleTarget: "productStage",
    titleKey: "impact.stage.a1a3", descKey: "impact.desc.a1a3", stdKey: "standards.a1a3"
  }));

  if (ctx.state.expandedConstruction) {
    parts.push(createSingleTile(COMMON_MODULES[1], combined, fixedScenarioId, "construction"));
    parts.push(createSingleTile(COMMON_MODULES[2], combined, fixedScenarioId, "construction"));
  } else {
    parts.push(createExpandableSummaryTile({
      area: "area-construction", tone: "tone-construction", codeClass: "code-construction", code: "A4-A5",
      title: "Construction stage",
      value: sumValues([getCombinedValue(combined, fixedScenarioId, "A4"), getCombinedValue(combined, fixedScenarioId, "A5")]),
      desc: "Transport to site and installation.",
      expanded: false, toggleTarget: "construction",
      titleKey: "impact.group.construction", descKey: "boden.group.construction_desc"
    }));
  }

  if (ctx.state.expandedEndOfLife) {
    parts.push(...SCENARIO_MODULES.slice(0, 4)
      .map((module) => createScenarioTile(module, combined, selectedScenarios, "endOfLife")));
  } else {
    parts.push(createEndOfLifeSummaryTile(combined, selectedScenarios));
  }

  parts.push(createBenefitsTile(ctx, combined, selectedScenarios));
  parts.push(createTotalTile(combined, selectedScenarios));

  ctx.dom.resultsLifecycleGrid.className = `results-lifecycle-grid ${getResultsGridMode(ctx)}`;
  ctx.dom.resultsLifecycleGrid.innerHTML = parts.join("");
  applyL10n(ctx.dom.resultsLifecycleGrid);
  bindResultToggleEvents(ctx, combined, scenarios);
  renderMainBarChart(ctx, combined, selectedScenarios);
}

function getResultsGridMode(ctx) {
  if (ctx.state.expandedConstruction && ctx.state.expandedEndOfLife) return "mode-both-expanded";
  if (ctx.state.expandedConstruction && !ctx.state.expandedEndOfLife) return "mode-construction-expanded";
  if (!ctx.state.expandedConstruction && ctx.state.expandedEndOfLife) return "mode-eol-expanded";
  return "mode-collapsed";
}

function bindResultToggleEvents(ctx, combined, scenarios) {
  const productType = ctx.getProductType();
  const moduleInfoRows = ctx.getModuleInfoRows();

  ctx.dom.resultsLifecycleGrid.querySelectorAll("[data-toggle-target]").forEach((element) => {
    element.addEventListener("click", (e) => {
      if (e.target.closest(".tile-info-btn")) return;
      const target = element.dataset.toggleTarget;
      if (target === "productStage") ctx.state.expandedProductStage = !ctx.state.expandedProductStage;
      else if (target === "construction") ctx.state.expandedConstruction = !ctx.state.expandedConstruction;
      else if (target === "endOfLife") ctx.state.expandedEndOfLife = !ctx.state.expandedEndOfLife;
      else if (target === "benefits") ctx.state.expandedBenefits = !ctx.state.expandedBenefits;
      renderResults(ctx, combined, scenarios);
    });
  });

  ctx.dom.resultsLifecycleGrid.querySelectorAll(".tile-info-btn[data-module]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const module = btn.dataset.module;
      const scenarioIdx = parseInt(btn.dataset.scenarioIdx) || 0;
      const desc = getModuleInfo(moduleInfoRows, productType, module, scenarioIdx);
      const subInfo = getModuleSubInfo(moduleInfoRows, productType, module);
      if (!desc && !subInfo) return;
      let body = "";
      if (cleanKeyText(module) === "a1-a3" && subInfo) {
        const subModules = [
          { code: "A1", label: "Raw material supply", labelKey: "impact.sub.a1", desc: subInfo.a1 },
          { code: "A2", label: "Transport to manufacturer", labelKey: "impact.sub.a2", desc: subInfo.a2 },
          { code: "A3", label: "Manufacturing", labelKey: "impact.sub.a3", desc: subInfo.a3 }
        ];
        body = subModules.filter(sm => sm.desc).map(sm => `
          <div class="popup-sub-row">
            <div class="popup-sub-head">
              <span class="result-code code-production popup-sub-badge">${sm.code}</span>
              <span class="popup-sub-label" data-i18n="${sm.labelKey}">${sm.label}</span>
            </div>
            <p class="popup-scenario-desc">${sm.desc}</p>
          </div>`).join("");
      } else {
        const isScenarioSpecific = ["C1", "C2", "C3", "C4", "D"].includes(module);
        const activeScenarios = scenarios.filter(s => ctx.state.selectedScenarios.includes(s.id));
        if (isScenarioSpecific && activeScenarios.length > 0) {
          body = activeScenarios.map((s) => {
            const origIdx = scenarios.findIndex(sc => sc.id === s.id) + 1;
            const d = getModuleInfo(moduleInfoRows, productType, module, origIdx) || getModuleInfo(moduleInfoRows, productType, module, 0) || "";
            return d ? `<div class="popup-scenario-row">
              <span class="popup-scenario-label">${s.name}</span>
              <p class="popup-scenario-desc">${d}</p>
            </div>` : "";
          }).filter(Boolean).join("");
          if (!body) body = `<p>${desc}</p>`;
        } else {
          body = `<p>${desc}</p>`;
        }
      }
      const badgeMap = {
        "A1-A3": "code-production", "A4": "code-construction", "A5": "code-construction",
        "C1": "code-endlife", "C2": "code-endlife", "C3": "code-endlife", "C4": "code-endlife",
        "D": "code-benefits"
      };
      openInfoPopup(btn.dataset.title || module, module, `result-code ${badgeMap[module] || "code-total"}`, body);
    });
  });
}

function infoBtn(module, title, scenarioIdx = 0) {
  return `<button class="tile-info-btn" data-module="${module}" data-title="${escapeHtml(title)}" data-scenario-idx="${scenarioIdx}" aria-label="More info" data-i18n-attr="aria-label:boden.info.more_info">
    <svg viewBox="0 0 20 20" fill="none" width="15" height="15"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><text x="10" y="14.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Helvetica,Arial,sans-serif">i</text></svg>
  </button>`;
}

/* ────────────────────────────────────────────────────────────────────
   RESULT TILE BUILDERS — identical markup/classes to Boden's; only the
   value lookup (getCombinedValue instead of a raw CSV field()) differs.
   ──────────────────────────────────────────────────────────────────── */

function createExpandableSummaryTile({ area, tone, codeClass, code, title, value, desc, expanded, toggleTarget, titleKey, descKey, stdKey }) {
  return `
    <div class="result-tile ${area} ${tone} toggle-tile ${expanded ? "is-open" : ""}" data-toggle-target="${toggleTarget}">
      <div class="result-head">
        <div class="result-head-left"><h4 class="result-title"${titleKey ? ` data-i18n="${titleKey}"` : ""}>${title}</h4></div>
        <div class="result-head-right">
          ${infoBtn(code, title)}
          <span class="result-code ${codeClass}"${stdKey ? ` data-i18n="${stdKey}"` : ""}>${code}</span>
        </div>
      </div>
      <div class="single-value">${formatMetric(value)}</div>
      <div class="tile-detail ${expanded ? "show" : ""}">
        <p class="result-desc detail-desc"${descKey ? ` data-i18n="${descKey}"` : ""}>${desc}</p>
      </div>
    </div>`;
}

function createSingleTile(module, combined, scenarioId, toggleTarget = "") {
  const isToggle = Boolean(toggleTarget);
  return `
    <div class="result-tile ${module.area} ${module.tone} tile-appearing ${isToggle ? "toggle-tile" : ""}" ${isToggle ? `data-toggle-target="${toggleTarget}"` : ""}>
      <div class="result-head">
        <div class="result-head-left">
          <h4 class="result-title"${module.titleKey ? ` data-i18n="${module.titleKey}"` : ""}>${module.title}</h4>
          <p class="result-desc"${module.descKey ? ` data-i18n="${module.descKey}"` : ""}>${module.desc}</p>
        </div>
        <div class="result-head-right">
          ${infoBtn(module.code, module.title)}
          <span class="result-code ${module.codeClass}"${module.stdKey ? ` data-i18n="${module.stdKey}"` : ""}>${module.code}</span>
        </div>
      </div>
      <div class="single-value">${formatMetric(getCombinedValue(combined, scenarioId, module.key))}</div>
      ${isToggle ? `<div class="toggle-hint" data-i18n="boden.tile.collapse_hint">Click to collapse</div>` : ""}
    </div>`;
}

function createScenarioValueLines(rows) {
  const maxAbs = Math.max(...rows.map((row) => Math.abs(row.value)), 1);
  return rows.length
    ? rows.map((row) => {
        const width = (Math.abs(row.value) / maxAbs) * 100;
        const type = row.value >= 0 ? "positive" : "negative";
        return `
          <div class="compare-line">
            <div class="compare-meta">
              <span>${row.name}</span>
              <strong>${formatMetric(row.value)}</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${type}" style="--w:${width}"></div>
            </div>
          </div>`;
      }).join("")
    : `<div class="dash-empty" data-i18n="boden.empty.no_data">No data</div>`;
}

function createEndOfLifeSummaryTile(combined, selectedScenarios) {
  const rows = selectedScenarios.map((scenario) => {
    const total = sumValues([
      getCombinedValue(combined, scenario.id, "C1"),
      getCombinedValue(combined, scenario.id, "C2"),
      getCombinedValue(combined, scenario.id, "C3"),
      getCombinedValue(combined, scenario.id, "C4")
    ]);
    return { name: scenario.name, value: total };
  }).filter((row) => row.value !== null);
  return `
    <div class="result-tile area-eol tone-endlife toggle-tile" data-toggle-target="endOfLife">
      <div class="result-head">
        <div class="result-head-left"><h4 class="result-title" data-i18n="impact.group.endlife">End of life stage</h4></div>
        <div class="result-head-right">
          ${infoBtn("C1", tKey("impact.group.endlife", "End of life stage"))}
          <span class="result-code code-endlife" data-i18n="standards.c1c4">C1-C4</span>
        </div>
      </div>
      <div class="compare-stack">${createScenarioValueLines(rows)}</div>
    </div>`;
}

function createBenefitsTile(ctx, combined, selectedScenarios) {
  const rows = selectedScenarios.map((scenario) => {
    const value = getCombinedValue(combined, scenario.id, "D");
    return { name: scenario.name, value };
  }).filter((row) => row.value !== null);
  return `
    <div class="result-tile area-d tone-benefits toggle-tile ${ctx.state.expandedBenefits ? "is-open" : ""}" data-toggle-target="benefits">
      <div class="result-head">
        <div class="result-head-left"><h4 class="result-title" data-i18n="impact.benefit_d">Benefits beyond life cycle stage</h4></div>
        <div class="result-head-right">
          ${infoBtn("D", tKey("impact.benefit_d", "Benefits beyond life cycle stage"))}
          <span class="result-code code-benefits" data-i18n="standards.d">D</span>
        </div>
      </div>
      <div class="compare-stack">${createScenarioValueLines(rows)}</div>
      <div class="tile-detail ${ctx.state.expandedBenefits ? "show" : ""}">
        <p class="result-desc detail-desc" data-i18n="boden.benefit.desc">Potential benefits or loads beyond the system boundary.</p>
      </div>
    </div>`;
}

function createScenarioTile(module, combined, selectedScenarios, toggleTarget = "") {
  const rows = selectedScenarios
    .map((scenario) => ({ name: scenario.name, value: getCombinedValue(combined, scenario.id, module.base) }))
    .filter((row) => row.value !== null);
  const isToggle = Boolean(toggleTarget);
  return `
    <div class="result-tile ${module.area} ${module.tone} tile-appearing ${isToggle ? "toggle-tile" : ""}" ${isToggle ? `data-toggle-target="${toggleTarget}"` : ""}>
      <div class="result-head">
        <div class="result-head-left">
          <h4 class="result-title"${module.titleKey ? ` data-i18n="${module.titleKey}"` : ""}>${module.title}</h4>
          <p class="result-desc"${module.descKey ? ` data-i18n="${module.descKey}"` : ""}>${module.desc}</p>
        </div>
        <div class="result-head-right">
          ${infoBtn(module.code, module.title)}
          <span class="result-code ${module.codeClass}"${module.stdKey ? ` data-i18n="${module.stdKey}"` : ""}>${module.code}</span>
        </div>
      </div>
      <div class="compare-stack">${createScenarioValueLines(rows)}</div>
      ${isToggle ? `<div class="toggle-hint" data-i18n="boden.tile.collapse_hint">Click to collapse</div>` : ""}
    </div>`;
}

function createTotalTile(combined, selectedScenarios) {
  const cards = selectedScenarios
    .map((scenario) => {
      const value = getCombinedValue(combined, scenario.id, "A1-C4");
      return `
        <div class="total-card">
          <span>${scenario.name}</span>
          <strong>${formatMetric(value)}</strong>
        </div>`;
    })
    .join("");
  return `
    <div class="result-tile area-total tone-total">
      <div class="result-head">
        <div>
          <h4 class="result-title"><span data-i18n="impact.total_a1c4">A1-C4 Total</span> (kg CO₂eq/m²)</h4>
          <p class="result-desc" data-i18n="boden.total.desc">Combined result up to end of life for the selected scenarios.</p>
        </div>
        <span class="result-code code-total" data-i18n="standards.a1c4">A1-C4</span>
      </div>
      <div class="total-grid">
        ${cards || `<div class="dash-empty" data-i18n="boden.empty.no_total">No total values available.</div>`}
      </div>
    </div>`;
}

function renderEmptyState(ctx, message) {
  ctx.dom.selectedProductType.textContent = "-";
  ctx.dom.selectedProductVariant.textContent = message;
  ctx.dom.issueDateValue.textContent = "-";
  ctx.dom.validToValue.textContent = "-";
  ctx.dom.pedestalMetaValue.textContent = "-";
  ctx.dom.productImage.removeAttribute("src");
  ctx.dom.productImage.style.display = "none";
  ctx.dom.productImagePlaceholder.style.display = "grid";
  ctx.dom.productImagePlaceholder.textContent = "Product image will appear here";
  ctx.dom.technicalGrid.classList.add("empty-grid");
  ctx.dom.technicalGrid.innerHTML = `<div class="dash-empty" data-i18n="dashboard.empty.technical">Technical details will load here.</div>`;
  ctx.dom.scenarioList.classList.add("empty-grid");
  ctx.dom.scenarioList.innerHTML = `<div class="dash-empty" data-i18n="dashboard.empty.scenario">Scenario details will appear here.</div>`;
  ctx.dom.scenarioPicker.innerHTML = "";
  applyL10n(ctx.dom.technicalGrid);
  applyL10n(ctx.dom.scenarioList);
  ctx.dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
  ctx.dom.resultsLifecycleGrid.innerHTML = `<div class="dash-empty">${message}</div>`;
  const chart = ctx.dom.mainBarChart;
  if (chart) {
    chart.className = "module-bar-chart empty-grid";
    chart.innerHTML = `<div class="dash-empty">${message}</div>`;
  }
  setLinkState(dom.epdDownloadBtn, "");
  setLinkState(dom.reportDownloadBtn, "");
  dom.exportPdfBtn.classList.add("disabled");
  dom.exportPdfBtn.setAttribute("aria-disabled", "true");
}

function setDynSummary(el, text) {
  if (el) el.textContent = text;
}

function updateSelectionSummary() {
  const floorType = dom.floorTypeSelect.value;
  const productType = dom.productTypeSelect.value;
  const productVariant = dom.productVariantSelect.value;
  if (!floorType) {
    dom.selectionSummary.textContent = "Choose a floor type to begin.";
    return;
  }
  if (!productType) {
    dom.selectionSummary.textContent = `Floor type selected: ${floorType}. Choose a product type next.`;
    return;
  }
  if (!productVariant) {
    dom.selectionSummary.textContent = `Floor type: ${floorType} · Product type: ${productType}. Choose a product variant next.`;
    return;
  }
  dom.selectionSummary.textContent = `Loaded configuration: ${floorType} · ${productType} · ${productVariant}`;
}

/* ────────────────────────────────────────────────────────────────────
   MAIN BAR CHART — ported from Boden (module/A1-C4 view toggle, module
   filter pills, values/% display toggle, exploding pie + donut ring
   percent-mode charts). Only the value source differs (getCombinedValue
   instead of field()/impactColumnForScenario on a raw CSV row).
   ──────────────────────────────────────────────────────────────────── */

// SCENARIO_COLORS now comes from platform/services/chart.js,
// exposed as window.SCENARIO_COLORS by index.html's module block.

const DONUT_ACCENT = [
  { fill: "#044459", track: "rgba(4,68,89,0.14)" },
  { fill: "#E40428", track: "rgba(228,4,40,0.14)" },
  { fill: "#23B9D6", track: "rgba(35,185,214,0.14)" }
];

function buildDonutRingSvg(pct, fillColor, trackColor, size, stroke) {
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const clamp = Math.min(Math.max(pct, 0), 100);
  const dash = `${(clamp / 100) * circ} ${circ}`;
  return `
    <svg class="donut-ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
        stroke="${trackColor}" stroke-width="${stroke}" class="donut-ring-track"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none"
        stroke="${fillColor}" stroke-width="${stroke}"
        stroke-linecap="round"
        stroke-dasharray="${dash}"
        stroke-dashoffset="0"
        transform="rotate(-90 ${cx} ${cy})"
        class="donut-ring-slice">
        <title>${clamp.toFixed(1)}%</title>
      </circle>
    </svg>`;
}

function renderDonutRingsSaved(combined, selectedScenarios) {
  if (!selectedScenarios.length) return `<div class="dash-empty">No data.</div>`;
  const SIZE = 160, STROKE = 22;
  const cards = selectedScenarios.map((s, i) => {
    const a1c4 = getCombinedValue(combined, s.id, "A1-C4");
    const d = getCombinedValue(combined, s.id, "D");
    const net = sumValues([a1c4 !== null ? String(a1c4) : null, d !== null ? String(d) : null]);
    const ac = DONUT_ACCENT[i] || DONUT_ACCENT[0];
    let savedPct = 0;
    if (a1c4 !== null && net !== null && a1c4 !== 0) {
      const remaining = Math.abs(net / a1c4) * 100;
      savedPct = Math.max(0, 100 - remaining);
    }
    const svg = buildDonutRingSvg(savedPct, ac.fill, ac.track, SIZE, STROKE);
    return `
      <div class="donut-ring-card">
        <div class="donut-ring-label">${escapeHtml(s.name)}</div>
        <div class="donut-ring-svg-wrap">
          ${svg}
          <div class="donut-ring-centre">
            <span class="donut-ring-centre-pct" style="color:${ac.fill}">${savedPct.toFixed(1)}%</span>
            <span class="donut-ring-centre-sub">SAVED</span>
          </div>
        </div>
        <div class="donut-ring-legend">
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:${ac.fill}"></span>
            <span class="donut-ring-legend-name" data-i18n="impact.net_carbon">Net Carbon</span>
            <span class="donut-ring-legend-val">${formatMetric(net)}</span>
          </div>
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:${ac.fill};opacity:0.3;border:1px solid ${ac.fill}"></span>
            <span class="donut-ring-legend-name" data-i18n="impact.a1c4_base">A1-C4 base</span>
            <span class="donut-ring-legend-val">${formatMetric(a1c4)}</span>
          </div>
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:#23B9D6"></span>
            <span class="donut-ring-legend-name" data-i18n="impact.module_d">Module D</span>
            <span class="donut-ring-legend-val">${formatMetric(d)}</span>
          </div>
        </div>
      </div>`;
  }).join("");
  return `
    <div class="donut-ring-row">${cards}</div>
    <div class="donut-ring-note">
      Ring shows % of A1-C4 burden avoided by Module D (higher = better scenario).
      Net Carbon = A1-C4 + D · Values in kg CO₂eq / m².
    </div>`;
}

const MOD_PIE_COLOURS = {
  "A1-A3": "#E40428", "A4": "#AE0C1E", "A5": "#7A0815",
  "C1": "#044459", "C2": "#0A6680", "C3": "#1A8FA8", "C4": "#23B9D6"
};

const MOD_PIE_LABELS = {
  "A1-A3": "Product stage", "A4": "Transport", "A5": "Installation",
  "C1": "Deconstruction", "C2": "Transport (EoL)", "C3": "Waste processing", "C4": "Disposal"
};

const MOD_PIE_KEYS = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4"];

function buildPieLegend() {
  const items = [
    { key: "A1-A3", label: "Product stage", labelKey: "impact.stage.a1a3", stdKey: "standards.a1a3" },
    { key: "A4", label: "Transport to site", labelKey: "impact.stage.a4", stdKey: "standards.a4" },
    { key: "A5", label: "Installation", labelKey: "impact.stage.a5", stdKey: "standards.a5" },
    { key: "C1", label: "Deconstruction", stdKey: "standards.c1" },
    { key: "C2", label: "Transport (EoL)", labelKey: "impact.stage.c2_eol", stdKey: "standards.c2" },
    { key: "C3", label: "Waste processing", labelKey: "impact.stage.c3", stdKey: "standards.c3" },
    { key: "C4", label: "Disposal", labelKey: "impact.stage.c4", stdKey: "standards.c4" }
  ];
  return `
    <div class="pie-legend">
      <div class="pie-legend-title">Lifecycle Stages</div>
      <div class="pie-legend-grid">
        ${items.map(item => `
          <div class="pie-legend-item">
            <span class="pie-legend-swatch" style="background:${MOD_PIE_COLOURS[item.key]}"></span>
            <div class="pie-legend-text">
              <span class="pie-legend-code"${item.stdKey ? ` data-i18n="${item.stdKey}"` : ""}>${item.key}</span>
              <span class="pie-legend-label"${item.labelKey ? ` data-i18n="${item.labelKey}"` : ""}>${item.label}</span>
            </div>
          </div>`).join("")}
      </div>
    </div>`;
}

function buildExplodingPie(rawVals, total, a1c4Val, cardId) {
  const SIZE = 220;
  const STROKE = 38;
  const GAP = 2.5;
  const EXPLODE = 10;
  const r = (SIZE - STROKE) / 2;
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const ir = r - STROKE;
  const gapRad = (GAP * Math.PI) / 180;
  const numSlices = MOD_PIE_KEYS.filter(k => rawVals[k] > 0).length;
  const totalGapRad = gapRad * numSlices;
  let angle = -Math.PI / 2;

  const slices = MOD_PIE_KEYS.map(key => {
    const val = rawVals[key] || 0;
    if (val === 0) return null;
    const frac = val / total;
    const sweep = Math.max(frac * (2 * Math.PI - totalGapRad), 0.01);
    const startA = angle + gapRad / 2;
    const endA = startA + sweep;
    angle = endA + gapRad / 2;
    const midAngle = startA + sweep / 2;
    const pct = (frac * 100).toFixed(1);
    const x1o = cx + r * Math.cos(startA);
    const y1o = cy + r * Math.sin(startA);
    const x2o = cx + r * Math.cos(endA);
    const y2o = cy + r * Math.sin(endA);
    const x1i = cx + ir * Math.cos(endA);
    const y1i = cy + ir * Math.sin(endA);
    const x2i = cx + ir * Math.cos(startA);
    const y2i = cy + ir * Math.sin(startA);
    const large = sweep > Math.PI ? 1 : 0;
    const path = `M ${x1o} ${y1o} A ${r} ${r} 0 ${large} 1 ${x2o} ${y2o} L ${x1i} ${y1i} A ${ir} ${ir} 0 ${large} 0 ${x2i} ${y2i} Z`;
    const dx = Math.cos(midAngle) * EXPLODE;
    const dy = Math.sin(midAngle) * EXPLODE;
    const tipR = r + EXPLODE + 18;
    const tipX = cx + tipR * Math.cos(midAngle);
    const tipY = cy + tipR * Math.sin(midAngle);
    return { key, pct, path, midAngle, dx, dy, tipX, tipY, colour: MOD_PIE_COLOURS[key] };
  }).filter(Boolean);

  const sliceSvg = slices.map(sl => `
      <g class="xpie-slice-g"
         data-card="${cardId}" data-key="${sl.key}" data-pct="${sl.pct}"
         data-label="${escapeHtml(MOD_PIE_LABELS[sl.key])}"
         data-dx="${sl.dx.toFixed(2)}" data-dy="${sl.dy.toFixed(2)}"
         data-tipx="${sl.tipX.toFixed(1)}" data-tipy="${sl.tipY.toFixed(1)}"
         style="cursor:pointer;">
        <path d="${sl.path}" fill="transparent" stroke="transparent"
              stroke-width="${EXPLODE * 2 + 12}" stroke-linejoin="round"
              class="xpie-hover-zone" pointer-events="all"/>
        <path d="${sl.path}" fill="${sl.colour}" class="xpie-path" opacity="0.93" pointer-events="none"/>
      </g>`).join("");

  const tooltipSvg = `
    <g id="${cardId}-tip" style="display:none;" pointer-events="none">
      <rect id="${cardId}-tip-bg" x="0" y="0" width="60" height="22"
        rx="11" fill="rgba(22,28,50,0.92)" class="xpie-tip-bg"/>
      <text id="${cardId}-tip-txt" x="30" y="15"
        text-anchor="middle" font-size="11" font-weight="800"
        fill="#ffffff" class="xpie-tip-txt"></text>
    </g>`;

  return `
    <svg class="xpie-svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" overflow="visible">
      <defs>
        <filter id="${cardId}-sh">
          <feDropShadow dx="0" dy="3" stdDeviation="6" flood-color="rgba(0,0,0,0.2)"/>
        </filter>
      </defs>
      <g filter="url(#${cardId}-sh)">${sliceSvg}</g>
      ${tooltipSvg}
      <text id="${cardId}-cval" x="${cx}" y="${cy - 7}" text-anchor="middle" font-size="13" font-weight="800" fill="#ffffff">${formatMetric(a1c4Val)}</text>
      <text id="${cardId}-csub" x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="7.5" font-weight="600" fill="rgba(255,255,255,0.55)">kg CO₂eq/m²</text>
      <text id="${cardId}-hmod" x="${cx}" y="${cy - 9}" text-anchor="middle" font-size="8" font-weight="700" fill="rgba(255,255,255,0.55)" style="display:none;"></text>
      <text id="${cardId}-hpct" x="${cx}" y="${cy + 10}" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff" style="display:none;"></text>
    </svg>`;
}

function renderModulePieCharts(combined, selectedScenarios) {
  if (!selectedScenarios.length) return `<div class="dash-empty">No data.</div>`;
  const cards = selectedScenarios.map((s, sIdx) => {
    const rawVals = {};
    MOD_PIE_KEYS.forEach(key => {
      const raw = getCombinedValue(combined, s.id, key);
      rawVals[key] = raw !== null ? Math.abs(raw) : 0;
    });
    const total = Object.values(rawVals).reduce((a, b) => a + b, 0);
    const a1c4Val = getCombinedValue(combined, s.id, "A1-C4");
    const cardId = `xpie-${sIdx}-${Math.random().toString(36).slice(2, 7)}`;
    if (total === 0) return `
      <div class="xpie-card">
        <div class="xpie-scenario">${escapeHtml(s.name)}</div>
        <div class="dash-empty" style="min-height:80px">No data</div>
      </div>`;
    return `
      <div class="xpie-card">
        <div class="xpie-scenario">${escapeHtml(s.name)}</div>
        <div class="xpie-svg-wrap">${buildExplodingPie(rawVals, total, a1c4Val, cardId)}</div>
      </div>`;
  }).join("");
  return `
    ${buildPieLegend()}
    <div class="xpie-row">${cards}</div>
    <div class="mod-pie-note">Each pie = A1-C4 lifecycle total (100%). Module D excluded. Hover a slice for details.</div>`;
}

function _bindExplodingPie(container) {
  container.querySelectorAll(".xpie-slice-g").forEach(g => {
    const cardId = g.dataset.card;
    const key = g.dataset.key;
    const pct = g.dataset.pct;
    const label = g.dataset.label;
    const dx = parseFloat(g.dataset.dx);
    const dy = parseFloat(g.dataset.dy);
    const tipX = parseFloat(g.dataset.tipx);
    const tipY = parseFloat(g.dataset.tipy);
    const colour = MOD_PIE_COLOURS[key] || "#c0001a";
    const cval = document.getElementById(`${cardId}-cval`);
    const csub = document.getElementById(`${cardId}-csub`);
    const hmod = document.getElementById(`${cardId}-hmod`);
    const hpct = document.getElementById(`${cardId}-hpct`);
    const tipG = document.getElementById(`${cardId}-tip`);
    const tipBg = document.getElementById(`${cardId}-tip-bg`);
    const tipTxt = document.getElementById(`${cardId}-tip-txt`);

    const enter = () => {
      const visiblePath = g.querySelector(".xpie-path");
      if (visiblePath) {
        visiblePath.style.transform = `translate(${dx}px,${dy}px)`;
        visiblePath.style.filter = `brightness(1.15) drop-shadow(0 4px 12px rgba(0,0,0,0.32))`;
        visiblePath.style.opacity = "1";
      }
      container.querySelectorAll(`.xpie-slice-g[data-card="${cardId}"]`).forEach(other => {
        if (other !== g) {
          const otherPath = other.querySelector(".xpie-path");
          if (otherPath) otherPath.style.opacity = "0.22";
        }
      });
      if (cval) cval.style.display = "none";
      if (csub) csub.style.display = "none";
      if (hmod) { hmod.textContent = label; hmod.style.display = "block"; }
      if (hpct) {
        hpct.textContent = pct + "%";
        hpct.setAttribute("fill", colour);
        hpct.style.display = "block";
      }
      if (tipG && tipBg && tipTxt) {
        const text = pct + "%";
        const tW = Math.max(text.length * 8 + 16, 44);
        const tH = 22;
        const tx = Math.min(Math.max(tipX - tW / 2, 2), 218 - tW);
        const ty = Math.min(Math.max(tipY - tH / 2, 2), 218 - tH);
        tipBg.setAttribute("x", tx);
        tipBg.setAttribute("y", ty);
        tipBg.setAttribute("width", tW);
        tipBg.setAttribute("height", tH);
        tipBg.setAttribute("fill", colour);
        tipTxt.setAttribute("x", tx + tW / 2);
        tipTxt.setAttribute("y", ty + tH - 6);
        tipTxt.textContent = text;
        tipG.style.display = "block";
      }
    };

    const leave = () => {
      const visiblePath = g.querySelector(".xpie-path");
      if (visiblePath) {
        visiblePath.style.transform = "";
        visiblePath.style.filter = "";
        visiblePath.style.opacity = "0.93";
      }
      container.querySelectorAll(`.xpie-slice-g[data-card="${cardId}"]`).forEach(other => {
        if (other !== g) {
          const otherPath = other.querySelector(".xpie-path");
          if (otherPath) otherPath.style.opacity = "0.93";
        }
      });
      if (cval) cval.style.display = "block";
      if (csub) csub.style.display = "block";
      if (hmod) hmod.style.display = "none";
      if (hpct) hpct.style.display = "none";
      if (tipG) tipG.style.display = "none";
    };

    g.addEventListener("mouseenter", enter);
    g.addEventListener("mouseleave", leave);
    g.addEventListener("touchstart", e => { e.preventDefault(); enter(); }, { passive: false });
    g.addEventListener("touchend", () => setTimeout(leave, 1400));
  });
}

function buildModuleChartGroups(combined, selectedScenarios) {
  const groups = [];
  groups.push({
    key: "A1-A3", label: "A1-A3", sub: "Product stage", tone: "production",
    labelKey: "standards.a1a3", subKey: "impact.stage.a1a3",
    bars: selectedScenarios.map((s, i) => ({ label: s.name, value: getCombinedValue(combined, s.id, "A1-A3"), seriesIndex: i })).filter(b => b.value !== null)
  });
  groups.push({
    key: "A4", label: "A4", sub: "Transport to site", tone: "construction",
    labelKey: "standards.a4", subKey: "impact.stage.a4",
    bars: selectedScenarios.map((s, i) => ({ label: s.name, value: getCombinedValue(combined, s.id, "A4"), seriesIndex: i })).filter(b => b.value !== null)
  });
  groups.push({
    key: "A5", label: "A5", sub: "Installation", tone: "construction",
    labelKey: "standards.a5", subKey: "impact.stage.a5",
    bars: selectedScenarios.map((s, i) => ({ label: s.name, value: getCombinedValue(combined, s.id, "A5"), seriesIndex: i })).filter(b => b.value !== null)
  });
  const eolMap = { C1: "Deconstruction", C2: "Transport", C3: "Waste processing", C4: "Disposal" };
  const eolSubKey = { C2: "impact.stage.c2", C3: "impact.stage.c3", C4: "impact.stage.c4" };
  const eolStdKey = { C1: "standards.c1", C2: "standards.c2", C3: "standards.c3", C4: "standards.c4" };
  ["C1", "C2", "C3", "C4"].forEach(base => {
    groups.push({
      key: base, label: base, sub: eolMap[base], tone: "endlife",
      labelKey: eolStdKey[base], subKey: eolSubKey[base],
      bars: selectedScenarios.map((s, i) => ({ label: s.name, value: getCombinedValue(combined, s.id, base), seriesIndex: i })).filter(b => b.value !== null)
    });
  });
  groups.push({
    key: "D", label: "D", sub: "Benefits beyond", tone: "benefits",
    labelKey: "standards.d", subKey: "impact.benefit_d_short",
    bars: selectedScenarios.map((s, i) => ({ label: s.name, value: getCombinedValue(combined, s.id, "D"), seriesIndex: i })).filter(b => b.value !== null)
  });
  return groups.filter(g => g.bars.length > 0);
}

// getChartScale now comes from platform/services/chart.js,
// exposed as window.getChartScale by index.html's module block.

function createModuleChartGroup(group, scale, groupIndex, formatDisplay) {
  const fmt = formatDisplay || formatMetric;
  return `
    <div class="module-chart-group tone-${group.tone}" style="--group-index:${groupIndex};">
      <div class="module-chart-bars" style="--zero-line-bottom:${scale.zeroBottom}%;">
        <div class="module-chart-zero-line"></div>
        ${group.bars.map((bar, barIndex) => createModuleChartBar(group, bar, scale, barIndex, fmt)).join("")}
      </div>
      <div class="module-chart-group-label">
        <span${group.labelKey ? ` data-i18n="${group.labelKey}"` : ""}>${group.label}</span>
        <span class="module-chart-group-sub"${group.subKey ? ` data-i18n="${group.subKey}"` : ""}>${group.sub}</span>
      </div>
    </div>`;
}

function createModuleChartBar(group, bar, scale, barIndex, formatDisplay) {
  const fmt = formatDisplay || formatMetric;
  const value = bar.value ?? 0;
  const minVisiblePct = 3;
  const positiveRaw = value > 0 && scale.maxPositive > 0 ? (Math.abs(value) / scale.maxPositive) * scale.positiveZone : 0;
  const negativeRaw = value < 0 && scale.maxNegative > 0 ? (Math.abs(value) / scale.maxNegative) * scale.negativeZone : 0;
  const positiveHeight = value > 0 ? Math.min(Math.max(positiveRaw, minVisiblePct), scale.positiveZone) : 0;
  const negativeHeight = value < 0 ? Math.min(Math.max(negativeRaw, minVisiblePct), scale.negativeZone) : 0;
  const barClass = `series-${bar.seriesIndex ?? 0}`;
  const positionStyle = value >= 0
    ? `height:${positiveHeight}%; bottom:calc(${scale.zeroBottom}% + 1px);`
    : `height:${negativeHeight}%; bottom:calc(${scale.zeroBottom}% - ${negativeHeight}% - 1px);`;
  const displayLabel = fmt(bar.value);
  return `
    <div class="module-chart-slot">
      <div class="module-chart-value-label ${value >= 0 ? "above" : "below"}">${displayLabel}</div>
      <div class="module-chart-tooltip ${value >= 0 ? "positive" : "negative"}">${displayLabel}</div>
      <div class="module-chart-bar ${value >= 0 ? "positive" : "negative"} ${barClass}"
        style="${positionStyle} --bar-index:${barIndex};"></div>
    </div>`;
}

// renderModuleChartLegend now comes from platform/services/chart.js,
// exposed as window.renderModuleChartLegend by index.html's module
// block.

// getLegendDotStyle now comes from platform/services/chart.js,
// exposed as window.getLegendDotStyle by index.html's module block.

function renderMainBarChart(ctx, combined, selectedScenarios) {
  const chart = ctx.dom.mainBarChart;
  if (!chart) return;
  if (!combined) {
    chart.className = "module-bar-chart empty-grid";
    chart.innerHTML = `<div class="dash-empty" data-i18n="boden.empty.no_graph_data">No graph data available.</div>`;
    applyL10n(chart);
    return;
  }

  function formatDisplay(v) {
    if (v === null) return "-";
    if (ctx.state.chartDisplayMode === "percent") return v.toFixed(1) + "%";
    return formatMetric(v);
  }

  const dispToggle = `
    <div class="chart-disp-toggle">
      <button class="chart-disp-btn ${ctx.state.chartDisplayMode === "values" ? "active" : ""}" data-disp="values">Values</button>
      <button class="chart-disp-btn ${ctx.state.chartDisplayMode === "percent" ? "active" : ""}" data-disp="percent">%</button>
    </div>`;

  if (ctx.state.chartView === "modules") {
    const allGroups = buildModuleChartGroups(combined, selectedScenarios);
    const modPills = allGroups.map(g => `
      <button class="chart-mod-btn ${!ctx.state.activeModules || ctx.state.activeModules.has(g.key) ? "active" : ""}"
        data-mod-key="${g.key}" title="${g.sub}">
        ${g.label}
      </button>`).join("");

    if (ctx.state.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row">
          <div></div>
          ${dispToggle}
        </div>
        ${renderModulePieCharts(combined, selectedScenarios)}`;
      applyL10n(chart);
      _bindExplodingPie(chart);
      return;
    }

    let groups = allGroups;
    if (ctx.state.activeModules) groups = groups.filter(g => ctx.state.activeModules.has(g.key));
    if (!groups.length) {
      chart.className = "module-bar-chart empty-grid";
      chart.innerHTML = `<div class="dash-empty" data-i18n="boden.empty.no_graph_data">No graph data available.</div>`;
      applyL10n(chart);
      return;
    }
    const scale = getChartScale(groups);
    chart.className = "module-bar-chart";
    chart.innerHTML = `
      <div class="chart-controls-row">
        <div class="chart-mod-selector">${modPills}</div>
        ${dispToggle}
      </div>
      ${renderModuleChartLegend(selectedScenarios)}
      <div class="module-chart-canvas">
        <div class="module-chart-plot">
          ${groups.map((g, i) => createModuleChartGroup(g, scale, i, formatDisplay)).join("")}
        </div>
        <div class="module-chart-note">Click module buttons above to filter. Graph reflects expanded/collapsed tiles.</div>
      </div>`;
  } else if (ctx.state.chartView === "a1c4") {
    if (ctx.state.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row">
          <div></div>
          ${dispToggle}
        </div>
        ${renderModuleChartLegend(selectedScenarios)}
        ${renderDonutRingsSaved(combined, selectedScenarios)}`;
    } else {
      const a1c4Group = {
        key: "A1-C4", label: "A1-C4", sub: "Total", tone: "total",
        labelKey: "standards.a1c4", subKey: "impact.total",
        bars: selectedScenarios.map((s, i) => ({ label: s.name, seriesIndex: i, value: getCombinedValue(combined, s.id, "A1-C4") })).filter(b => b.value !== null)
      };
      const dGroup = {
        key: "D", label: "D", sub: "Benefit (Module D)", tone: "benefits",
        labelKey: "standards.d", subKey: "impact.benefit_module_d",
        bars: selectedScenarios.map((s, i) => ({ label: s.name, seriesIndex: i, value: getCombinedValue(combined, s.id, "D") })).filter(b => b.value !== null)
      };
      const netGroup = {
        key: "Net", label: "Net Carbon", sub: "A1-C4 + D", tone: "total",
        labelKey: "impact.net_carbon", subKey: "impact.a1c4_plus_d",
        bars: selectedScenarios.map((s, i) => {
          const net = getCombinedValue(combined, s.id, "netCarbon");
          return { label: s.name, seriesIndex: i, value: net };
        }).filter(b => b.value !== null)
      };
      const groups = [a1c4Group, dGroup, netGroup].filter(g => g.bars.length > 0);
      const scale = getChartScale(groups);
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row">
          <div></div>
          ${dispToggle}
        </div>
        ${renderModuleChartLegend(selectedScenarios)}
        <div class="module-chart-canvas">
          <div class="module-chart-plot chart-plot-wide">
            ${groups.map((g, i) => createModuleChartGroup(g, scale, i, formatDisplay)).join("")}
          </div>
          <div class="module-chart-note" data-i18n="impact.chart_note">A1-C4 total · Module D benefit · Net Carbon (A1-C4 + D) per scenario.</div>
        </div>`;
    }
  }
  applyL10n(chart);
}

/* ────────────────────────────────────────────────────────────────────
   CHART / TOGGLE-TILE CONTROL EVENTS (delegated, document-level —
   identical interaction model to Boden, no competitor branches needed)
   ──────────────────────────────────────────────────────────────────── */

/** Both panels share the same chart-control button classes
 *  (.chart-view-btn / .chart-disp-btn / .chart-mod-btn), so a single
 *  delegated listener handles both — it just resolves which context owns
 *  the clicked button (by DOM ancestry) instead of assuming Lindner. */
function buildLindnerRenderContext() {
  const product = findSelectedFloorProduct();
  if (!product) return null;
  const scenarios = getAvailableFloorScenarios(product);
  const selected = scenarios.filter(s => state.selectedScenarios.includes(s.id));
  const combined = buildCombinedByScenario(scenarios);
  return { ctx: LINDNER_CTX, combined, selected };
}

function buildCompetitorRenderContext() {
  const record = findSelectedCompetitorFloorRecord();
  if (!record) return null;
  const scenarios = getAvailableCompetitorFloorScenarios(record);
  const selected = scenarios.filter(s => cmpState.selectedScenarios.includes(s.id));
  const combined = buildCombinedCompetitorByScenario(scenarios);
  return { ctx: COMPETITOR_CTX, combined, selected };
}

function currentRenderContext(scopeEl) {
  const inCompetitorPanel = Boolean(scopeEl && scopeEl.closest("#competitorPanel"));
  return inCompetitorPanel ? buildCompetitorRenderContext() : buildLindnerRenderContext();
}

function bindChartControlEvents() {
  document.addEventListener("click", (e) => {
    const viewBtn = e.target.closest(".chart-view-btn");
    if (viewBtn) {
      const targetState = viewBtn.closest("#competitorPanel") ? cmpState : state;
      const view = viewBtn.dataset.view;
      if (view && view !== targetState.chartView && (view === "modules" || view === "a1c4")) {
        targetState.chartView = view;
        targetState.activeModules = null;
        const scope = viewBtn.closest("#competitorPanel") || document;
        scope.querySelectorAll(".chart-view-btn").forEach(b => b.classList.toggle("active", b.dataset.view === view));
        const result = currentRenderContext(viewBtn);
        if (result) renderMainBarChart(result.ctx, result.combined, result.selected);
      }
      return;
    }
    const dispBtn = e.target.closest(".chart-disp-btn");
    if (dispBtn) {
      const targetState = dispBtn.closest("#competitorPanel") ? cmpState : state;
      const mode = dispBtn.dataset.disp;
      if (mode && mode !== targetState.chartDisplayMode) {
        targetState.chartDisplayMode = mode;
        const scope = dispBtn.closest(".module-bar-chart") || document;
        scope.querySelectorAll(".chart-disp-btn").forEach(b => b.classList.toggle("active", b.dataset.disp === mode));
        const result = currentRenderContext(dispBtn);
        if (result) renderMainBarChart(result.ctx, result.combined, result.selected);
      }
      return;
    }
    const modBtn = e.target.closest(".chart-mod-btn");
    if (modBtn) {
      const targetState = modBtn.closest("#competitorPanel") ? cmpState : state;
      const key = modBtn.dataset.modKey;
      if (!key) return;
      const scope = modBtn.closest(".module-bar-chart") || document;
      if (!targetState.activeModules) {
        const allKeys = [...scope.querySelectorAll(".chart-mod-btn")].map(b => b.dataset.modKey);
        targetState.activeModules = new Set(allKeys);
      }
      if (targetState.activeModules.has(key)) {
        if (targetState.activeModules.size > 1) targetState.activeModules.delete(key);
      } else {
        targetState.activeModules.add(key);
      }
      scope.querySelectorAll(".chart-mod-btn").forEach(b =>
        b.classList.toggle("active", !targetState.activeModules || targetState.activeModules.has(b.dataset.modKey))
      );
      const result = currentRenderContext(modBtn);
      if (result) renderMainBarChart(result.ctx, result.combined, result.selected);
    }
  });

  document.addEventListener("click", e => {
    if (e.target.classList.contains("info-popup-overlay")) closeInfoPopup();
    if (e.target.closest(".info-popup-close")) closeInfoPopup();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closeInfoPopup();
  });
}

/* ────────────────────────────────────────────────────────────────────
   INFO POPUP — identical to Boden's
   ──────────────────────────────────────────────────────────────────── */

function tKey(key, fallback) {
  const r = (typeof window !== "undefined") && window.L10n;
  return (r && r.has(key)) ? r.t(key) : fallback;
}

function openInfoPopup(title, badge, badgeClass, body) {
  let overlay = document.getElementById("infoPopupOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "infoPopupOverlay";
    overlay.className = "info-popup-overlay";
    overlay.innerHTML = `
      <div class="info-popup-card" role="dialog" aria-modal="true">
        <div class="info-popup-head">
          <div class="info-popup-title-row">
            <span class="info-popup-badge ${badgeClass}">${badge}</span>
            <h3 class="info-popup-title">${title}</h3>
          </div>
          <button class="info-popup-close" aria-label="Close" data-i18n-attr="aria-label:boden.info.close">×</button>
        </div>
        <div class="info-popup-body">${body}</div>
      </div>`;
    document.body.appendChild(overlay);
  } else {
    overlay.querySelector(".info-popup-badge").className = `info-popup-badge ${badgeClass}`;
    overlay.querySelector(".info-popup-badge").textContent = badge;
    overlay.querySelector(".info-popup-title").textContent = title;
    overlay.querySelector(".info-popup-body").innerHTML = body;
  }
  applyL10n(overlay);
  requestAnimationFrame(() => overlay.classList.add("open"));
}

function closeInfoPopup() {
  const overlay = document.getElementById("infoPopupOverlay");
  if (!overlay) return;
  overlay.classList.remove("open");
}

// Matched by position, not scenario_name - scenario_name is the one
// column scenario_info_<lang>.csv translates (e.g. "Reuse" vs
// "Wiederverwendung" for the same scenario), so it can never be a safe
// lookup key across languages. position is the identity products.csv
// actually establishes (Scenario 1/Scenario 2 columns) - same fix and
// same reasoning as clean-room/script.js's getScenarioInfoRow.
function getScenarioInfo(rows, productType, position) {
  const row = rows.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    String(field(r, "position")) === String(position)
  );
  return row ? field(row, "description") : null;
}

function getModuleInfo(rows, productType, module, scenarioIndex) {
  const row = rows.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === cleanKeyText(module)
  );
  if (!row) return null;
  const scenarioKey = `description_s${scenarioIndex}`;
  const scenarioDesc = field(row, scenarioKey);
  if (scenarioDesc && scenarioDesc.trim()) return scenarioDesc;
  return field(row, "description_general") || null;
}

function getModuleSubInfo(rows, productType, module) {
  if (cleanKeyText(module) !== "a1-a3") return null;
  const row = rows.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === "a1-a3"
  );
  if (!row) return null;
  const a1 = field(row, "description_a1") || "";
  const a2 = field(row, "description_a2") || "";
  const a3 = field(row, "description_a3") || "";
  if (!a1 && !a2 && !a3) return null;
  return { a1, a2, a3 };
}

/* ────────────────────────────────────────────────────────────────────
   THEME TOGGLE — identical to Boden's ('lindner-theme' localStorage key)
   ──────────────────────────────────────────────────────────────────── */

function initTheme() {
  applyTheme("dark");
}

function toggleTheme() {
  const nextTheme = state.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  localStorage.setItem("lindner-theme", nextTheme);
}

function applyTheme(theme) {
  state.theme = theme;
  document.body.dataset.theme = theme;
  if (dom.themeLabel) dom.themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
}

/* ────────────────────────────────────────────────────────────────────
   PDF EXPORT — one combined report via the unchanged shared engine
   ──────────────────────────────────────────────────────────────────── */

async function exportPdf() {
  if (!window.LindnerPDF) {
    alert("PDF engine not loaded. Check that pdf-engine scripts are included in index.html.");
    return;
  }
  const product = findSelectedFloorProduct();
  if (!product) return;
  const epdRecord = findEpdRecord(field(product, "producttype"), field(product, "productvariant"));
  const scenarios = getAvailableFloorScenarios(product);
  const selected = scenarios.filter((s) => state.selectedScenarios.includes(s.id));
  const combined = buildCombinedByScenario(scenarios);

  const pedestalRecord = findSelectedPedestalRecord();
  const today = window.LindnerPDF.utils.reportDate();
  const prodType = field(product, "producttype");
  const prodVar = field(product, "productvariant");
  const floorType = field(product, "floortype");
  const issueD = field(epdRecord, "issuedate") || field(epdRecord, "Issue date") || "--";
  const validD = field(epdRecord, "validto") || field(epdRecord, "Valid to") || "--";
  const pedestalLabel = state.includePedestal && pedestalRecord
    ? `Floor + Pedestal (${field(pedestalRecord, "Pedestal type")} ${field(pedestalRecord, "Variant")})`
    : "Floor only";

  const techItems = [
    ["Floor type", floorType || "--"],
    ["Product type", prodType || "--"],
    ["Declared unit", window.LindnerPDF.utils.withUnit(field(product, "declaredunit") || field(product, "declared unit"), "kg/m²")],
    ["System configuration", pedestalLabel]
  ];
  if (state.includePedestal && pedestalRecord) {
    techItems.push(["Pedestal type", field(pedestalRecord, "Pedestal type") || "--"]);
    techItems.push(["Pedestal variant", field(pedestalRecord, "Variant") || "--"]);
  }

  await window.LindnerPDF.export({
    today, issueD, validD,
    titleLine1: prodVar || prodType,
    titleLine2: "Raised Floor System",
    floorType,
    techItems,
    selected,
    impact: combined,
    getA1c4: (s) => getCombinedValue(combined, s.id, "A1-C4"),
    getD: (s) => getCombinedValue(combined, s.id, "D"),
    getModule: (col, s) => getCombinedValue(combined, s.id, col),
    // pdf-engine calls getFixed only for A1-A3/A4/A5 (scenario-invariant) — must
    // come from the Combination Engine's own output, never the raw product row
    // (which has no A1-A3/A4/A5 columns at all).
    getFixed: (col) => getCombinedValue(combined, selected[0]?.id, col),
    buildModGroups: () => buildModuleChartGroups(combined, selected),
    getScenarioDesc: (s) => getScenarioInfo(state.floor.scenarioInfo, prodType, s.id) || "",
    filename: `CarbonReport_RaisedFloorSystem_${(prodType || "system").replace(/\s+/g, "_")}_${today.replace(/\s/g, "")}.pdf`
  });
}

/* ────────────────────────────────────────────────────────────────────
   ARIA context (minimal — mirrors the shape boden/stutzen expose)
   ──────────────────────────────────────────────────────────────────── */

function buildRaisedFloorSystemAriaContext() {
  const product = findSelectedFloorProduct();
  if (!product) return { page: "raised-floor-system", userState: "No floor product selected yet." };
  const scenarios = getAvailableFloorScenarios(product);
  const selected = scenarios.filter((s) => state.selectedScenarios.includes(s.id));
  const combined = selected[0] ? getCombinedForScenario(selected[0].id) : null;
  const pedestal = state.includePedestal ? findSelectedPedestalRecord() : null;

  // systemRef keeps the two real components addressable separately, so ARIA
  // can report floor, pedestal and combined figures without conflating them
  // (see platform/services/compass-knowledge.js systemDetail()).
  const systemRef = {
    module: "raised-floor-system",
    floor: {
      family: field(product, "floortype"),
      type: field(product, "producttype"),
      variant: field(product, "productvariant")
    },
    pedestal: pedestal ? {
      family: field(pedestal, "classification"),
      type: field(pedestal, "Pedestal type"),
      variant: field(pedestal, "Variant")
    } : null
  };

  return {
    page: "raised-floor-system",
    systemRef,
    product: { producttype: field(product, "producttype"), productvariant: field(product, "productvariant") },
    pedestal: pedestal ? {
      classification: field(pedestal, "classification"),
      pedestalType: field(pedestal, "Pedestal type"),
      variant: field(pedestal, "Variant"),
      installationKitWeight: field(pedestal, "Wt of installation kit (kg)")
    } : null,
    includePedestal: state.includePedestal,
    combined
  };
}
// Reload the narrative CSVs before re-rendering - scenario_info_<lang>/
// module_info_<lang> are language-specific, so a re-render alone would keep
// showing the previous language's rows. The very first call also matters:
// loadData() runs at DOMContentLoaded while L10n boot is still resolving, so
// CO2Lang.activeLang() falls back to "de" there; wireDynamicReload() calls
// this hook once boot settles, which is what fetches the real language. Same
// contract as every other module's __<module>OnLangChange.
window.__rfsOnLangChange = async () => {
  await loadData();
  updatePedestalScenarioInfoVisibility();
  if (activeMode === "competitor") { if (findSelectedCompetitorFloorRecord()) renderCompetitorDashboard(); }
  else if (findSelectedFloorProduct()) renderDashboard();
};

/* ────────────────────────────────────────────────────────────────────
   INIT
   ──────────────────────────────────────────────────────────────────── */

function cacheDom() {
  [
    "floorTypeSelect", "productTypeSelect", "productVariantSelect", "selectionSummary",
    "classificationSelect", "pedestalSelect", "variantSelect", "pedestalSelectionSummary",
    "pedestalCascade", "pedestalAddonBody", "includePedestalToggle", "pedestalScenarioInfoBtn",
    "welcomePanel", "bottomSection",
    "epdDownloadBtn", "reportDownloadBtn", "exportPdfBtn",
    "themeToggle", "themeLabel",
    "productImage", "productImagePlaceholder", "selectedProductType", "selectedProductVariant",
    "issueDateValue", "validToValue", "pedestalMetaValue",
    "technicalGrid", "scenarioList", "scenarioPicker", "resultsLifecycleGrid", "mainBarChart"
  ].forEach((id) => { dom[id] = document.getElementById(id); });
  dom.mainLayout = document.getElementById("lindnerMainLayout");
}

function bindEvents() {
  dom.floorTypeSelect.addEventListener("change", onFloorTypeChange);
  dom.productTypeSelect.addEventListener("change", onProductTypeChange);
  dom.productVariantSelect.addEventListener("change", onProductVariantChange);
  dom.classificationSelect.addEventListener("change", onClassificationChange);
  dom.pedestalSelect.addEventListener("change", onPedestalChange);
  dom.variantSelect.addEventListener("change", onVariantChange);
  dom.includePedestalToggle.addEventListener("change", onIncludePedestalToggle);
  if (dom.pedestalScenarioInfoBtn) {
    dom.pedestalScenarioInfoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const desc = getScenarioInfo(state.pedestal.scenarioInfo, "ALL", 1);
      if (desc) openInfoPopup("Pedestal", "i", "info-badge-scenario", `<p>${desc}</p>`);
    });
  }
  dom.themeToggle.addEventListener("click", toggleTheme);
  dom.exportPdfBtn.addEventListener("click", () => {
    if (dom.exportPdfBtn.classList.contains("disabled")) return;
    if (activeMode === "competitor") exportCompetitorPdf();
    else exportPdf();
  });
  [dom.epdDownloadBtn, dom.reportDownloadBtn].forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("disabled")) event.preventDefault();
    });
  });
  bindChartControlEvents();
  bindCompetitorEvents();

  // Tool switcher: Competitor tab opens the competitor panel (data loads
  // lazily on first open), Lindner tab switches back. Same event pattern
  // as boden/script.js.
  const cmpTabBtn = document.getElementById("competitorTabBtn");
  if (cmpTabBtn) {
    cmpTabBtn.addEventListener("click", () => {
      const isOpen = cmpTabBtn.getAttribute("aria-pressed") === "true";
      toggleCompetitorPanel(!isOpen);
    });
  }
  const lindnerTab = document.querySelector(".tool-tab:not(#competitorTabBtn)");
  if (lindnerTab) {
    lindnerTab.addEventListener("click", () => toggleCompetitorPanel(false));
  }
}

/* ════════════════════════════════════════════════════════════════════
   COMPETITOR MODE — full implementation
   ────────────────────────────────────────────────────────────────────
   Cascade: Product Family -> Competitor -> Variant (floor), plus an
   optional pedestal add-on: Classification -> Competitor -> Variant.
   Same interaction pattern as the Lindner cascade above (reuses
   setOptions/uniqueSorted/field/getAvailableFloorScenarios rather than
   duplicating cascade logic), and the SAME rendering functions
   (renderProductOverview / renderTechnicalDetails / renderScenarios /
   renderResults / renderMainBarChart / every tile & chart builder) via
   COMPETITOR_CTX — only the data source differs, per requirement 3/9.

   FloorEngine, PedestalEngine, SYSTEM_COMPONENTS and combineImpacts are
   NOT touched here. combineImpacts() itself is pure (it takes an array
   of {id, values} and returns a combined object — it never reads
   SYSTEM_COMPONENTS or any Lindner-specific state), so
   COMPETITOR_SYSTEM_COMPONENTS below calls the exact same function.
   ════════════════════════════════════════════════════════════════════ */

function loadCompetitorData() {
  return Promise.all([
    fetchCsv("../competitor/floor_comparison_impacts.csv"),
    fetchCsv("../competitor/competitor_product.csv"),
    fetchCsv("../competitor/competitor_epd.csv"),
    fetchCsv("../competitor/competitor_pdf_map.csv")
  ]).then(([impacts, products, epds, pdfMap]) => {
    cmpState.impacts = impacts;
    cmpState.products = products;
    cmpState.epds = epds;
    cmpState.pdfMap = pdfMap;
  }).catch((error) => {
    console.error(error);
    if (cmpDom.selectionSummary) cmpDom.selectionSummary.textContent = "Unable to load competitor CSV files.";
  });
}

function populateCompetitorFamilies() {
  const families = uniqueSorted(
    cmpState.impacts
      .filter((r) => cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR))
      .map((r) => field(r, "product_family"))
  );
  setOptions(cmpDom.productFamilySelect, families, "Select product family", true);
  setOptions(cmpDom.competitorSelect, [], "Select competitor", false);
  setOptions(cmpDom.productVariantSelect, [], "Select product variant", false);
}

function populateCompetitorPedestalClassifications() {
  const classifications = uniqueSorted(
    cmpState.impacts
      .filter((r) => cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_PEDESTAL))
      .map((r) => field(r, "product_family"))
  );
  setOptions(cmpDom.classificationSelect, classifications, "Select classification", true);
  setOptions(cmpDom.pedestalCompetitorSelect, [], "Select competitor", false);
  setOptions(cmpDom.pedestalVariantSelect, [], "Select variant", false);
  updateCompetitorPedestalSummary();
}

function resetCompetitorExpansion() {
  cmpState.expandedProductStage = false;
  cmpState.expandedConstruction = false;
  cmpState.expandedEndOfLife = false;
  cmpState.expandedBenefits = false;
}

function updateCompetitorVisibility() {
  const ready = Boolean(findSelectedCompetitorFloorRecord());
  cmpDom.selectionSummary.classList.toggle("hidden-until-ready", !ready);
  cmpDom.mainLayout.classList.toggle("hidden-until-ready", !ready);
  if (cmpDom.bottomSection) cmpDom.bottomSection.classList.toggle("hidden-until-ready", !ready);
  if (cmpDom.welcomePanel) cmpDom.welcomePanel.classList.toggle("hidden-until-ready", ready);
}

function updateCompetitorSelectionSummary() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  if (!fam) { cmpDom.selectionSummary.textContent = "Choose a product family to begin."; return; }
  if (!comp) { cmpDom.selectionSummary.textContent = `Product family selected: ${fam}. Choose a competitor next.`; return; }
  if (!variant) { cmpDom.selectionSummary.textContent = `Product family: ${fam} · Competitor: ${comp}. Choose a variant next.`; return; }
  cmpDom.selectionSummary.textContent = `Loaded configuration: ${fam} · ${comp} · ${variant}`;
}

function onCmpFamilyChange() {
  const fam = cmpDom.productFamilySelect.value;
  setOptions(cmpDom.competitorSelect, [], "Select competitor", false);
  setOptions(cmpDom.productVariantSelect, [], "Select product variant", false);
  cmpState.selectedScenarios = [];
  resetCompetitorExpansion();
  updateCompetitorVisibility();
  updateCompetitorSelectionSummary();
  if (!fam) {
    renderEmptyState(COMPETITOR_CTX, "Choose a product family, competitor and variant to load the comparison.");
    return;
  }
  const competitors = uniqueSorted(
    cmpState.impacts
      .filter((r) => cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) && cleanKeyText(field(r, "product_family")) === cleanKeyText(fam))
      .map((r) => field(r, "producttype_comparable"))
  );
  setOptions(cmpDom.competitorSelect, competitors, "Select competitor", true);
  renderEmptyState(COMPETITOR_CTX, "Product family selected. Choose a competitor and variant.");
}

function onCmpCompetitorChange() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  setOptions(cmpDom.productVariantSelect, [], "Select product variant", false);
  cmpState.selectedScenarios = [];
  resetCompetitorExpansion();
  updateCompetitorVisibility();
  updateCompetitorSelectionSummary();
  if (!comp) {
    renderEmptyState(COMPETITOR_CTX, "Choose a competitor and variant to continue.");
    return;
  }
  const variants = uniqueSorted(
    cmpState.impacts
      .filter((r) =>
        cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) &&
        cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
        cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp))
      .map((r) => field(r, "productvariant_comparable"))
  );
  setOptions(cmpDom.productVariantSelect, variants, "Select product variant", true);
  renderEmptyState(COMPETITOR_CTX, "Competitor selected. Choose a variant.");
}

function onCmpVariantChange() {
  updateCompetitorSelectionSummary();
  updateCompetitorVisibility();
  if (!cmpDom.productVariantSelect.value) {
    renderEmptyState(COMPETITOR_CTX, "Choose a variant to continue.");
    return;
  }
  const record = findSelectedCompetitorFloorRecord();
  if (!record) {
    renderEmptyState(COMPETITOR_CTX, "No matching competitor record was found for the selected combination.");
    return;
  }
  resetCompetitorExpansion();
  cmpState.selectedScenarios = getAvailableCompetitorFloorScenarios(record).map((s) => s.id);
  renderCompetitorDashboard();
}

function findSelectedCompetitorFloorRecord() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  if (!fam || !comp || !variant) return null;
  return cmpState.impacts.find((r) =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );
}

function findSelectedCompetitorProductRecord() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  if (!fam || !comp || !variant) return null;
  return cmpState.products.find((r) =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );
}

function findSelectedCompetitorEpdRecord() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  if (!fam || !comp) return null;
  return cmpState.epds.find((r) =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(comp)
  );
}

function findSelectedCompetitorPdfRecord() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  if (!fam || !comp || !variant) return null;
  return cmpState.pdfMap.find((r) =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_FLOOR) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );
}

// The competitor impacts CSV uses the identical "Scenario 1/2/3" column
// convention as boden/product.csv, so the existing Lindner scenario
// detector is genuinely reusable — no separate implementation needed.
function getAvailableCompetitorFloorScenarios(record) {
  return getAvailableFloorScenarios(record);
}

/* ── Competitor pedestal add-on — same optional-system philosophy as the
   Lindner side: one toggle, collapsed by default, no floor/pedestal
   pairing constraint needed here (there is only one floor family). ── */

function onCmpClassificationChange() {
  const classification = cmpDom.classificationSelect.value;
  setOptions(cmpDom.pedestalCompetitorSelect, [], "Select competitor", false);
  setOptions(cmpDom.pedestalVariantSelect, [], "Select variant", false);
  updateCompetitorPedestalSummary();
  if (!classification) { renderCompetitorDashboard(); return; }
  const competitors = uniqueSorted(
    cmpState.impacts
      .filter((r) => cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_PEDESTAL) && cleanKeyText(field(r, "product_family")) === cleanKeyText(classification))
      .map((r) => field(r, "producttype_comparable"))
  );
  setOptions(cmpDom.pedestalCompetitorSelect, competitors, "Select competitor", true);
  updateCompetitorPedestalSummary();
  renderCompetitorDashboard();
}

function onCmpPedestalCompetitorChange() {
  const classification = cmpDom.classificationSelect.value;
  const comp = cmpDom.pedestalCompetitorSelect.value;
  setOptions(cmpDom.pedestalVariantSelect, [], "Select variant", false);
  if (!classification || !comp) {
    updateCompetitorPedestalSummary();
    renderCompetitorDashboard();
    return;
  }
  const variants = uniqueSorted(
    cmpState.impacts
      .filter((r) =>
        cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_PEDESTAL) &&
        cleanKeyText(field(r, "product_family")) === cleanKeyText(classification) &&
        cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp))
      .map((r) => field(r, "productvariant_comparable"))
  );
  setOptions(cmpDom.pedestalVariantSelect, variants, "Select variant", true);
  updateCompetitorPedestalSummary();
  renderCompetitorDashboard();
}

function onCmpPedestalVariantChange() {
  updateCompetitorPedestalSummary();
  renderCompetitorDashboard();
}

function findSelectedCompetitorPedestalRecord() {
  const classification = cmpDom.classificationSelect.value;
  const comp = cmpDom.pedestalCompetitorSelect.value;
  const variant = cmpDom.pedestalVariantSelect.value;
  if (!classification || !comp || !variant) return null;
  return cmpState.impacts.find((r) =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION_PEDESTAL) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(classification) &&
    cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );
}

function onCmpIncludePedestalToggle() {
  cmpState.includePedestal = cmpDom.includePedestalToggle.checked;
  cmpDom.pedestalAddonBody.classList.toggle("is-open", cmpState.includePedestal);
  renderCompetitorDashboard();
}

function updateCompetitorPedestalSummary() {
  if (!cmpState.includePedestal) {
    cmpDom.pedestalSelectionSummary.textContent = "Pedestals excluded from this result.";
    return;
  }
  const record = findSelectedCompetitorPedestalRecord();
  cmpDom.pedestalSelectionSummary.textContent = record
    ? `${field(record, "product_family")} → ${field(record, "producttype_comparable")} – ${field(record, "productvariant_comparable")}`
    : cmpDom.classificationSelect.value
      ? "Choose a competitor and variant to continue."
      : "Choose a classification to begin.";
}

/* ── Competitor Combination layer — reuses combineImpacts() unchanged ── */

const COMPETITOR_SYSTEM_COMPONENTS = [
  {
    id: "floor",
    getValues: (scenarioId) => {
      const record = findSelectedCompetitorFloorRecord();
      return record ? window.CompetitorEngine.getImpact(record, scenarioId) : null;
    }
  },
  {
    id: "pedestal",
    getValues: () => {
      if (!cmpState.includePedestal) return null;
      const record = findSelectedCompetitorPedestalRecord();
      // Competitor pedestal rows carry their own fixed scenario (Recycling /
      // Landfill), independent of the floor's selected scenario — same
      // "pedestal has one default scenario" philosophy as PedestalEngine.
      return record ? window.CompetitorEngine.getImpact(record, 1) : null;
    }
  }
];

function getActiveCompetitorComponentResults(scenarioId) {
  return COMPETITOR_SYSTEM_COMPONENTS.map((c) => ({ id: c.id, values: c.getValues(scenarioId) }));
}

function getCombinedCompetitorForScenario(scenarioId) {
  return combineImpacts(getActiveCompetitorComponentResults(scenarioId));
}

function buildCombinedCompetitorByScenario(scenarios) {
  const combined = {};
  scenarios.forEach((s) => { combined[s.id] = getCombinedCompetitorForScenario(s.id); });
  return combined;
}

/* ── Competitor dashboard orchestrator — calls the SAME shared render
   functions the Lindner side uses, just with COMPETITOR_CTX. ── */

function renderCompetitorDashboard() {
  const record = findSelectedCompetitorFloorRecord();
  if (!record) {
    renderEmptyState(COMPETITOR_CTX, "No matching competitor record was found for the selected combination.");
    return;
  }
  const productRecord = findSelectedCompetitorProductRecord();
  const epdRecord = findSelectedCompetitorEpdRecord();
  const pdfRecord = findSelectedCompetitorPdfRecord();
  const scenarios = getAvailableCompetitorFloorScenarios(record);
  if (!cmpState.selectedScenarios.length) {
    cmpState.selectedScenarios = scenarios.map((s) => s.id);
  }
  const combined = buildCombinedCompetitorByScenario(scenarios);

  const epdHref = field(epdRecord, "epd") ? buildPath("..", "competitor", field(epdRecord, "epd")) : "";
  const reportHref = field(pdfRecord, "pdf") ? buildPath("..", "competitor", field(pdfRecord, "pdf")) : "";
  renderDownloads(epdHref, reportHref);

  const pedestalRecord = findSelectedCompetitorPedestalRecord();
  const pedestalLabel = !cmpState.includePedestal
    ? "Excluded"
    : pedestalRecord
      ? `${field(pedestalRecord, "producttype_comparable")} – ${field(pedestalRecord, "productvariant_comparable")}`
      : "Not selected";

  renderProductOverview(COMPETITOR_CTX, record, epdRecord, pedestalLabel);
  renderTechnicalDetails(COMPETITOR_CTX, productRecord || {});
  renderScenarios(COMPETITOR_CTX, scenarios);
  renderResults(COMPETITOR_CTX, combined, scenarios);
}

async function exportCompetitorPdf() {
  if (!window.LindnerPDF) {
    alert("PDF engine not loaded. Check that pdf-engine scripts are included in index.html.");
    return;
  }
  const record = findSelectedCompetitorFloorRecord();
  if (!record) return;
  const productRecord = findSelectedCompetitorProductRecord();
  const epdRecord = findSelectedCompetitorEpdRecord();
  const scenarios = getAvailableCompetitorFloorScenarios(record);
  const selected = scenarios.filter((s) => cmpState.selectedScenarios.includes(s.id));
  const combined = buildCombinedCompetitorByScenario(scenarios);

  const pedestalRecord = findSelectedCompetitorPedestalRecord();
  const today = window.LindnerPDF.utils.reportDate();
  const fam = field(record, "product_family");
  const comp = field(record, "producttype_comparable");
  const variant = field(record, "productvariant_comparable");
  const issueD = field(epdRecord, "issuedate") || field(epdRecord, "Issue date") || "--";
  const validD = field(epdRecord, "validto") || field(epdRecord, "Valid to") || "--";
  const pedestalLabel = cmpState.includePedestal && pedestalRecord
    ? `Floor + Pedestal (${field(pedestalRecord, "producttype_comparable")} ${field(pedestalRecord, "productvariant_comparable")})`
    : "Floor only";

  const techItems = [
    ["Product family", fam || "--"],
    ["Competitor", comp || "--"],
    ["Declared unit", window.LindnerPDF.utils.withUnit(field(productRecord, "declared unit") || field(productRecord, "declaredunit"), "kg/m²")],
    ["System configuration", pedestalLabel]
  ];
  if (cmpState.includePedestal && pedestalRecord) {
    techItems.push(["Pedestal competitor", field(pedestalRecord, "producttype_comparable") || "--"]);
    techItems.push(["Pedestal variant", field(pedestalRecord, "productvariant_comparable") || "--"]);
  }

  await window.LindnerPDF.export({
    today, issueD, validD,
    titleLine1: variant || comp,
    titleLine2: "Competitor Comparison",
    floorType: fam,
    techItems,
    selected,
    impact: combined,
    getA1c4: (s) => getCombinedValue(combined, s.id, "A1-C4"),
    getD: (s) => getCombinedValue(combined, s.id, "D"),
    getModule: (col, s) => getCombinedValue(combined, s.id, col),
    getFixed: (col) => getCombinedValue(combined, selected[0]?.id, col),
    buildModGroups: () => buildModuleChartGroups(combined, selected),
    getScenarioDesc: () => "",
    filename: `CarbonReport_Competitor_${(comp || "competitor").replace(/\s+/g, "_")}_${today.replace(/\s/g, "")}.pdf`
  });
}

/* ────────────────────────────────────────────────────────────────────
   COMPETITOR TOGGLE / TOOL SWITCHER — same interaction pattern as Boden
   (dash-action-bar-split, cmpToggleBtn reveals the switcher, the
   Competitor tab opens #competitorPanel). The Competitor tab is now
   fully functional (data loads lazily on first open, matching Boden's
   own initEmbeddedCompetitor() pattern).
   ──────────────────────────────────────────────────────────────────── */

function cacheCompetitorDom() {
  [
    "productFamilySelect", "competitorSelect", "productVariantSelect", "selectionSummary",
    "classificationSelect", "pedestalCompetitorSelect", "pedestalVariantSelect", "pedestalSelectionSummary",
    "pedestalAddonBody", "includePedestalToggle",
    "welcomePanel", "bottomSection",
    "productImage", "productImagePlaceholder", "selectedProductType", "selectedProductVariant",
    "issueDateValue", "validToValue", "pedestalMetaValue",
    "technicalGrid", "scenarioList", "scenarioPicker", "resultsLifecycleGrid", "mainBarChart"
  ].forEach((key) => { cmpDom[key] = document.getElementById(`cmp_${key}`); });
  cmpDom.mainLayout = document.getElementById("cmp_mainLayout");
}

function bindCompetitorEvents() {
  cmpDom.productFamilySelect.addEventListener("change", onCmpFamilyChange);
  cmpDom.competitorSelect.addEventListener("change", onCmpCompetitorChange);
  cmpDom.productVariantSelect.addEventListener("change", onCmpVariantChange);
  cmpDom.classificationSelect.addEventListener("change", onCmpClassificationChange);
  cmpDom.pedestalCompetitorSelect.addEventListener("change", onCmpPedestalCompetitorChange);
  cmpDom.pedestalVariantSelect.addEventListener("change", onCmpPedestalVariantChange);
  cmpDom.includePedestalToggle.addEventListener("change", onCmpIncludePedestalToggle);
}

function toggleCompetitorPanel(open) {
  const cmpBtn = document.getElementById("competitorTabBtn");
  const lindnerBtn = document.querySelector(".tool-tab:not(#competitorTabBtn)");
  const panel = document.getElementById("competitorPanel");
  const lindnerView = document.getElementById("lindnerView");
  const mainCfg = document.getElementById("mainConfigPanel");
  if (!cmpBtn || !panel) return;
  activeMode = open ? "competitor" : "lindner";
  cmpBtn.setAttribute("aria-pressed", open ? "true" : "false");
  cmpBtn.classList.toggle("tool-tab-active", open);
  cmpBtn.classList.toggle("tool-tab-competitor", open);
  cmpBtn.classList.toggle("tool-tab-link", !open);
  if (lindnerBtn) lindnerBtn.classList.toggle("tool-tab-active", !open);
  panel.style.display = open ? "block" : "none";
  if (lindnerView) lindnerView.style.display = open ? "none" : "";
  if (mainCfg) mainCfg.style.display = open ? "none" : "";
  dom.epdDownloadBtn.style.display = open ? "none" : "";
  dom.reportDownloadBtn.style.display = open ? "none" : "";
  dom.exportPdfBtn.classList.add("disabled");
  dom.exportPdfBtn.setAttribute("aria-disabled", "true");
  if (open && !cmpState._loaded) {
    cmpState._loaded = true;
    loadCompetitorData().then(() => {
      populateCompetitorFamilies();
      populateCompetitorPedestalClassifications();
      renderEmptyState(COMPETITOR_CTX, "Choose a product family, competitor and variant to load the comparison.");
    });
  }
}

/* Plain top-level IIFE, not wrapped in DOMContentLoaded — matches Boden
   exactly: script.js loads at the end of <body>, so the action bar and
   tool switcher already exist in the DOM by the time this runs. */
(function () {
  const toggleBtn = document.getElementById("cmpToggleBtn");
  const toggleLabel = document.getElementById("cmpToggleLabel");
  const switcher = document.getElementById("toolSwitcher");
  const cmpTab = document.getElementById("competitorTabBtn");
  if (!toggleBtn) return;

  let competitorEnabled = false;

  function setCompetitorEnabled(on) {
    competitorEnabled = on;
    toggleBtn.setAttribute("aria-pressed", on ? "true" : "false");
    toggleBtn.classList.toggle("dash-btn-ghost-active", on);
    if (toggleLabel) toggleLabel.textContent = on ? "Hide Competitor" : "Competitor Analysis";
    if (switcher) switcher.style.display = on ? "" : "none";
    if (cmpTab) cmpTab.style.display = on ? "" : "none";
    if (!on && document.getElementById("competitorTabBtn")?.getAttribute("aria-pressed") === "true") {
      toggleCompetitorPanel(false);
    }
  }

  toggleBtn.addEventListener("click", () => setCompetitorEnabled(!competitorEnabled));
})();

async function init() {
  cacheDom();
  cacheCompetitorDom();
  bindEvents();
  initTheme();
  dom.pedestalAddonBody.classList.toggle("is-open", state.includePedestal);
  cmpDom.pedestalAddonBody.classList.toggle("is-open", cmpState.includePedestal);
  updateDashboardVisibility();
  await loadData();
  updatePedestalScenarioInfoVisibility();
  populateFloorTypes();
  populateClassifications();
  renderEmptyState(LINDNER_CTX, "Choose a floor type, product type and product variant to load the dashboard.");
}

document.addEventListener("DOMContentLoaded", init);
