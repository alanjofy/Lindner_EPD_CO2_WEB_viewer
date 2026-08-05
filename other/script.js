/* ════════════════════════════════════════════════════════════════════
   OTHER — Additional Product Families LCA Dashboard
   ────────────────────────────────────────────────────────────────────
   Architecture: same as boden (products.csv + separate epd.csv/impacts.csv/
   filename.csv/scenario_info.csv/module_info.csv). Calculation engine is the
   SHARED window.FloorEngine (../boden/floor-engine.js) — no re-implementation
   of the fixed-key (A1-A3/A4/A5/C1) vs scenario-suffixed (C2/C3/C4/D) logic.
   ════════════════════════════════════════════════════════════════════ */

const state = {
  products: [],
  epds: [],
  impacts: [],
  filenames: [],
  scenarioInfo: [],
  moduleInfo: [],
  selectedScenarios: [],
  theme: "dark",
  expandedProductStage: false,
  expandedConstruction: false,
  expandedEndOfLife: false,
  expandedBenefits: false,
  activeModules: null
};

const dom = {};

/* Ported verbatim from boden/script.js — same module metadata used to build
   the expandable summary tiles and their expanded per-module breakdown. */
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
    titleKey: "impact.benefit_d", descKey: "other.benefit.desc", stdKey: "standards.d",
    area: "area-d", tone: "tone-benefits", codeClass: "code-benefits" }
];

/* Scenario legend colours — identical palette to boden/script.js so a given
   scenario position (1st/2nd/3rd selected) always renders the same colour
   across every division. */
const SCENARIO_COLORS = [
  { solid: "#044459", grad: "linear-gradient(180deg, #044459, #1A8FA8)" },
  { solid: "#E40428", grad: "linear-gradient(180deg, #AE0C1E, #E40428)" },
  { solid: "#23B9D6", grad: "linear-gradient(180deg, #1A8FA8, #23B9D6)" }
];

/* ── Localization bridge (presentation-only; mirrors boden/ceiling pattern) ── */
function _l10n() { return (typeof window !== "undefined" && window.L10n) || null; }
function tL(key, fallback, vars) {
  const r = _l10n();
  return (r && r.has(key)) ? r.t(key, vars) : fallback;
}
function applyL10n(el) { const f = (typeof window !== "undefined") && window.__l10nApply; if (f) f(el || document); }
if (typeof window !== "undefined") window.__otherOnLangChange = () => {};

document.addEventListener("DOMContentLoaded", async () => {
  cacheDom();
  bindEvents();
  initTheme();
  updateDashboardVisibility();
  await loadData();
  populateProductFamilies();
  renderEmptyState(tL("other.placeholder.results_all", "Choose product family, product type and variant to display lifecycle results."));
});

function cacheDom() {
  dom.productFamilySelect = document.getElementById("productFamilySelect");
  dom.productTypeSelect = document.getElementById("productTypeSelect");
  dom.productVariantSelect = document.getElementById("productVariantSelect");
  dom.selectionSummary = document.getElementById("selectionSummary");
  dom.mainLayout = document.getElementById("lindnerMainLayout");
  dom.welcomePanel = document.getElementById("welcomePanel");
  dom.epdDownloadBtn = document.getElementById("epdDownloadBtn");
  dom.reportDownloadBtn = document.getElementById("reportDownloadBtn");
  dom.exportPdfBtn = document.getElementById("exportPdfBtn");
  dom.themeToggle = document.getElementById("themeToggle");
  dom.themeLabel = document.getElementById("themeLabel");
  dom.productImage = document.getElementById("productImage");
  dom.productImagePlaceholder = document.getElementById("productImagePlaceholder");
  dom.selectedProductType = document.getElementById("selectedProductType");
  dom.selectedProductVariant = document.getElementById("selectedProductVariant");
  dom.issueDateValue = document.getElementById("issueDateValue");
  dom.validToValue = document.getElementById("validToValue");
  dom.technicalGrid = document.getElementById("technicalGrid");
  dom.scenarioList = document.getElementById("scenarioList");
  dom.scenarioPicker = document.getElementById("scenarioPicker");
  dom.resultsLifecycleGrid = document.getElementById("resultsLifecycleGrid");
  dom.bottomSection = document.getElementById("bottomSection");
  dom.mainBarChart = document.getElementById("mainBarChart");
}

function bindEvents() {
  dom.productFamilySelect.addEventListener("change", onProductFamilyChange);
  dom.productTypeSelect.addEventListener("change", onProductTypeChange);
  dom.productVariantSelect.addEventListener("change", onProductVariantChange);
  dom.themeToggle.addEventListener("click", toggleTheme);
  dom.exportPdfBtn.addEventListener("click", () => {
    if (!dom.exportPdfBtn.classList.contains("disabled")) exportPdf();
  });

  // ── Info popup close handlers (same pattern as boden/script.js) ──
  document.addEventListener("click", (e) => {
    if (e.target.classList.contains("info-popup-overlay")) closeInfoPopup();
    if (e.target.closest(".info-popup-close")) closeInfoPopup();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeInfoPopup();
  });
}

function resetExpansionState() {
  state.expandedProductStage = false;
  state.expandedConstruction = false;
  state.expandedEndOfLife = false;
  state.expandedBenefits = false;
}

function updateDashboardVisibility() {
  const ready = Boolean(
    dom.productFamilySelect.value &&
    dom.productTypeSelect.value &&
    dom.productVariantSelect.value
  );
  dom.selectionSummary.classList.toggle("hidden-until-ready", !ready);
  dom.mainLayout.classList.toggle("hidden-until-ready", !ready);
  if (dom.bottomSection) dom.bottomSection.classList.toggle("hidden-until-ready", !ready);
  if (dom.welcomePanel) dom.welcomePanel.classList.toggle("hidden-until-ready", ready);
}

/* ── Data loading ──────────────────────────────────────────────── */
async function loadData() {
  // Narrative content (scenario_info/module_info) is published one file
  // per language - see platform/localization/csv-language.js, the one
  // shared place every CO2 Compass module resolves this instead of each
  // carrying its own copy. products/epds/impacts/filename stay language-independent.
  const lang = window.CO2Lang.activeLang();
  try {
    const [products, epds, impacts, filenames, scenarioInfo, moduleInfo] = await Promise.all([
      fetchCsv("products.csv"),
      fetchCsv("epd.csv"),
      fetchCsv("impacts.csv"),
      fetchCsv("filename.csv"),
      fetchCsv(`scenario_info_${lang}.csv`).catch(() => []),
      fetchCsv(`module_info_${lang}.csv`).catch(() => [])
    ]);
    state.products = products;
    state.epds = epds;
    state.impacts = impacts;
    state.filenames = filenames;
    state.scenarioInfo = scenarioInfo;
    state.moduleInfo = moduleInfo;
  } catch (error) {
    console.error(error);
    dom.selectionSummary.textContent = "Unable to load CSV files. Ensure all CSVs are present and you are running via a local server.";
  }
}

// index.html's L10n boot calls this on every language switch (and once
// right after boot resolves) - reloads scenario_info_<lang>.csv/
// module_info_<lang>.csv so the next description lookup uses the new
// language. Pull-based lookups (state.scenarioInfo/state.moduleInfo read
// on demand), so refreshing the state is enough; no forced re-render.
window.__otherOnLangChange = function () { loadData(); };

async function fetchCsv(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return parseCsv(await response.text());
}

// CSV authoring rule (impacts.csv / products.csv, all divisions):
// - If a module is scenario-dependent for a product, every scenario's
//   column must be explicitly populated (e.g. C1, C1/1, C1/2).
// - If it doesn't actually change between scenarios, repeat the same value
//   in each scenario column — don't leave it blank.
// - Blank never means "same as base"; the engines have no implicit
//   fallback, so a blank cell resolves to null.
function parseCsv(text) {
  const rows = csvToRows(text.replace(/^﻿/, ""));
  if (!rows.length) return [];
  const headers = rows[0].map(canonicalHeader);
  return rows
    .slice(1)
    .filter((row) => row.some((cell) => normalizeText(cell) !== ""))
    .map((row) => {
      const record = {};
      headers.forEach((header, index) => { record[header] = normalizeText(row[index] ?? ""); });
      return record;
    });
}

function csvToRows(text) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i], next = text[i + 1];
    if (char === '"') {
      if (inQuotes && next === '"') { cell += '"'; i += 1; } else inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) { row.push(cell); cell = ""; }
    else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else { cell += char; }
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function normalizeText(value) {
  return String(value ?? "").normalize("NFKC").replace(/ /g, " ").replace(/\s+/g, " ").trim();
}
function cleanKeyText(value) {
  return normalizeText(value).toLowerCase().replace(/[®™]/g, "").replace(/\s+/g, " ").trim();
}
function canonicalHeader(value) { return normalizeText(value).toLowerCase().replace(/\s+/g, ""); }
function field(record, key) { return record?.[canonicalHeader(key)] ?? ""; }
function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}
function formatMetric(value) {
  const n = typeof value === "number" ? value : toNumber(value);
  if (n === null) return "—";
  const abs = Math.abs(n);
  if (abs === 0) return "0.00";
  if (abs >= 10000 || abs < 0.01) return n.toExponential(2);
  return n.toFixed(2);
}
function sumValues(values) {
  const numbers = values.map((v) => (typeof v === "number" ? v : toNumber(v))).filter((v) => v !== null);
  if (!numbers.length) return null;
  return numbers.reduce((sum, v) => sum + v, 0);
}

/* FloorEngine's A1-C4 total reads a precomputed "(A1-C4)" column, which
   Other's impacts.csv doesn't have yet (EPDs don't always publish a combined
   total, and it was deliberately never hand-summed into the CSV). Fall back
   to summing the already-verified individual modules for display — this
   aggregates numbers already on screen, it doesn't invent a new EPD value.
   Module D is excluded, matching every other division's A1-C4 definition. */
function getA1C4Total(imp) {
  if (imp["A1-C4"] !== null) return imp["A1-C4"];
  return sumValues([imp["A1-A3"], imp["A4"], imp["A5"], imp["C1"], imp["C2"], imp["C3"], imp["C4"]]);
}
function uniqueSorted(values) { return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
function buildPath(...parts) {
  return parts.filter(Boolean).flatMap((p) => String(p).split("/")).map((s) => encodeURIComponent(s)).join("/");
}
function escapeHtml(v) {
  return String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/* isPlaceholder: current Other CSVs are mid-extraction — many cells hold the
   literal marker "TODO" instead of being blank. Treat that the same as blank
   everywhere a value gates a feature (download links, images, scenario names)
   so unfinished data degrades to "not available" instead of a broken link or
   a fake "TODO" scenario card. */
function isPlaceholder(value) {
  const t = normalizeText(value).toLowerCase();
  return !t || t === "todo";
}

function setOptions(select, items, placeholder, enabled = true) {
  select.innerHTML = "";
  const first = document.createElement("option");
  first.value = ""; first.textContent = placeholder;
  select.appendChild(first);
  items.forEach((item) => {
    const option = document.createElement("option");
    option.value = item; option.textContent = item;
    select.appendChild(option);
  });
  select.disabled = !enabled;
}

/* ── Cascading dropdowns: Product Family → Product Type → Variant ── */
function populateProductFamilies() {
  const families = uniqueSorted(state.products.map((row) => field(row, "Produktfamilie")));
  setOptions(dom.productFamilySelect, families, "Select product family", true);
  setOptions(dom.productTypeSelect, [], "Select product type", false);
  setOptions(dom.productVariantSelect, [], "Select product variant", false);
}

function onProductFamilyChange() {
  const family = dom.productFamilySelect.value;
  state.selectedScenarios = [];
  resetExpansionState();
  setOptions(dom.productVariantSelect, [], "Select product variant", false);
  if (!family) {
    setOptions(dom.productTypeSelect, [], "Select product type", false);
    updateSelectionSummary(); updateDashboardVisibility();
    renderEmptyState(tL("other.placeholder.results_all", "Choose product family, product type and variant to display lifecycle results."));
    return;
  }
  const types = uniqueSorted(
    state.products
      .filter((row) => cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family))
      .map((row) => field(row, "Produkttyp"))
  );
  setOptions(dom.productTypeSelect, types, "Select product type", true);
  updateSelectionSummary(); updateDashboardVisibility();
  renderEmptyState(tL("other.placeholder.choose_type", "Product family selected. Choose a product type."));
}

function onProductTypeChange() {
  const family = dom.productFamilySelect.value;
  const type = dom.productTypeSelect.value;
  state.selectedScenarios = [];
  resetExpansionState();
  if (!family || !type) {
    setOptions(dom.productVariantSelect, [], "Select product variant", false);
    updateSelectionSummary(); updateDashboardVisibility();
    renderEmptyState(tL("other.placeholder.choose_variant", "Choose a product variant to continue."));
    return;
  }
  const variants = uniqueSorted(
    state.products
      .filter((row) =>
        cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family) &&
        cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(type))
      .map((row) => field(row, "Produktvariante"))
  );
  setOptions(dom.productVariantSelect, variants, "Select product variant", true);
  updateSelectionSummary(); updateDashboardVisibility();
  renderEmptyState(tL("other.placeholder.choose_variant", "Choose a product variant to continue."));
}

function onProductVariantChange() {
  updateSelectionSummary(); updateDashboardVisibility();
  if (!dom.productVariantSelect.value) {
    renderEmptyState(tL("other.placeholder.choose_variant", "Choose a product variant to continue."));
    return;
  }
  const product = findSelectedRecord(state.products);
  if (!product) {
    renderEmptyState(tL("other.empty.no_match", "No matching product was found for the selected combination."));
    return;
  }
  resetExpansionState();
  const scenarios = getAvailableScenarios(product);
  state.selectedScenarios = scenarios.map((s) => s.id);
  renderDashboard();
}

function buildKey(family, type, variant) {
  return [family, type, variant].map(cleanKeyText).join("||");
}
function findSelectedRecord(collection) {
  const targetKey = buildKey(dom.productFamilySelect.value, dom.productTypeSelect.value, dom.productVariantSelect.value);
  return collection.find((row) =>
    buildKey(field(row, "Produktfamilie"), field(row, "Produkttyp"), field(row, "Produktvariante")) === targetKey
  );
}
function findEpdRecord(productType) {
  return state.epds.find((row) => cleanKeyText(field(row, "producttype")) === cleanKeyText(productType));
}
function findFilenameRecord() {
  return findSelectedRecord(state.filenames);
}

/* ── Module / scenario info lookups (ported from boden/script.js) ──── */
function getScenarioInfoRow(productType, position) {
  return state.scenarioInfo.find((r) =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    String(field(r, "position")) === String(position)
  );
}
function getScenarioInfo(productType, position) {
  const row = getScenarioInfoRow(productType, position);
  return row ? field(row, "description") : null;
}
function scenarioDisplayName(productType, position, fallbackName) {
  const row = getScenarioInfoRow(productType, position);
  const localized = row && field(row, "scenario_name");
  return localized || fallbackName;
}

function getModuleInfo(productType, module, scenarioIndex) {
  const row = state.moduleInfo.find((r) =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === cleanKeyText(module)
  );
  if (!row) return null;
  const scenarioDesc = field(row, `description_s${scenarioIndex}`);
  if (scenarioDesc && scenarioDesc.trim()) return scenarioDesc;
  return field(row, "description_general") || null;
}

function getModuleSubInfo(productType, module) {
  if (cleanKeyText(module) !== "a1-a3") return null;
  const row = state.moduleInfo.find((r) =>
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

/* ── Info popup (ported from boden/script.js) ─────────────────────── */
function infoBtn(module, title, scenarioIdx = 0) {
  return `<button class="tile-info-btn" data-module="${module}" data-title="${escapeHtml(title)}" data-scenario-idx="${scenarioIdx}" aria-label="More info" data-i18n-attr="aria-label:other.info.more_info">
    <svg viewBox="0 0 20 20" fill="none" width="15" height="15"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><text x="10" y="14.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Helvetica,Arial,sans-serif">i</text></svg>
  </button>`;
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
          <button class="info-popup-close" aria-label="Close" data-i18n-attr="aria-label:other.info.close">×</button>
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

function updateSelectionSummary() {
  const family = dom.productFamilySelect.value, type = dom.productTypeSelect.value, variant = dom.productVariantSelect.value;
  if (!family) { dom.selectionSummary.textContent = "Select a product family to begin."; return; }
  if (!type) { dom.selectionSummary.textContent = `${family}. Choose a product type.`; return; }
  if (!variant) { dom.selectionSummary.textContent = `${family} · ${type}. Choose a product variant.`; return; }
  dom.selectionSummary.textContent = `Loaded: ${family} · ${type} · ${variant}`;
}

/* ── Scenarios (guarded against the "TODO" placeholder marker) ──── */
function getAvailableScenarios(product) {
  const productType = product ? field(product, "Produkttyp") : "";
  return [1, 2, 3]
    .map((id) => {
      const name = field(product, `Scenario ${id}`);
      if (isPlaceholder(name)) return null;
      return { id, name: scenarioDisplayName(productType, id, name) };
    })
    .filter(Boolean);
}
/* When no scenario names are declared yet, still render the fixed modules
   (A1-A3/A4/A5/C1) and base-column C2-C4/D/total using scenario id 1 as a
   neutral default — matches FloorEngine's own scenario-1-is-the-base-column
   convention, so nothing is fabricated, it just reads the un-suffixed columns. */
function getEffectiveScenarios(scenarios) {
  return scenarios.length ? scenarios : [{ id: 1, name: tL("other.scenario.default", "Default") }];
}

/* ── Dashboard rendering ───────────────────────────────────────── */
function renderDashboard() {
  const product = findSelectedRecord(state.products);
  const impact = findSelectedRecord(state.impacts);
  const filenameRecord = findFilenameRecord();
  const epdRecord = findEpdRecord(field(product, "Produkttyp"));
  const scenarios = getAvailableScenarios(product);

  if (!product) {
    renderEmptyState(tL("other.empty.no_match", "No matching product was found for the selected combination."));
    return;
  }
  if (!state.selectedScenarios.length) state.selectedScenarios = scenarios.map((s) => s.id);

  renderDownloads(product, epdRecord, filenameRecord);
  renderProductOverview(product, epdRecord);
  renderTechnicalDetails(product);
  renderScenarios(scenarios);
  renderResults(impact, scenarios);
}

function setLinkState(link, href) {
  if (href) {
    link.href = href; link.classList.remove("disabled");
    link.setAttribute("aria-disabled", "false"); link.setAttribute("download", "");
  } else {
    link.href = "#"; link.classList.add("disabled");
    link.setAttribute("aria-disabled", "true"); link.removeAttribute("download");
  }
}

function renderDownloads(product, epdRecord, filenameRecord) {
  const epdFile = field(epdRecord, "epd");
  const reportFile = filenameRecord ? field(filenameRecord, "lca-specific") : "";
  const epdHref = !isPlaceholder(epdFile) ? buildPath("epds", epdFile) : "";
  const reportHref = !isPlaceholder(reportFile) ? buildPath("reports", reportFile) : "";
  setLinkState(dom.epdDownloadBtn, epdHref);
  setLinkState(dom.reportDownloadBtn, reportHref);
  dom.exportPdfBtn.classList.remove("disabled");
  dom.exportPdfBtn.setAttribute("aria-disabled", "false");
}

function renderProductOverview(product, epdRecord) {
  const type = field(product, "Produkttyp"), variant = field(product, "Produktvariante");
  dom.selectedProductType.textContent = type || "—";
  dom.selectedProductVariant.textContent = `${field(product, "Produktfamilie") || "—"} · ${variant || "—"}`;
  dom.issueDateValue.textContent = field(epdRecord, "Issue date") || "—";
  dom.validToValue.textContent = field(epdRecord, "Valid to") || "—";

  const imageName = field(epdRecord, "image");
  const imagePath = !isPlaceholder(imageName) ? buildPath(imageName) : "";
  dom.productImage.style.display = "none";
  dom.productImagePlaceholder.style.display = "grid";
  dom.productImagePlaceholder.textContent = "Product image will appear here";
  if (!imagePath) { dom.productImage.removeAttribute("src"); return; }
  dom.productImage.onload = () => { dom.productImage.style.display = "block"; dom.productImagePlaceholder.style.display = "none"; };
  dom.productImage.onerror = () => { dom.productImage.style.display = "none"; dom.productImagePlaceholder.style.display = "grid"; };
  dom.productImage.src = imagePath;
}

function renderTechnicalDetails(product) {
  const items = [
    { label: "Layer thickness (mm)", value: field(product, "Layer thickness") },
    { label: "Density (kg/m³)", value: field(product, "Density") },
    { label: "Dimensions", value: field(product, "Dimensions") },
    { label: "Declared unit", value: field(product, "declared unit") }
  ];
  dom.technicalGrid.classList.remove("empty-grid");
  dom.technicalGrid.innerHTML = items.map((item) => `
    <div class="metric-box"><div>
      <span class="metric-label">${item.label}</span>
      <div class="metric-value">${escapeHtml(item.value) || "—"}</div>
    </div></div>`).join("");
}

function renderScenarios(scenarios) {
  if (!scenarios.length) {
    dom.scenarioList.classList.add("empty-grid");
    dom.scenarioList.innerHTML = `<div class="dash-empty">${tL("other.empty.no_scenarios", "No end-of-life scenarios are declared yet for this variant.")}</div>`;
    dom.scenarioPicker.innerHTML = "";
    return;
  }
  dom.scenarioList.classList.remove("empty-grid");
  dom.scenarioList.innerHTML = scenarios.map((s) => {
    const active = state.selectedScenarios.includes(s.id);
    return `<div class="scenario-info-card ${active ? "selected" : ""}"><div class="scenario-title-row"><div class="scenario-name">${escapeHtml(s.name)}</div></div></div>`;
  }).join("");
  dom.scenarioPicker.innerHTML = scenarios.map((s) => {
    const active = state.selectedScenarios.includes(s.id);
    return `<button type="button" class="scenario-filter-btn ${active ? "active" : ""}" data-scenario-id="${s.id}">${escapeHtml(s.name)}</button>`;
  }).join("");
  dom.scenarioPicker.querySelectorAll("[data-scenario-id]").forEach((btn) => {
    btn.addEventListener("click", () => toggleScenario(Number(btn.dataset.scenarioId), scenarios));
  });
}

function toggleScenario(id, scenarios) {
  const set = new Set(state.selectedScenarios);
  if (set.has(id)) { if (set.size === 1) return; set.delete(id); } else set.add(id);
  state.selectedScenarios = scenarios.map((s) => s.id).filter((i) => set.has(i));
  renderDashboard();
}

/* ── Results tiles — ported from boden/script.js's renderResults/create*Tile
   functions (expand/collapse, info popups, data-i18n attributes all included
   verbatim). Scenario-column resolution goes through window.FloorEngine.
   impactColumnForScenario — the shared engine's own helper — instead of a
   locally duplicated copy. ── */
function renderResults(impact, scenarios) {
  if (!impact) {
    dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
    dom.resultsLifecycleGrid.innerHTML = `<div class="dash-empty">${tL("other.empty.no_result_data", "No matching result was found in impacts.csv for this variant.")}</div>`;
    dom.mainBarChart.className = "module-bar-chart empty-grid";
    dom.mainBarChart.innerHTML = `<div class="dash-empty">${tL("other.empty.no_graph_data", "No graph data available.")}</div>`;
    return;
  }
  const selectedScenarios = getEffectiveScenarios(scenarios.filter((s) => state.selectedScenarios.includes(s.id)));
  const parts = [];

  parts.push(createExpandableSummaryTile({
    area: "area-a13", tone: "tone-production", codeClass: "code-production", code: "A1-A3",
    title: "Product stage", value: toNumber(field(impact, "A1-A3")),
    desc: "Raw materials, transport and manufacturing.",
    expanded: state.expandedProductStage, toggleTarget: "productStage",
    titleKey: "impact.stage.a1a3", descKey: "impact.desc.a1a3", stdKey: "standards.a1a3"
  }));

  if (state.expandedConstruction) {
    parts.push(createSingleTile(COMMON_MODULES[1], impact, "construction"));
    parts.push(createSingleTile(COMMON_MODULES[2], impact, "construction"));
  } else {
    parts.push(createExpandableSummaryTile({
      area: "area-construction", tone: "tone-construction", codeClass: "code-construction", code: "A4-A5",
      title: "Construction stage",
      value: sumValues([field(impact, "A4"), field(impact, "A5")]),
      desc: "Transport to site and installation.",
      expanded: false, toggleTarget: "construction",
      titleKey: "impact.group.construction", descKey: "other.group.construction_desc"
    }));
  }

  if (state.expandedEndOfLife) {
    parts.push(...SCENARIO_MODULES.slice(0, 4).map((module) => createScenarioTile(module, impact, selectedScenarios, "endOfLife")));
  } else {
    parts.push(createEndOfLifeSummaryTile(impact, selectedScenarios));
  }

  parts.push(createBenefitsTile(impact, selectedScenarios));
  parts.push(createTotalTile(impact, selectedScenarios));

  dom.resultsLifecycleGrid.className = `results-lifecycle-grid ${getResultsGridMode()}`;
  dom.resultsLifecycleGrid.innerHTML = parts.join("");
  applyL10n(dom.resultsLifecycleGrid);
  bindResultToggleEvents();
  renderMainBarChart(impact, selectedScenarios);
}

function getResultsGridMode() {
  if (state.expandedConstruction && state.expandedEndOfLife) return "mode-both-expanded";
  if (state.expandedConstruction && !state.expandedEndOfLife) return "mode-construction-expanded";
  if (!state.expandedConstruction && state.expandedEndOfLife) return "mode-eol-expanded";
  return "mode-collapsed";
}

function bindResultToggleEvents() {
  const product = findSelectedRecord(state.products);
  const productType = product ? field(product, "Produkttyp") : "";
  const scenarios = product ? getAvailableScenarios(product) : [];

  dom.resultsLifecycleGrid.querySelectorAll("[data-toggle-target]").forEach((element) => {
    element.addEventListener("click", (e) => {
      if (e.target.closest(".tile-info-btn")) return;
      const target = element.dataset.toggleTarget;
      if (target === "productStage") state.expandedProductStage = !state.expandedProductStage;
      else if (target === "construction") state.expandedConstruction = !state.expandedConstruction;
      else if (target === "endOfLife") state.expandedEndOfLife = !state.expandedEndOfLife;
      else if (target === "benefits") state.expandedBenefits = !state.expandedBenefits;
      const impact = findSelectedRecord(state.impacts);
      renderResults(impact, scenarios);
    });
  });

  dom.resultsLifecycleGrid.querySelectorAll(".tile-info-btn[data-module]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const module = btn.dataset.module;
      const scenarioIdx = parseInt(btn.dataset.scenarioIdx) || 0;
      const desc = getModuleInfo(productType, module, scenarioIdx);
      const subInfo = getModuleSubInfo(productType, module);
      if (!desc && !subInfo) return;
      let body = "";
      if (cleanKeyText(module) === "a1-a3" && subInfo) {
        const subModules = [
          { code: "A1", label: "Raw material supply", labelKey: "impact.sub.a1", desc: subInfo.a1 },
          { code: "A2", label: "Transport to manufacturer", labelKey: "impact.sub.a2", desc: subInfo.a2 },
          { code: "A3", label: "Manufacturing", labelKey: "impact.sub.a3", desc: subInfo.a3 }
        ];
        body = subModules.filter((sm) => sm.desc).map((sm) => `
          <div class="popup-sub-row">
            <div class="popup-sub-head">
              <span class="result-code code-production popup-sub-badge">${sm.code}</span>
              <span class="popup-sub-label" data-i18n="${sm.labelKey}">${sm.label}</span>
            </div>
            <p class="popup-scenario-desc">${sm.desc}</p>
          </div>`).join("");
      } else {
        const isScenarioSpecific = ["C1", "C2", "C3", "C4", "D"].includes(module);
        const activeScenarios = scenarios.filter((s) => state.selectedScenarios.includes(s.id));
        if (isScenarioSpecific && activeScenarios.length > 0) {
          body = activeScenarios.map((s) => {
            const origIdx = scenarios.findIndex((sc) => sc.id === s.id) + 1;
            const d = getModuleInfo(productType, module, origIdx) || getModuleInfo(productType, module, 0) || "";
            return d ? `<div class="popup-scenario-row">
              <span class="popup-scenario-label">${escapeHtml(s.name)}</span>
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

function createSingleTile(module, impact, toggleTarget = "") {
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
      <div class="single-value">${formatMetric(field(impact, module.key))}</div>
      ${isToggle ? `<div class="toggle-hint" data-i18n="other.tile.collapse_hint">Click to collapse</div>` : ""}
    </div>`;
}

function createEndOfLifeSummaryTile(impact, selectedScenarios) {
  const rows = selectedScenarios.map((scenario) => {
    const total = sumValues([
      field(impact, window.FloorEngine.impactColumnForScenario("C1", scenario.id)),
      field(impact, window.FloorEngine.impactColumnForScenario("C2", scenario.id)),
      field(impact, window.FloorEngine.impactColumnForScenario("C3", scenario.id)),
      field(impact, window.FloorEngine.impactColumnForScenario("C4", scenario.id))
    ]);
    return { name: scenario.name, value: total };
  }).filter((row) => row.value !== null);
  return `
    <div class="result-tile area-eol tone-endlife toggle-tile" data-toggle-target="endOfLife">
      <div class="result-head">
        <div class="result-head-left"><h4 class="result-title" data-i18n="impact.group.endlife">End of life stage</h4></div>
        <div class="result-head-right">
          ${infoBtn("C1", tL("impact.group.endlife", "End of life stage"))}
          <span class="result-code code-endlife" data-i18n="standards.c1c4">C1-C4</span>
        </div>
      </div>
      <div class="compare-stack">${createScenarioValueLines(rows)}</div>
    </div>`;
}

function createBenefitsTile(impact, selectedScenarios) {
  const rows = selectedScenarios.map((scenario) => {
    const value = toNumber(field(impact, window.FloorEngine.impactColumnForScenario("D", scenario.id)));
    return { name: scenario.name, value };
  }).filter((row) => row.value !== null);
  return `
    <div class="result-tile area-d tone-benefits toggle-tile ${state.expandedBenefits ? "is-open" : ""}" data-toggle-target="benefits">
      <div class="result-head">
        <div class="result-head-left"><h4 class="result-title" data-i18n="impact.benefit_d">Benefits beyond life cycle stage</h4></div>
        <div class="result-head-right">
          ${infoBtn("D", tL("impact.benefit_d", "Benefits beyond life cycle stage"))}
          <span class="result-code code-benefits" data-i18n="standards.d">D</span>
        </div>
      </div>
      <div class="compare-stack">${createScenarioValueLines(rows)}</div>
      <div class="tile-detail ${state.expandedBenefits ? "show" : ""}">
        <p class="result-desc detail-desc" data-i18n="other.benefit.desc">Potential benefits or loads beyond the system boundary.</p>
      </div>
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
              <span>${escapeHtml(row.name)}</span>
              <strong>${formatMetric(row.value)}</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${type}" style="--w:${width}"></div>
            </div>
          </div>`;
      }).join("")
    : `<div class="dash-empty" data-i18n="other.empty.no_data">No data</div>`;
}

function createScenarioTile(module, impact, selectedScenarios, toggleTarget = "") {
  const rows = selectedScenarios
    .map((scenario) => ({ name: scenario.name, value: window.FloorEngine.getImpact(impact, scenario.id)[module.base] }))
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
      ${isToggle ? `<div class="toggle-hint" data-i18n="other.tile.collapse_hint">Click to collapse</div>` : ""}
    </div>`;
}

function createTotalTile(impact, selectedScenarios) {
  const cards = selectedScenarios.map((scenario) => {
    const value = getA1C4Total(window.FloorEngine.getImpact(impact, scenario.id));
    return `
      <div class="total-card">
        <span>${escapeHtml(scenario.name)}</span>
        <strong>${formatMetric(value)}</strong>
      </div>`;
  }).join("");
  return `
    <div class="result-tile area-total tone-total">
      <div class="result-head">
        <div>
          <h4 class="result-title"><span data-i18n="impact.total_a1c4">A1-C4 Total</span></h4>
          <p class="result-desc" data-i18n="other.total.desc">Combined result up to end of life for the selected scenarios.</p>
        </div>
        <span class="result-code code-total" data-i18n="standards.a1c4">A1-C4</span>
      </div>
      <div class="total-grid">${cards || `<div class="dash-empty" data-i18n="other.empty.no_total">No total values available.</div>`}</div>
    </div>`;
}

/* ── Chart — ported from boden/script.js's renderMainBarChart "modules" view
   (percent/donut/pie/A1-C4-view modes intentionally not ported — Other never
   had them, adding them now would be a new feature, not parity). ── */
function renderMainBarChart(impact, selectedScenarios) {
  const chart = dom.mainBarChart;
  if (!chart || !impact) return;
  const allGroups = buildModuleChartGroups(impact, selectedScenarios);
  const modPills = allGroups.map((g) => `
    <button class="chart-mod-btn ${!state.activeModules || state.activeModules.has(g.key) ? "active" : ""}"
      data-mod-key="${g.key}" title="${g.sub}">
      ${g.label}
    </button>`).join("");

  let groups = allGroups;
  if (state.activeModules) groups = groups.filter((g) => state.activeModules.has(g.key));
  if (!groups.length) {
    chart.className = "module-bar-chart empty-grid";
    chart.innerHTML = `<div class="dash-empty" data-i18n="other.empty.no_graph_data">No graph data available.</div>`;
    applyL10n(chart);
    return;
  }
  const scale = getChartScale(groups);
  chart.className = "module-bar-chart";
  chart.innerHTML = `
    <div class="chart-controls-row">
      <div class="chart-mod-selector">${modPills}</div>
    </div>
    ${renderModuleChartLegend(selectedScenarios)}
    <div class="module-chart-canvas">
      <div class="module-chart-plot">
        ${groups.map((g, i) => createModuleChartGroup(g, scale, i)).join("")}
      </div>
      <div class="module-chart-note" data-i18n="other.chart.note_filter">Click module buttons above to filter.</div>
    </div>`;
  applyL10n(chart);
  chart.querySelectorAll(".chart-mod-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.modKey;
      if (!state.activeModules) state.activeModules = new Set(allGroups.map((g) => g.key));
      if (state.activeModules.has(key)) {
        if (state.activeModules.size > 1) state.activeModules.delete(key);
      } else {
        state.activeModules.add(key);
      }
      renderMainBarChart(impact, selectedScenarios);
    });
  });
}

function buildModuleChartGroups(impact, selectedScenarios) {
  const groups = [];
  groups.push({
    key: "A1-A3", label: "A1-A3", sub: "Product stage", tone: "production",
    labelKey: "standards.a1a3", subKey: "impact.stage.a1a3",
    bars: selectedScenarios.map((scenario, i) => ({
      label: scenario.name, value: toNumber(field(impact, "A1-A3")), seriesIndex: i
    })).filter((b) => b.value !== null)
  });
  groups.push({
    key: "A4", label: "A4", sub: "Transport to site", tone: "construction",
    labelKey: "standards.a4", subKey: "impact.stage.a4",
    bars: selectedScenarios.map((scenario, i) => ({
      label: scenario.name, value: toNumber(field(impact, "A4")), seriesIndex: i
    })).filter((b) => b.value !== null)
  });
  groups.push({
    key: "A5", label: "A5", sub: "Installation", tone: "construction",
    labelKey: "standards.a5", subKey: "impact.stage.a5",
    bars: selectedScenarios.map((scenario, i) => ({
      label: scenario.name, value: toNumber(field(impact, "A5")), seriesIndex: i
    })).filter((b) => b.value !== null)
  });
  const eolMap = { C1: "Deconstruction", C2: "Transport", C3: "Waste processing", C4: "Disposal" };
  const eolSubKey = { C2: "impact.stage.c2", C3: "impact.stage.c3", C4: "impact.stage.c4" };
  const eolStdKey = { C1: "standards.c1", C2: "standards.c2", C3: "standards.c3", C4: "standards.c4" };
  ["C1", "C2", "C3", "C4"].forEach((base) => {
    groups.push({
      key: base, label: base, sub: eolMap[base], tone: "endlife",
      labelKey: eolStdKey[base], subKey: eolSubKey[base],
      bars: selectedScenarios.map((scenario, i) => ({
        label: scenario.name,
        value: toNumber(field(impact, window.FloorEngine.impactColumnForScenario(base, scenario.id))),
        seriesIndex: i
      })).filter((b) => b.value !== null)
    });
  });
  groups.push({
    key: "D", label: "D", sub: "Benefits beyond", tone: "benefits",
    labelKey: "standards.d", subKey: "impact.benefit_d_short",
    bars: selectedScenarios.map((scenario, i) => ({
      label: scenario.name,
      value: toNumber(field(impact, window.FloorEngine.impactColumnForScenario("D", scenario.id))),
      seriesIndex: i
    })).filter((b) => b.value !== null)
  });
  return groups.filter((g) => g.bars.length > 0);
}

function getChartScale(groups) {
  const values = groups.flatMap((group) => group.bars.map((bar) => bar.value)).filter((value) => value !== null);
  const positives = values.filter((value) => value > 0);
  const negatives = values.filter((value) => value < 0).map((value) => Math.abs(value));
  const rawMaxPositive = positives.length ? Math.max(...positives) : 0;
  const rawMaxNegative = negatives.length ? Math.max(...negatives) : 0;
  const paddingFactor = 1.08;
  const maxPositive = rawMaxPositive * paddingFactor;
  const maxNegative = rawMaxNegative * paddingFactor;
  if (rawMaxPositive === 0 && rawMaxNegative === 0) {
    return { maxPositive: 1, maxNegative: 0, positiveZone: 100, negativeZone: 0, zeroBottom: 0 };
  }
  if (rawMaxNegative === 0) {
    return { maxPositive: maxPositive || 1, maxNegative: 0, positiveZone: 100, negativeZone: 0, zeroBottom: 0 };
  }
  if (rawMaxPositive === 0) {
    return { maxPositive: 0, maxNegative: maxNegative || 1, positiveZone: 0, negativeZone: 100, zeroBottom: 100 };
  }
  const total = maxPositive + maxNegative;
  const positiveZone = (maxPositive / total) * 100;
  const negativeZone = (maxNegative / total) * 100;
  return { maxPositive, maxNegative, positiveZone, negativeZone, zeroBottom: negativeZone };
}

function createModuleChartGroup(group, scale, groupIndex) {
  return `
    <div class="module-chart-group tone-${group.tone}" style="--group-index:${groupIndex};">
      <div class="module-chart-bars" style="--zero-line-bottom:${scale.zeroBottom}%;">
        <div class="module-chart-zero-line"></div>
        ${group.bars.map((bar, barIndex) => createModuleChartBar(group, bar, scale, barIndex)).join("")}
      </div>
      <div class="module-chart-group-label">
        <span${group.labelKey ? ` data-i18n="${group.labelKey}"` : ""}>${group.label}</span>
        <span class="module-chart-group-sub"${group.subKey ? ` data-i18n="${group.subKey}"` : ""}>${group.sub}</span>
      </div>
    </div>`;
}

function createModuleChartBar(group, bar, scale, barIndex) {
  const value = bar.value ?? 0;
  const minVisiblePct = 3;
  const positiveRaw = value > 0 && scale.maxPositive > 0
    ? (Math.abs(value) / scale.maxPositive) * scale.positiveZone : 0;
  const negativeRaw = value < 0 && scale.maxNegative > 0
    ? (Math.abs(value) / scale.maxNegative) * scale.negativeZone : 0;
  const positiveHeight = value > 0 ? Math.min(Math.max(positiveRaw, minVisiblePct), scale.positiveZone) : 0;
  const negativeHeight = value < 0 ? Math.min(Math.max(negativeRaw, minVisiblePct), scale.negativeZone) : 0;
  const barClass = `series-${bar.seriesIndex ?? 0}`;
  const positionStyle = value >= 0
    ? `height:${positiveHeight}%; bottom:calc(${scale.zeroBottom}% + 1px);`
    : `height:${negativeHeight}%; bottom:calc(${scale.zeroBottom}% - ${negativeHeight}% - 1px);`;
  const displayLabel = formatMetric(bar.value);
  return `
    <div class="module-chart-slot">
      <div class="module-chart-value-label ${value >= 0 ? "above" : "below"}">${displayLabel}</div>
      <div class="module-chart-tooltip ${value >= 0 ? "positive" : "negative"}">${displayLabel}</div>
      <div class="module-chart-bar ${value >= 0 ? "positive" : "negative"} ${barClass}"
        style="${positionStyle} --bar-index:${barIndex};"></div>
    </div>`;
}

function renderModuleChartLegend(selectedScenarios) {
  if (!selectedScenarios.length) return "";
  return `
    <div class="module-chart-legend">
      ${selectedScenarios.map((scenario, index) => `
        <div class="module-legend-chip">
          <span class="module-legend-dot" style="${getLegendDotStyle(index)}"></span>
          <span>${escapeHtml(scenario.name)}</span>
        </div>`).join("")}
    </div>`;
}

function getLegendDotStyle(index) {
  return `background: ${(SCENARIO_COLORS[index] || SCENARIO_COLORS[0]).grad};`;
}

function renderEmptyState(message) {
  dom.selectedProductType.textContent = "—";
  dom.selectedProductVariant.textContent = message;
  dom.issueDateValue.textContent = "—";
  dom.validToValue.textContent = "—";
  dom.productImage.removeAttribute("src");
  dom.productImage.style.display = "none";
  dom.productImagePlaceholder.style.display = "grid";
  dom.technicalGrid.classList.add("empty-grid");
  dom.technicalGrid.innerHTML = `<div class="dash-empty">${tL("dashboard.empty.technical", "Technical details will load here.")}</div>`;
  dom.scenarioList.classList.add("empty-grid");
  dom.scenarioList.innerHTML = `<div class="dash-empty">${tL("dashboard.empty.scenario", "Scenario details will appear here.")}</div>`;
  dom.scenarioPicker.innerHTML = "";
  dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
  dom.resultsLifecycleGrid.innerHTML = `<div class="dash-empty">${message}</div>`;
  if (dom.mainBarChart) {
    dom.mainBarChart.className = "module-bar-chart empty-grid";
    dom.mainBarChart.innerHTML = `<div class="dash-empty">${message}</div>`;
  }
  dom.exportPdfBtn.classList.add("disabled");
  dom.exportPdfBtn.setAttribute("aria-disabled", "true");
}

/* ── Theme ─────────────────────────────────────────────────────── */
function initTheme() {
  const saved = localStorage.getItem("other-lca-theme");
  applyTheme(saved || "dark");
}
function toggleTheme() {
  const next = state.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  localStorage.setItem("other-lca-theme", next);
}
function applyTheme(theme) {
  state.theme = theme;
  document.body.dataset.theme = theme;
  dom.themeLabel.textContent = theme === "dark" ? "Light" : "Dark";
}

/* ── PDF export — shared pdf-engine, same techItems/pattern as ceiling/boden ── */
async function exportPdf() {
  if (!window.LindnerPDF) {
    alert("PDF engine not loaded. Check that pdf-engine scripts are included in index.html.");
    return;
  }
  const product = findSelectedRecord(state.products);
  const impact = findSelectedRecord(state.impacts);
  const epdRecord = findEpdRecord(field(product, "Produkttyp"));
  if (!product || !impact) return;

  const family = field(product, "Produktfamilie");
  const type = field(product, "Produkttyp");
  const variant = field(product, "Produktvariante");
  const scenarios = getEffectiveScenarios(getAvailableScenarios(product).filter((s) => state.selectedScenarios.includes(s.id)));
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  await window.LindnerPDF.export({
    today,
    issueD: field(epdRecord, "Issue date") || "--",
    validD: field(epdRecord, "Valid to") || "--",
    titleLine1: type,
    titleLine2: variant,
    floorType: family,
    techItems: [
      ["Product family", family || "--"],
      ["Product type", type || "--"],
      ["Layer thickness", field(product, "Layer thickness") || "--"],
      ["Density", field(product, "Density") || "--"],
      ["Declared unit", field(product, "declared unit") || "--"]
    ],
    selected: scenarios,
    impact,
    getA1c4: (s) => getA1C4Total(window.FloorEngine.getImpact(impact, s.id)),
    getD: (s) => window.FloorEngine.getImpact(impact, s.id)["D"],
    getModule: (col, s) => window.FloorEngine.getImpact(impact, s.id)[col],
    getFixed: (col) => window.FloorEngine.getImpact(impact, 1)[col],
    buildModGroups: () => buildModuleChartGroups(impact, scenarios),
    getScenarioDesc: () => "",
    filename: `CarbonReport_${(type || "product").replace(/\s+/g, "_")}_${today.replace(/\s/g, "")}.pdf`
  });
}

/* ── ARIA context ──────────────────────────────────────────────── */
function buildOtherAriaContext() {
  return { page: "Other (other)", mode: "Lindner Products" };
}
