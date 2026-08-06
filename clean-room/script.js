const STEEL_EPD_FILE = "epd-nb-d-000-clean-room-placeholder--en.pdf";

const state = {
  products: [],
  filenames: [],
  scenarioInfo: [],   // ← ADD
  moduleInfo: [],  
  selectedScenarios: [],
  theme: "dark",
  expandedProductStage: false,
  expandedConstruction: false,
  expandedEndOfLife: false,
  expandedBenefits: false
};

const dom = {};

const COMMON_MODULES = [
  {
    key: "A1-A3",
    code: "A1-A3",
    title: "Product stage",
    desc: "Raw materials, transport and manufacturing.",
    area: "area-a13",
    tone: "tone-production",
    codeClass: "code-production"
  },
  {
    key: "A4",
    code: "A4",
    title: "Transport to site",
    desc: "Transport to construction site.",
    area: "area-a4",
    tone: "tone-construction",
    codeClass: "code-construction"
  },
  {
    key: "A5",
    code: "A5",
    title: "Installation",
    desc: "Assembly and installation.",
    area: "area-a5",
    tone: "tone-construction",
    codeClass: "code-construction"
  }
];

const SCENARIO_MODULES = [
  {
    base: "C1",
    code: "C1",
    title: "Deconstruction / demolition",
    desc: "Removal at end of life.",
    area: "area-c1",
    tone: "tone-endlife",
    codeClass: "code-endlife"
  },
  {
    base: "C2",
    code: "C2",
    title: "Transport",
    desc: "Transport after removal.",
    area: "area-c2",
    tone: "tone-endlife",
    codeClass: "code-endlife"
  },
  {
    base: "C3",
    code: "C3",
    title: "Waste processing",
    desc: "Sorting or processing before final treatment.",
    area: "area-c3",
    tone: "tone-endlife",
    codeClass: "code-endlife"
  },
  {
    base: "C4",
    code: "C4",
    title: "Disposal",
    desc: "Final disposal stage.",
    area: "area-c4",
    tone: "tone-endlife",
    codeClass: "code-endlife"
  }
];

/* ════════════════════════════════════════════════════════════════════
   Localization bridge (Stage 6C) — display labels only.
   Reuses existing catalog keys. Never touches data identifiers
   (key/code/base/field()), calculations, formatters, PDFs or CSVs.
   tL(key, fallback): returns the translation when loaded, else the
   original English literal — so rendering is unchanged if l10n is
   unavailable or a key/namespace is missing.
   ════════════════════════════════════════════════════════════════════ */
const L10N_STAGE_KEY = { "A1-A3": "a1a3", "A4": "a4", "A5": "a5", "C1": "c1", "C2": "c2", "C3": "c3", "C4": "c4" };
function tL(key, fallback, vars) {
  let s = (window.L10n && typeof window.L10n.has === "function" && window.L10n.has(key)) ? window.L10n.t(key, vars) : fallback;
  if (vars && typeof s === "string") {
    s = s.replace(/\{(\w+)\}/g, (m, n) => Object.prototype.hasOwnProperty.call(vars, n) ? String(vars[n]) : m);
  }
  return s;
}
(function loadL10nNamespaces(tries) {
  tries = tries || 0;
  if (window.L10n && typeof window.L10n.loadNamespace === "function") {
    window.L10n.loadNamespace("impact");
    window.L10n.loadNamespace("dashboard");
    // Scenario/module descriptions (getScenarioInfo/getModuleInfo etc.) are
    // pulled on demand from state.scenarioInfo/state.moduleInfo, not baked
    // into a persistent render - re-fetching on language change is enough
    // for the next popup/PDF export/lookup to show the right language,
    // no forced re-render needed.
    if (typeof window.L10n.on === "function") {
      window.L10n.on("change", () => { loadData(); });
    }
  } else if (tries < 50) {
    setTimeout(() => loadL10nNamespaces(tries + 1), 100);
  }
})();

document.addEventListener("DOMContentLoaded", async () => {
  cacheDom();
  bindEvents();
  
  initTheme();
  updateDashboardVisibility();
  await loadData();
  populateProductFamilies();
  renderEmptyState(tL("cleanroom.empty.choose_all", "Choose product family, product type and weight to load the dashboard."));
});

function cacheDom() {
  dom.productFamilySelect = document.getElementById("productFamilySelect");
  dom.productTypeSelect = document.getElementById("productTypeSelect");
  dom.gewichtSelect = document.getElementById("gewichtSelect");
  dom.selectionSummary = document.getElementById("selectionSummary");
  dom.mainLayout = document.querySelector("#lindnerView .main-layout");
  dom.welcomePanel = document.getElementById("welcomePanel");

  dom.epdDownloadBtn = document.getElementById("epdDownloadBtn");
  dom.reportDownloadBtn = document.getElementById("reportDownloadBtn");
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
  dom.moduleBarChart = document.getElementById("moduleBarChart");
  dom.bottomSection = document.getElementById("bottomSection");
  dom.exportPdfBtn = document.getElementById("exportPdfBtn");
}

function bindEvents() {
  dom.productFamilySelect.addEventListener("change", onProductFamilyChange);
  dom.productTypeSelect.addEventListener("change", onProductTypeChange);
  dom.gewichtSelect.addEventListener("change", onGewichtChange);
    if (dom.themeToggle) dom.themeToggle.addEventListener("click", toggleTheme);

  const exportBtn = document.getElementById("exportPdfBtn");
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      if (exportBtn.classList.contains("disabled")) return;
      const isCmp = document.getElementById("competitorTabBtn")?.getAttribute("aria-pressed") === "true";
      if (isCmp) exportCmpPdf(); else exportPdf();
    });
  }
  const cmpBtn = document.getElementById("competitorTabBtn");
  if (cmpBtn) {
    cmpBtn.addEventListener("click", () => {
      const isOpen = cmpBtn.getAttribute("aria-pressed") === "true";
      toggleCompetitorPanel(!isOpen);
    });
  }
  const lindnerTab = document.querySelector(".tool-tab:not(#competitorTabBtn)");
  if (lindnerTab) lindnerTab.addEventListener("click", () => toggleCompetitorPanel(false));

  [dom.epdDownloadBtn, dom.reportDownloadBtn].forEach((button) => {
    button.addEventListener("click", (event) => {
      if (button.classList.contains("disabled")) {
        event.preventDefault();
      }
    });
  });
}

function updateDashboardVisibility() {
  const ready = Boolean(
    dom.productFamilySelect.value &&
    dom.productTypeSelect.value &&
    dom.gewichtSelect.value
  );

  dom.selectionSummary.classList.toggle("hidden-until-ready", !ready);
  dom.mainLayout.classList.toggle("hidden-until-ready", !ready);
  if (dom.bottomSection) dom.bottomSection.classList.toggle("hidden-until-ready", !ready);
  // Welcome panel = inverse of dashboard (show only when NOT ready)
  if (dom.welcomePanel) dom.welcomePanel.classList.toggle("hidden-until-ready", ready);
}

async function loadData() {
  // Narrative content (scenario_info/module_info) is published one file
  // per language - scenario_info_en.csv/scenario_info_de.csv, module_info_
  // en.csv/module_info_de.csv - the legacy unsuffixed names no longer
  // exist. window.CO2Lang.activeLang() (platform/localization/
  // csv-language.js) is the one shared place every CO2 Compass module
  // resolves this, instead of each module carrying its own copy.
  const lang = window.CO2Lang.activeLang();
  try {
    const [products, filenames, scenarioInfo, moduleInfo] = await Promise.all([
      fetchCsv("products.csv"),
      fetchCsv("filename.csv"),
      fetchCsv(`scenario_info_${lang}.csv`).catch(() => []),
      fetchCsv(`module_info_${lang}.csv`).catch(() => [])
    ]);
    state.products = products;
    state.filenames = filenames;
    state.scenarioInfo = scenarioInfo;
    state.moduleInfo = moduleInfo;
  } catch (error) {
    console.error(error);
  }
}

async function fetchCsv(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}`);
  }
  const text = await response.text();
  return parseCsv(text);
}

function parseCsv(text) {
  const rows = csvToRows(text.replace(/^\uFEFF/, ""));
  if (!rows.length) return [];

  const headers = buildUniqueHeaders(rows[0]);

  return rows
    .slice(1)
    .filter((row) => row.some((cell) => normalizeText(cell) !== ""))
    .map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        record[header] = normalizeText(row[index] ?? "");
      });
      return record;
    });
}

function buildUniqueHeaders(rawHeaders) {
  const counts = {};
  return rawHeaders.map((header) => {
    const base = canonicalHeader(header);
    counts[base] = (counts[base] || 0) + 1;
    return counts[base] === 1 ? base : `${base}__${counts[base]}`;
  });
}

function csvToRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/\u00A0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanKeyText(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[®™]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalHeader(value) {
  return normalizeText(value).toLowerCase().replace(/\s+/g, "");
}

function field(record, key, occurrence = 1) {
  const base = canonicalHeader(key);
  const actualKey = occurrence === 1 ? base : `${base}__${occurrence}`;
  return record?.[actualKey] ?? "";
}

// toNumber/sumValues now come from platform/services/numeric.js, exposed
// as window.toNumber/window.sumValues by clean-room/index.html's module
// block (loaded before DOMContentLoaded, same bridge pattern as L10n).
function parseWeight(value) {
  // Extracts the leading number from "7.16 (1000×500)" → 7.16
  const m = String(value ?? "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function formatMetric(value) {
  const number = typeof value === "number" ? value : toNumber(value);
  if (number === null) return "—";

  const abs = Math.abs(number);
  if (abs === 0) return "0";
  if (abs >= 1000 || abs < 0.001) return number.toExponential(2);
  if (abs >= 100) return number.toFixed(1);
  if (abs >= 10) return number.toFixed(2);
  if (abs >= 1) return number.toFixed(2);
  return number.toFixed(3);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function uniqueSortedWeights(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => {
    const na = parseWeight(a);
    const nb = parseWeight(b);
    if (na !== null && nb !== null) return na - nb;
    return String(a).localeCompare(String(b));
  });
}

function sameWeight(a, b) {
  return cleanKeyText(a) === cleanKeyText(b);
}

function buildPath(...parts) {
  return parts
    .filter(Boolean)
    .flatMap((part) => String(part).split("/"))
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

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

function populateProductFamilies() {
  const families = uniqueSorted(state.products.map((row) => field(row, "Produktfamilie")));
  setOptions(dom.productFamilySelect, families, tL("cleanroom.option.select_product_family", "Select product family"), true);
  setOptions(dom.productTypeSelect, [], tL("cleanroom.option.select_product_type", "Select product type"), false);
  setOptions(dom.gewichtSelect, [], tL("cleanroom.option.select_weight", "Select weight"), false);
}

function resetExpansionState() {
  state.expandedProductStage = false;
  state.expandedConstruction = false;
  state.expandedEndOfLife = false;
  state.expandedBenefits = false;
}

function onProductFamilyChange() {
  const family = dom.productFamilySelect.value;

  state.selectedScenarios = [];
  resetExpansionState();

  setOptions(dom.gewichtSelect, [], tL("cleanroom.option.select_weight", "Select weight"), false);

  if (!family) {
    setOptions(dom.productTypeSelect, [], tL("cleanroom.option.select_product_type", "Select product type"), false);
    updateSelectionSummary();
    updateDashboardVisibility();
    renderEmptyState(tL("cleanroom.empty.choose_all", "Choose product family, product type and weight to load the dashboard."));
    return;
  }

  const productTypes = uniqueSorted(
    state.products
      .filter((row) => cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family))
      .map((row) => field(row, "Produkttyp"))
  );

  setOptions(dom.productTypeSelect, productTypes, tL("cleanroom.option.select_product_type", "Select product type"), true);
  updateSelectionSummary();
  updateDashboardVisibility();
  renderEmptyState(tL("cleanroom.empty.family_selected", "Product family selected. Choose a product type."));
}

function onProductTypeChange() {
  const family = dom.productFamilySelect.value;
  const productType = dom.productTypeSelect.value;

  state.selectedScenarios = [];
  resetExpansionState();

  if (!family || !productType) {
    setOptions(dom.gewichtSelect, [], tL("cleanroom.option.select_weight", "Select weight"), false);
    updateSelectionSummary();
    updateDashboardVisibility();
    renderEmptyState(tL("cleanroom.empty.choose_weight", "Choose a weight to continue."));
    return;
  }

  const gewichte = uniqueSortedWeights(
    state.products
      .filter(
        (row) =>
          cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family) &&
          cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(productType)
      )
      .map((row) => field(row, "Gewicht"))
  );

  setOptions(dom.gewichtSelect, gewichte, tL("cleanroom.option.select_weight", "Select weight"), true);
  updateSelectionSummary();
  updateDashboardVisibility();
  renderEmptyState(tL("cleanroom.empty.type_selected", "Product type selected. Choose a weight."));
}

function onGewichtChange() {
  updateSelectionSummary();
  updateDashboardVisibility();

  if (!dom.gewichtSelect.value) {
    renderEmptyState(tL("cleanroom.empty.choose_weight", "Choose a weight to continue."));
    return;
  }

  const record = findSelectedProductRecord();
  console.log("Selected weight:", dom.gewichtSelect.value);   // ← ADD
  console.log("Found record:", record);  
  if (!record) {
    renderEmptyState(tL("cleanroom.empty.no_match", "No matching product was found for the selected combination."));
    return;
  }

  resetExpansionState();
  state.selectedScenarios = getAvailableScenarios().map((scenario) => scenario.id);
  renderDashboard();
}

function findSelectedProductRecord() {
  const family = dom.productFamilySelect.value;
  const productType = dom.productTypeSelect.value;
  const gewicht = dom.gewichtSelect.value;

  return state.products.find(
    (row) =>
      cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family) &&
      cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(productType) &&
      sameWeight(field(row, "Gewicht"), gewicht)
  );
}

function findFilenameRecord() {
  const family = dom.productFamilySelect.value;
  const productType = dom.productTypeSelect.value;
  const gewicht = dom.gewichtSelect.value;

  return state.filenames.find(
    (row) =>
      cleanKeyText(field(row, "Produktfamilie")) === cleanKeyText(family) &&
      cleanKeyText(field(row, "Produkttyp")) === cleanKeyText(productType) &&
      sameWeight(field(row, "Gewicht"), gewicht)
  );
}

function scenarioHasData(record, scenarioId) {
  // A scenario "exists" for a record when at least one of its impact modules
  // has a real value under that scenario's columns (unsuffixed for id 1,
  // .1/"/1"-suffixed for id 2). Checking actual data - not just whether a
  // "Scenario N" label happens to be filled in - is what lets legacy Clean
  // Room products (no Scenario columns at all, but real numbers in every
  // .1/"/1" column) keep showing both scenarios, while new products that
  // only ever populate scenario 1's columns correctly show just one.
  if (!record) return false;
  return ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"].some(
    (base) => getScenarioModuleValue(record, base, scenarioId) !== null
  );
}

function getAvailableScenarios() {
  // Data-driven, matching the "Scenario 1"/"Scenario 2" column pattern already
  // used by boden/wall/other/competitor: label comes from the CSV when
  // present, falling back to the original hardcoded "Recycling"/"Reuse"
  // strings otherwise. Only scenarios with real underlying data (see
  // scenarioHasData above) are returned, exactly like the other modules'
  // .filter(Boolean) - so every product already in Clean Room today (which
  // has real numbers for both scenarios) still shows both, and a product
  // with data for only one scenario shows only one: no button, legend entry,
  // graph series or summary card for the missing one.
  //
  // Scenario 2 is intentionally left empty in products.csv for the Glass
  // partition walls family (Multiclean CLVT/CPH/LVT 437): the imported EPD
  // data models exactly one end-of-life scenario ("100% landfilling"). If a
  // second scenario's data becomes available later, populating the
  // "Scenario 2" column (plus the matching .1/"/1"-suffixed impact columns)
  // is enough - no code change needed here.
  const record = findSelectedProductRecord();
  const productType = record ? field(record, "Produkttyp") : "";
  return [
    { id: 1, name: scenarioDisplayName(productType, 1, (record && field(record, "Scenario 1")) || "Recycling"), emoji: "🔄" },
    { id: 2, name: scenarioDisplayName(productType, 2, (record && field(record, "Scenario 2")) || "Reuse"), emoji: "♻️" }
  ].filter((scenario) => scenarioHasData(record, scenario.id));
}

// The displayed Scenario Name comes from the active-language
// scenario_info_<lang>.csv (matched by position, see getScenarioInfoRow),
// not from products.csv - products.csv is language-independent by design
// and its "Scenario 1"/"Scenario 2" text is only the fallback for a
// position scenario_info_<lang>.csv doesn't have a row for yet (German
// content is still being filled in product by product).
function scenarioDisplayName(productType, position, fallbackName) {
  const row = getScenarioInfoRow(productType, position);
  const localized = row && field(row, "scenario_name");
  return localized || fallbackName;
}

function getScenarioModuleValue(record, base, scenarioId) {
  if (!record) return null;

  if (scenarioId === 1) {
    return toNumber(field(record, base));
  }

  switch (base) {
    case "A1-A3":
      return toNumber(field(record, "A1-A3", 2));
    case "A4":
      return toNumber(field(record, "A4", 2));
    case "A5":
      return toNumber(field(record, "A5", 2));
    case "C1":
      return toNumber(field(record, "C1", 2));
    case "C2":
      return toNumber(field(record, "C2/1"));
    case "C3":
      return toNumber(field(record, "C3/1"));
    case "C4":
      return toNumber(field(record, "C4/1"));
    case "D":
      return toNumber(field(record, "D/1"));
    default:
      return null;
  }
}

function getDisplayCommonValue(record, base, selectedScenarios) {
  const preferredScenarioId = selectedScenarios[0]?.id ?? 1;
  return getScenarioModuleValue(record, base, preferredScenarioId);
}

function getScenarioTotalA1C4(record, scenarioId) {
  return sumValues([
    getScenarioModuleValue(record, "A1-A3", scenarioId),
    getScenarioModuleValue(record, "A4", scenarioId),
    getScenarioModuleValue(record, "A5", scenarioId),
    getScenarioModuleValue(record, "C1", scenarioId),
    getScenarioModuleValue(record, "C2", scenarioId),
    getScenarioModuleValue(record, "C3", scenarioId),
    getScenarioModuleValue(record, "C4", scenarioId)
  ]);
}

function renderDashboard() {
  const record = findSelectedProductRecord();
  const filenameRecord = findFilenameRecord();
  const scenarios = getAvailableScenarios();

  if (!record) {
    renderEmptyState(tL("cleanroom.empty.no_match", "No matching product was found for the selected combination."));
    return;
  }

  if (!state.selectedScenarios.length) {
    state.selectedScenarios = scenarios.map((scenario) => scenario.id);
  }

  renderDownloads(filenameRecord);
  renderProductOverview(record);
  renderTechnicalDetails(record);
  renderScenarios(scenarios);
  renderResults(record, scenarios);

  if (dom.exportPdfBtn) {
    dom.exportPdfBtn.classList.remove("disabled");
    dom.exportPdfBtn.setAttribute("aria-disabled", "false");
  }
}

function renderDownloads(filenameRecord) {
  const epdHref = buildPath(STEEL_EPD_FILE);
  const lcaFile = filenameRecord ? field(filenameRecord, "lca-specific") : "";
  const reportHref = lcaFile ? buildPath("lca-specific", lcaFile) : "";

  setLinkState(dom.epdDownloadBtn, epdHref);
  setLinkState(dom.reportDownloadBtn, reportHref);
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

function renderProductOverview(record) {
  const family = field(record, "Produktfamilie");
  const productType = field(record, "Produkttyp");
  const gewicht = field(record, "Gewicht");

  dom.selectedProductType.textContent = productType || "—";
  dom.selectedProductVariant.textContent = `${family || "—"} · ${gewicht || "—"}`;

  dom.issueDateValue.textContent = "20.08.2025";
  dom.validToValue.textContent = "19.08.2030";

  // Per-record "image" column, same mechanism as the Partition Wall module
  // (field(record, "image") -> buildPath(...)). Falls back to the original
  // "<family>.png" convention when a record has no "image" value, so the two
  // existing Clean Room families (which have no such column) are unaffected.
  const imageName = field(record, "image") || `${family}.png`;
  const imagePath = imageName ? buildPath(imageName) : "";

  dom.productImage.style.display = "none";
  dom.productImagePlaceholder.style.display = "grid";
  dom.productImagePlaceholder.textContent = "Product image will appear here";

  if (!imagePath) {
    dom.productImage.removeAttribute("src");
    return;
  }

  dom.productImage.onload = () => {
    dom.productImage.style.display = "block";
    dom.productImagePlaceholder.style.display = "none";
  };

  dom.productImage.onerror = () => {
    dom.productImage.style.display = "none";
    dom.productImagePlaceholder.style.display = "grid";
    dom.productImagePlaceholder.textContent = "Product image will appear here";
  };

  dom.productImage.src = imagePath;
}

function renderTechnicalDetails(record) {
  const items = [
    {
      label: "Weight (kg/m²)",
      value: field(record, "Gewicht")
    }
  ];

  dom.technicalGrid.className = "metrics-grid single-metric";
  dom.technicalGrid.innerHTML = items
    .map(
      (item) => `
        <div class="metric-box">
          <div>
            <span class="metric-label">${item.label}</span>
            <div class="metric-value">${item.value || "—"}</div>
          </div>
        </div>
      `
    )
    .join("");
}

function renderScenarios(scenarios) {
  const record = findSelectedProductRecord();
  const productType = record ? field(record, "Produkttyp") : "";

  dom.scenarioList.classList.remove("empty-grid");
  dom.scenarioList.innerHTML = scenarios
    .map((scenario) => {
      const active = state.selectedScenarios.includes(scenario.id);
      const hasInfo = !!getScenarioInfo(productType, scenario.id);
      return `
        <div class="scenario-info-card ${active ? "selected" : ""}">
          <div class="scenario-title-row">
            <div class="scenario-name">${scenario.emoji} ${scenario.name}</div>
            ${hasInfo ? `<button class="info-icon-btn" data-scenario-id="${scenario.id}" data-scenario-name="${escapeHtml(scenario.name)}" data-product-type="${escapeHtml(productType)}" aria-label="Learn more">
              <svg viewBox="0 0 20 20" fill="none" width="16" height="16"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><text x="10" y="14.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Helvetica,Arial,sans-serif">i</text></svg>
            </button>` : ""}
          </div>
        </div>`;
    })
    .join("");

  dom.scenarioList.querySelectorAll(".info-icon-btn[data-scenario-id]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const scenarioId = Number(btn.dataset.scenarioId);
      const name = btn.dataset.scenarioName;
      const pType = btn.dataset.productType;
      const desc = getScenarioInfo(pType, scenarioId);
      const scenario = scenarios.find(s => s.id === scenarioId);
      if (desc) openInfoPopup(name, scenario?.emoji || "i", "info-badge-scenario", `<p>${desc}</p>`);
    });
  });

  dom.scenarioPicker.innerHTML = scenarios
    .map((scenario) => {
      const active = state.selectedScenarios.includes(scenario.id);
      return `
        <button type="button" class="scenario-filter-btn ${active ? "active" : ""}" data-scenario-id="${scenario.id}">
          ${scenario.emoji} ${scenario.name}
        </button>`;
    })
    .join("");

  dom.scenarioPicker.querySelectorAll("[data-scenario-id]").forEach((button) => {
    button.addEventListener("click", () => toggleScenarioSelection(Number(button.dataset.scenarioId), scenarios));
  });
}
function toggleScenarioSelection(scenarioId, scenarios) {
  const selected = new Set(state.selectedScenarios);

  if (selected.has(scenarioId)) {
    if (selected.size === 1) return;
    selected.delete(scenarioId);
  } else {
    selected.add(scenarioId);
  }

  state.selectedScenarios = scenarios
    .map((scenario) => scenario.id)
    .filter((id) => selected.has(id));

  renderDashboard();
}

function renderResults(record, scenarios) {
  if (!record) {
    dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
    dom.resultsLifecycleGrid.innerHTML = `<div class="empty-panel">${tL("cleanroom.empty.no_result_data", "No matching result data found.")}</div>`;
    dom.moduleBarChart.className = "module-bar-chart empty-grid";
    dom.moduleBarChart.innerHTML = `<div class="empty-panel">${tL("cleanroom.empty.no_graph_data", "No graph data available.")}</div>`;
    return;
  }

  const selectedScenarios = scenarios.filter((scenario) => state.selectedScenarios.includes(scenario.id));
  const parts = [];

  parts.push(
    createExpandableSummaryTile({
      area: "area-a13",
      tone: "tone-production",
      codeClass: "code-production",
      code: "A1-A3",
      title: tL("impact.stage.a1a3", "Product stage"),
      value: getDisplayCommonValue(record, "A1-A3", selectedScenarios),
      desc: tL("impact.desc.a1a3", "Raw materials, transport and manufacturing."),
      expanded: state.expandedProductStage,
      toggleTarget: "productStage"
    })
  );

  if (state.expandedConstruction) {
    parts.push(createSingleCommonTile(COMMON_MODULES[1], record, selectedScenarios, "construction"));
    parts.push(createSingleCommonTile(COMMON_MODULES[2], record, selectedScenarios, "construction"));
  } else {
    parts.push(
      createExpandableSummaryTile({
        area: "area-construction",
        tone: "tone-construction",
        codeClass: "code-construction",
        code: "A4-A5",
        title: tL("impact.group.construction", "Construction stage"),
        value: sumValues([
          getDisplayCommonValue(record, "A4", selectedScenarios),
          getDisplayCommonValue(record, "A5", selectedScenarios)
        ]),
        desc: "Transport to site and installation.",
        expanded: false,
        toggleTarget: "construction"
      })
    );
  }

  if (state.expandedEndOfLife) {
    parts.push(
      ...SCENARIO_MODULES.map((module) =>
        createScenarioTile(module, record, selectedScenarios, "endOfLife")
      )
    );
  } else {
    parts.push(createEndOfLifeSummaryTile(record, selectedScenarios));
  }

  parts.push(createBenefitsTile(record, selectedScenarios));
  parts.push(createTotalTile(record, selectedScenarios));

  dom.resultsLifecycleGrid.className = `results-lifecycle-grid ${getResultsGridMode()}`;
  dom.resultsLifecycleGrid.innerHTML = parts.join("");
  bindResultInfoEvents(record, scenarios);
  function bindResultInfoEvents(record, scenarios) {
  const productType = record ? field(record, "Produkttyp") : "";
  dom.resultsLifecycleGrid.querySelectorAll(".tile-info-btn[data-module]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const module = btn.dataset.module;
      const general = getModuleInfo(productType, module);
      const sub = getModuleSubInfo(productType);
      let body = "";
      if (cleanKeyText(module) === "a1-a3" && sub) {
        const subs = [
          { code: "A1", label: tL("impact.sub.a1", "Raw material supply"), desc: sub.a1 },
          { code: "A2", label: tL("impact.sub.a2", "Transport to manufacturer"), desc: sub.a2 },
          { code: "A3", label: tL("impact.sub.a3", "Manufacturing"), desc: sub.a3 }
        ];
        body = (general ? `<p>${general}</p>` : "") + subs.filter(s => s.desc).map(s => `
          <div class="popup-sub-row"><div class="popup-sub-head">
            <span class="result-code code-production popup-sub-badge">${s.code}</span>
            <span class="popup-sub-label">${s.label}</span></div>
            <p class="popup-scenario-desc">${s.desc}</p></div>`).join("");
      } else if (["C1","C2","C3","C4","D"].includes(module)) {
        const active = scenarios.filter(s => state.selectedScenarios.includes(s.id));
        body = (general ? `<p>${general}</p>` : "") + active.map(s => {
          const d = getModuleScenarioDesc(productType, module, s.id);
          return d ? `<div class="popup-scenario-row"><span class="popup-scenario-label">${escapeHtml(s.name)}</span><p class="popup-scenario-desc">${d}</p></div>` : "";
        }).filter(Boolean).join("");
      } else {
        body = general ? `<p>${general}</p>` : "";
      }
      if (!body) return;
      const badgeMap = { "A1-A3":"code-production","A4":"code-construction","A5":"code-construction","C1":"code-endlife","C2":"code-endlife","C3":"code-endlife","C4":"code-endlife","D":"code-benefits" };
      openInfoPopup(btn.dataset.title || module, module, `result-code ${badgeMap[module] || "code-total"}`, body);
    });
  });
}

  bindResultToggleEvents();
  renderModuleBarChart(record, selectedScenarios);
}

function getResultsGridMode() {
  if (state.expandedConstruction && state.expandedEndOfLife) return "mode-both-expanded";
  if (state.expandedConstruction && !state.expandedEndOfLife) return "mode-construction-expanded";
  if (!state.expandedConstruction && state.expandedEndOfLife) return "mode-eol-expanded";
  return "mode-collapsed";
}

function bindResultToggleEvents() {
  dom.resultsLifecycleGrid.querySelectorAll("[data-toggle-target]").forEach((element) => {
    element.addEventListener("click", () => {
      const target = element.dataset.toggleTarget;

      if (target === "productStage") {
        state.expandedProductStage = !state.expandedProductStage;
      } else if (target === "construction") {
        state.expandedConstruction = !state.expandedConstruction;
      } else if (target === "endOfLife") {
        state.expandedEndOfLife = !state.expandedEndOfLife;
      } else if (target === "benefits") {
        state.expandedBenefits = !state.expandedBenefits;
      }

      const record = findSelectedProductRecord();
      renderResults(record, getAvailableScenarios());
    });
  });
}

function createExpandableSummaryTile({
  area,
  tone,
  codeClass,
  code,
  title,
  value,
  desc,
  expanded,
  toggleTarget
}) {
  return `
    <div class="result-tile ${area} ${tone} toggle-tile ${expanded ? "is-open" : ""}" data-toggle-target="${toggleTarget}">
      <div class="result-head">
        <div>
          <h4 class="result-title">${title}</h4>
        </div>
        <div class="result-head-right">${infoBtn(code, title)}<span class="result-code ${codeClass}">${code}</span></div>
      </div>

      <div class="single-value">${formatMetric(value)}</div>

      <div class="tile-detail ${expanded ? "show" : ""}">
        <p class="result-desc detail-desc">${desc}</p>
      </div>
    </div>
  `;
}

function createSingleCommonTile(module, record, selectedScenarios, toggleTarget = "") {
  const isToggle = Boolean(toggleTarget);
  const value = getDisplayCommonValue(record, module.key, selectedScenarios);

  return `
    <div class="result-tile ${module.area} ${module.tone} tile-appearing ${isToggle ? "toggle-tile" : ""}" ${isToggle ? `data-toggle-target="${toggleTarget}"` : ""}>
      <div class="result-head">
        <div>
          <h4 class="result-title">${tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title)}</h4>
          <p class="result-desc">${tL("impact.desc." + L10N_STAGE_KEY[module.code], module.desc)}</p>
        </div>
        <div class="result-head-right">${infoBtn(module.code, tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title))}<span class="result-code ${module.codeClass}">${module.code}</span></div>
      </div>
      <div class="single-value">${formatMetric(value)}</div>
    </div>
  `;
}

function createEndOfLifeSummaryTile(record, selectedScenarios) {
  const rows = selectedScenarios
    .map((scenario) => {
      const total = sumValues([
        getScenarioModuleValue(record, "C1", scenario.id),
        getScenarioModuleValue(record, "C2", scenario.id),
        getScenarioModuleValue(record, "C3", scenario.id),
        getScenarioModuleValue(record, "C4", scenario.id)
      ]);

      return {
        name: scenario.name,
        emoji: scenario.emoji,
        value: total
      };
    })
    .filter((row) => row.value !== null);

  return `
    <div class="result-tile area-eol tone-endlife toggle-tile" data-toggle-target="endOfLife">
      <div class="result-head">
        <div>
          <h4 class="result-title">${tL("impact.group.endlife", "End of life stage")}</h4>
        </div>
        <div class="result-head-right">${infoBtn("C1", tL("impact.group.endlife", "End of life stage"))}<span class="result-code code-endlife">C1-C4</span></div>
      </div>

      <div class="compare-stack">
        ${createScenarioValueLines(rows)}
      </div>
    </div>
  `;
}

function createBenefitsTile(record, selectedScenarios) {
  const rows = selectedScenarios
    .map((scenario) => ({
      name: scenario.name,
      emoji: scenario.emoji,
      value: getScenarioModuleValue(record, "D", scenario.id)
    }))
    .filter((row) => row.value !== null);

  return `
    <div class="result-tile area-d tone-benefits toggle-tile ${state.expandedBenefits ? "is-open" : ""}" data-toggle-target="benefits">
      <div class="result-head">
        <div>
          <h4 class="result-title">${tL("impact.benefit_d", "Benefits beyond life cycle stage")}</h4>
        </div>
        <div class="result-head-right">${infoBtn("D", tL("impact.benefit_d", "Benefits beyond life cycle stage"))}<span class="result-code code-benefits">D</span></div>
      </div>

      <div class="compare-stack">
        ${createScenarioValueLines(rows)}
      </div>

      <div class="tile-detail ${state.expandedBenefits ? "show" : ""}">
        <p class="result-desc detail-desc">Potential benefits or loads beyond the system boundary.</p>
      </div>
    </div>
  `;
}

function createScenarioValueLines(rows) {
  const maxAbs = Math.max(...rows.map((row) => Math.abs(row.value)), 1);

  return rows.length
    ? rows
        .map((row) => {
          const width = (Math.abs(row.value) / maxAbs) * 100;
          const type = row.value >= 0 ? "positive" : "negative";

          return `
            <div class="compare-line">
              <div class="compare-meta">
                <span>${row.emoji} ${row.name}</span>
                <strong>${formatMetric(row.value)}</strong>
              </div>
              <div class="bar-track">
                <div class="bar-fill ${type}" style="--w:${width}"></div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="empty-panel">${tL("cleanroom.empty.no_data", "No data")}</div>`;
}

function createScenarioTile(module, record, selectedScenarios, toggleTarget = "") {
  const rows = selectedScenarios
    .map((scenario) => ({
      name: scenario.name,
      emoji: scenario.emoji,
      value: getScenarioModuleValue(record, module.base, scenario.id)
    }))
    .filter((row) => row.value !== null);

  const isToggle = Boolean(toggleTarget);

  return `
    <div class="result-tile ${module.area} ${module.tone} tile-appearing ${isToggle ? "toggle-tile" : ""}" ${isToggle ? `data-toggle-target="${toggleTarget}"` : ""}>
      <div class="result-head">
        <div>
          <h4 class="result-title">${tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title)}</h4>
          <p class="result-desc">${tL("impact.desc." + L10N_STAGE_KEY[module.code], module.desc)}</p>
        </div>
        <div class="result-head-right">${infoBtn(module.code, tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title))}<span class="result-code ${module.codeClass}">${module.code}</span></div>
      </div>

      <div class="compare-stack">
        ${createScenarioValueLines(rows)}
      </div>
    </div>
  `;
}

function createTotalTile(record, selectedScenarios) {
  const cards = selectedScenarios
    .map((scenario) => {
      const value = getScenarioTotalA1C4(record, scenario.id);
      return `
        <div class="total-card">
          <span>${scenario.emoji} ${scenario.name}</span>
          <strong>${formatMetric(value)}</strong>
        </div>
      `;
    })
    .join("");

  return `
    <div class="result-tile area-total tone-total">
      <div class="result-head">
        <div>
          <h4 class="result-title">${tL("cleanroom.total.title", "A1-C4 Total")} (kg/m²)</h4>
          <p class="result-desc">${tL("cleanroom.total.desc_lindner", "Combined result up to end of life for the selected scenarios.")}</p>
        </div>
        <span class="result-code code-total">A1-C4</span>
      </div>

      <div class="total-grid">
        ${cards || `<div class="empty-panel">${tL("cleanroom.empty.no_total", "No total values available.")}</div>`}
      </div>
    </div>
  `;
}

function renderEmptyState(message) {
  dom.selectedProductType.textContent = "—";
  dom.selectedProductVariant.textContent = message;
  dom.issueDateValue.textContent = "—";
  dom.validToValue.textContent = "—";

  dom.productImage.removeAttribute("src");
  dom.productImage.style.display = "none";
  dom.productImagePlaceholder.style.display = "grid";
  dom.productImagePlaceholder.textContent = tL("dashboard.product.image_placeholder", "Product image will appear here");

  dom.technicalGrid.className = "metrics-grid empty-grid";
  dom.technicalGrid.innerHTML = `<div class="empty-panel">${tL("cleanroom.placeholder.technical_load", "Technical details will load here.")}</div>`;

  dom.scenarioList.className = "scenario-list empty-grid";
  dom.scenarioList.innerHTML = `<div class="empty-panel">${tL("cleanroom.placeholder.scenario_appear", "Scenario details will appear here.")}</div>`;
  dom.scenarioPicker.innerHTML = "";

  dom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
  dom.resultsLifecycleGrid.innerHTML = `<div class="empty-panel">${message}</div>`;

  dom.moduleBarChart.className = "module-bar-chart empty-grid";
  dom.moduleBarChart.innerHTML = `<div class="empty-panel">${message}</div>`;

  setLinkState(dom.epdDownloadBtn, "");
  setLinkState(dom.reportDownloadBtn, "");
}

function updateSelectionSummary() {
  const family = dom.productFamilySelect.value;
  const productType = dom.productTypeSelect.value;
  const gewicht = dom.gewichtSelect.value;

  if (!family || !productType || !gewicht) return;

  dom.selectionSummary.textContent = tL("cleanroom.summary.loaded_config", `Loaded configuration: ${family} · ${productType} · ${gewicht}`, { family, productType, gewicht });
}

function renderModuleBarChart(record, selectedScenarios) {
  const chart = dom.moduleBarChart;
  if (!record || !chart) {
    chart.className = "module-bar-chart empty-grid";
    chart.innerHTML = `<div class="empty-panel">${tL("cleanroom.empty.no_graph_data", "No graph data available.")}</div>`;
    return;
  }
  if (!state.chartView) state.chartView = "modules";
  if (!state.chartDisplayMode) state.chartDisplayMode = "values";

  // Value accessor for Lindner side (clean-room format)
  const getVal = (key, s) => {
    if (key === "(A1-C4)") return getScenarioTotalA1C4(record, s.id);
    return getScenarioModuleValue(record, key, s.id);
  };

  const dispToggle = `
    <div class="chart-disp-toggle">
      <button class="chart-disp-btn ${state.chartDisplayMode === "values" ? "active" : ""}" data-disp="values">Values</button>
      <button class="chart-disp-btn ${state.chartDisplayMode === "percent" ? "active" : ""}" data-disp="percent">%</button>
    </div>`;

  if (state.chartView === "modules") {
    const allGroups = buildModuleChartGroups(record, selectedScenarios);
    const modPills = allGroups.map(g => `
      <button class="chart-mod-btn ${!state.activeModules || state.activeModules.has(g.key) ? "active" : ""}"
        data-mod-key="${g.key}" title="${g.sub}">${g.label}</button>`).join("");

    if (state.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${_renderModulePieChartsBase(selectedScenarios, "xpie", getVal)}`;
      _bindExplodingPie(chart);
      return;
    }

    let groups = allGroups;
    if (state.activeModules) groups = groups.filter(g => state.activeModules.has(g.key));
    if (!groups.length) {
      chart.className = "module-bar-chart empty-grid";
      chart.innerHTML = `<div class="empty-panel">${tL("cleanroom.empty.no_graph_data", "No graph data available.")}</div>`;
      return;
    }
    const scale = getChartScale(groups);
    chart.className = "module-bar-chart";
    chart.innerHTML = `
      <div class="chart-controls-row"><div class="chart-mod-selector">${modPills}</div>${dispToggle}</div>
      ${renderModuleChartLegend(selectedScenarios)}
      <div class="module-chart-canvas">
        <div class="module-chart-plot">
          ${groups.map((g, i) => createModuleChartGroup(g, scale, i)).join("")}
        </div>
        <div class="module-chart-note">${tL("cleanroom.chart.note_filter_full", "Click module buttons above to filter. Graph reflects expanded/collapsed tiles.")}</div>
      </div>`;
  } else if (state.chartView === "a1c4") {
    if (state.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${renderModuleChartLegend(selectedScenarios)}
        ${_renderDonutRingsSavedBase(selectedScenarios,
          s => getScenarioTotalA1C4(record, s.id),
          s => getScenarioModuleValue(record, "D", s.id))}`;
    } else {
      const a1c4Group = {
        key: "A1-C4", label: "A1-C4", sub: tL("impact.total", "Total"), tone: "total",
        bars: selectedScenarios.map((s, i) => ({ label: s.name, seriesIndex: i, value: getScenarioTotalA1C4(record, s.id) })).filter(b => b.value !== null)
      };
      const dGroup = {
        key: "D", label: "D", sub: tL("impact.benefit_module_d", "Benefit (Module D)"), tone: "benefits",
        bars: selectedScenarios.map((s, i) => ({ label: s.name, seriesIndex: i, value: getScenarioModuleValue(record, "D", s.id) })).filter(b => b.value !== null)
      };
      const netGroup = {
        key: "Net", label: tL("impact.net_carbon", "Net Carbon"), sub: tL("impact.a1c4_plus_d", "A1-C4 + D"), tone: "total",
        bars: selectedScenarios.map((s, i) => {
          const a = getScenarioTotalA1C4(record, s.id);
          const d = getScenarioModuleValue(record, "D", s.id);
          const net = sumValues([a !== null ? String(a) : null, d !== null ? String(d) : null]);
          return { label: s.name, seriesIndex: i, value: net };
        }).filter(b => b.value !== null)
      };
      const groups = [a1c4Group, dGroup, netGroup].filter(g => g.bars.length > 0);
      const scale = getChartScale(groups);
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${renderModuleChartLegend(selectedScenarios)}
        <div class="module-chart-canvas">
          <div class="module-chart-plot chart-plot-wide">
            ${groups.map((g, i) => createModuleChartGroup(g, scale, i)).join("")}
          </div>
          <div class="module-chart-note">${tL("impact.chart_note", "A1-C4 total · Module D benefit · Net Carbon (A1-C4 + D) per scenario.")}</div>
        </div>`;
    }
  }
}
function buildModuleChartGroups(record, selectedScenarios) {
  const groups = [];
  const eolMap = { C1: "Deconstruction", C2: "Transport", C3: "Waste processing", C4: "Disposal" };

// A1-A3 — scenario-independent value, shown per scenario (two bars)
groups.push({
  key: "A1-A3", label: "A1-A3", sub: tL("impact.stage.a1a3", "Product stage"), tone: "production",
  bars: selectedScenarios.map((s, i) => ({
    label: s.name,
    value: toNumber(field(record, "A1-A3")),   // ← scenario-1 column only, same for all
    seriesIndex: i
  })).filter(b => b.value !== null)
});

// A4
groups.push({
  key: "A4", label: "A4", sub: tL("impact.stage.a4", "Transport to site"), tone: "construction",
  bars: selectedScenarios.map((s, i) => ({
    label: s.name,
    value: toNumber(field(record, "A4")),
    seriesIndex: i
  })).filter(b => b.value !== null)
});

// A5
groups.push({
  key: "A5", label: "A5", sub: tL("impact.stage.a5", "Installation"), tone: "construction",
  bars: selectedScenarios.map((s, i) => ({
    label: s.name,
    value: toNumber(field(record, "A5")),
    seriesIndex: i
  })).filter(b => b.value !== null)
});

  // C1–C4 individual, scenario-dependent
  ["C1", "C2", "C3", "C4"].forEach(base => {
    groups.push({
      key: base, label: base, sub: eolMap[base], tone: "endlife",
      bars: selectedScenarios.map((s, i) => ({
        label: s.name, value: getScenarioModuleValue(record, base, s.id), seriesIndex: i
      })).filter(b => b.value !== null)
    });
  });

  // D
  groups.push({
    key: "D", label: "D", sub: tL("impact.benefit_d_short", "Benefits beyond"), tone: "benefits",
    bars: selectedScenarios.map((s, i) => ({
      label: s.name, value: getScenarioModuleValue(record, "D", s.id), seriesIndex: i
    })).filter(b => b.value !== null)
  });

  return groups.filter(g => g.bars.length > 0);
}

function getChartScale(groups) {
  const values = groups
    .flatMap((group) => group.bars.map((bar) => bar.value))
    .filter((value) => value !== null);

  const positives = values.filter((value) => value > 0);
  const negatives = values.filter((value) => value < 0).map((value) => Math.abs(value));

  const rawMaxPositive = positives.length ? Math.max(...positives) : 0;
  const rawMaxNegative = negatives.length ? Math.max(...negatives) : 0;
  const paddingFactor = 1.08;

  const maxPositive = rawMaxPositive * paddingFactor;
  const maxNegative = rawMaxNegative * paddingFactor;

  if (rawMaxPositive === 0 && rawMaxNegative === 0) {
    return {
      maxPositive: 1,
      maxNegative: 0,
      positiveZone: 100,
      negativeZone: 0,
      zeroBottom: 0
    };
  }

  if (rawMaxNegative === 0) {
    return {
      maxPositive: maxPositive || 1,
      maxNegative: 0,
      positiveZone: 100,
      negativeZone: 0,
      zeroBottom: 0
    };
  }

  if (rawMaxPositive === 0) {
    return {
      maxPositive: 0,
      maxNegative: maxNegative || 1,
      positiveZone: 0,
      negativeZone: 100,
      zeroBottom: 100
    };
  }

  const total = maxPositive + maxNegative;
  const positiveZone = (maxPositive / total) * 100;
  const negativeZone = (maxNegative / total) * 100;

  return {
    maxPositive,
    maxNegative,
    positiveZone,
    negativeZone,
    zeroBottom: negativeZone
  };
}

function createModuleChartGroup(group, scale, groupIndex) {
  return `
    <div class="module-chart-group tone-${group.tone}" style="--group-index:${groupIndex};">
      <div class="module-chart-bars" style="--zero-line-bottom:${scale.zeroBottom}%;">
        <div class="module-chart-zero-line"></div>
        ${group.bars.map((bar, barIndex) => createModuleChartBar(group, bar, scale, barIndex)).join("")}
      </div>
      <div class="module-chart-group-label">
        ${group.label}
        <span class="module-chart-group-sub">${group.sub}</span>
      </div>
    </div>
  `;
}

function createModuleChartBar(group, bar, scale, barIndex) {
  const value = bar.value ?? 0;
  const minVisiblePct = 3;

  const positiveRaw =
    value > 0 && scale.maxPositive > 0
      ? (Math.abs(value) / scale.maxPositive) * scale.positiveZone
      : 0;

  const negativeRaw =
    value < 0 && scale.maxNegative > 0
      ? (Math.abs(value) / scale.maxNegative) * scale.negativeZone
      : 0;

  const positiveHeight =
    value > 0 ? Math.min(Math.max(positiveRaw, minVisiblePct), scale.positiveZone) : 0;

  const negativeHeight =
    value < 0 ? Math.min(Math.max(negativeRaw, minVisiblePct), scale.negativeZone) : 0;

  const barClass = bar.common
    ? `common ${group.tone}`
    : `series-${bar.seriesIndex ?? 0}`;

  const positionStyle =
    value > 0
      ? `height:${positiveHeight}%; bottom:${scale.zeroBottom}%;`
      : value < 0
      ? `height:${negativeHeight}%; bottom:calc(${scale.zeroBottom}% - ${negativeHeight}%);`
      : `height:0; bottom:${scale.zeroBottom}%;`;

  return `
    <div class="module-chart-slot">
      <div class="module-chart-tooltip">
        ${formatMetric(value)}
      </div>
      <div
        class="module-chart-bar ${value >= 0 ? "positive" : "negative"} ${barClass}"
        style="${positionStyle}; --bar-index:${barIndex};"
      ></div>
    </div>
  `;
}

function renderModuleChartLegend(selectedScenarios) {
  if (!selectedScenarios.length) return "";

  return `
    <div class="module-chart-legend">
      ${selectedScenarios
        .map(
          (scenario, index) => `
            <div class="module-legend-chip">
              <span class="module-legend-dot" style="${getLegendDotStyle(index)}"></span>
              <span>${escapeHtml(scenario.name)}</span>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function getLegendDotStyle(index) {
  // Matches CSS series-0 (steel) and series-1 (red)
  if (index === 0) return "background: linear-gradient(180deg, #044459, #1A8FA8);";
  return "background: linear-gradient(180deg, #AE0C1E, #E40428);";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function initTheme() {
  // Light mode deferred system-wide — clean-room is dark-only for now.
  applyTheme("dark");
}

function toggleTheme() {
  const nextTheme = state.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  localStorage.setItem("cleanroom-lca-theme", nextTheme);
}

function applyTheme(theme) {
  state.theme = theme;
  document.body.dataset.theme = theme;
  if (dom.themeLabel) dom.themeLabel.textContent = theme === "dark" ? tL("common.theme.light", "Light") : tL("common.theme.dark", "Dark");
}
/* ════════════════════════════════════════════════════════════════════
   COMPETITOR PANEL — Clean Room
   Reads shared ../competitor/ files, filtered by division.
   ════════════════════════════════════════════════════════════════════ */
const CMP_DIVISION = "Clean Room";

const cmpState = {
  impacts: [], products: [], epds: [], pdfMap: [],
  selectedScenarios: [], chartView: "modules", chartDisplayMode: "values",
  _loaded: false, impact: null, activeModules: null,
  scenarios: [],
  expandedProductStage: false, expandedConstruction: false,
  expandedEndOfLife: false, expandedBenefits: false
};

const cmpDom = {};

const CMP_MODULES = [
  { key: "A1-A3", code: "A1-A3", title: "Product stage", desc: "Raw materials, transport and manufacturing.",
    area: "area-a13", tone: "tone-production", codeClass: "code-production" },
  { key: "A4", code: "A4", title: "Transport to site", desc: "Transport to construction site.",
    area: "area-a4", tone: "tone-construction", codeClass: "code-construction" },
  { key: "A5", code: "A5", title: "Installation", desc: "Assembly and installation.",
    area: "area-a5", tone: "tone-construction", codeClass: "code-construction" }
];

const CMP_EOL_MODULES = [
  { base: "C1", code: "C1", title: "Deconstruction / demolition", desc: "Removal at end of life.",
    area: "area-c1", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C2", code: "C2", title: "Transport", desc: "Transport after removal.",
    area: "area-c2", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C3", code: "C3", title: "Waste processing", desc: "Sorting or processing before final treatment.",
    area: "area-c3", tone: "tone-endlife", codeClass: "code-endlife" },
  { base: "C4", code: "C4", title: "Disposal", desc: "Final disposal stage.",
    area: "area-c4", tone: "tone-endlife", codeClass: "code-endlife" }
];

function cmpImpactCol(base, id) {
  return id === 1 ? base : `${base}/${id - 1}`;
}

function toggleCompetitorPanel(open) {
  const cmpBtn = document.getElementById("competitorTabBtn");
  const lindnerBtn = document.querySelector(".tool-tab:not(#competitorTabBtn)");
  const panel = document.getElementById("competitorPanel");
  const lindnerView = document.getElementById("lindnerView");
  const mainCfg = document.getElementById("mainConfigPanel");
  if (!cmpBtn || !panel) return;

  cmpBtn.setAttribute("aria-pressed", open ? "true" : "false");
  cmpBtn.classList.toggle("tool-tab-active", open);
  cmpBtn.classList.toggle("tool-tab-link", !open);
  if (lindnerBtn) lindnerBtn.classList.toggle("tool-tab-active", !open);

  panel.style.display = open ? "block" : "none";
  if (lindnerView) lindnerView.style.display = open ? "none" : "";
  if (mainCfg) mainCfg.style.display = open ? "none" : "";

  // Action buttons: hide EPD/LCA downloads in competitor mode
  if (dom.epdDownloadBtn) dom.epdDownloadBtn.style.display = open ? "none" : "";
  if (dom.reportDownloadBtn) dom.reportDownloadBtn.style.display = open ? "none" : "";

  if (open && !cmpState._loaded) initEmbeddedCompetitor();
}

async function initEmbeddedCompetitor() {
  cmpState._loaded = true;

  cmpDom.productFamilySelect = document.getElementById("cmp_productFamilySelect");
  cmpDom.competitorSelect = document.getElementById("cmp_competitorSelect");
  cmpDom.productVariantSelect = document.getElementById("cmp_productVariantSelect");
  cmpDom.selectionSummary = document.getElementById("cmp_selectionSummary");
  cmpDom.mainLayout = document.getElementById("cmp_mainLayout");
  cmpDom.bottomSection = document.getElementById("cmp_bottomSection");
  cmpDom.productImage = document.getElementById("cmp_productImage");
  cmpDom.productImagePlaceholder = document.getElementById("cmp_productImagePlaceholder");
  cmpDom.selectedCompetitor = document.getElementById("cmp_selectedCompetitor");
  cmpDom.selectedVariant = document.getElementById("cmp_selectedVariant");
  cmpDom.issueDateValue = document.getElementById("cmp_issueDateValue");
  cmpDom.validToValue = document.getElementById("cmp_validToValue");
  cmpDom.technicalGrid = document.getElementById("cmp_technicalGrid");
  cmpDom.scenarioList = document.getElementById("cmp_scenarioList");
  cmpDom.scenarioPicker = document.getElementById("cmp_scenarioPicker");
  cmpDom.resultsLifecycleGrid = document.getElementById("cmp_resultsLifecycleGrid");
  cmpDom.mainBarChart = document.getElementById("cmp_mainBarChart");

  try {
    const [impacts, products, epds, pdfMap] = await Promise.all([
      fetchCsv("../competitor/floor_comparison_impacts.csv"),
      fetchCsv("../competitor/competitor_product.csv"),
      fetchCsv("../competitor/competitor_epd.csv"),
      fetchCsv("../competitor/competitor_pdf_map.csv").catch(() => [])
    ]);
    cmpState.impacts = impacts;
    cmpState.products = products;
    cmpState.epds = epds;
    cmpState.pdfMap = pdfMap;
  } catch (e) {
    console.error("Competitor CSV load error:", e);
    cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.load_failed", "Unable to load competitor data. Ensure CSVs are in the competitor/ folder.");
    return;
  }

  const families = uniqueSorted(
    cmpState.impacts
      .filter(r => cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION))
      .map(r => field(r, "product_family"))
  );
  cmpSetOpts(cmpDom.productFamilySelect, families, tL("cleanroom.option.select_product_family", "Select product family"), true);
  cmpSetOpts(cmpDom.competitorSelect, [], tL("cleanroom.option.select_competitor", "Select competitor"), false);
  cmpSetOpts(cmpDom.productVariantSelect, [], tL("cleanroom.option.select_product_variant", "Select product variant"), false);

  cmpDom.productFamilySelect.addEventListener("change", onCmpFamilyChange);
  cmpDom.competitorSelect.addEventListener("change", onCmpCompetitorChange);
  cmpDom.productVariantSelect.addEventListener("change", onCmpVariantChange);
}

function cmpSetOpts(sel, items, placeholder, enabled) {
  sel.innerHTML = "";
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = placeholder;
  sel.appendChild(blank);
  items.forEach(item => {
    const o = document.createElement("option");
    o.value = o.textContent = item;
    sel.appendChild(o);
  });
  sel.disabled = !enabled;
}

function onCmpFamilyChange() {
  const fam = cmpDom.productFamilySelect.value;
  cmpSetOpts(cmpDom.competitorSelect, [], tL("cleanroom.option.select_competitor", "Select competitor"), false);
  cmpSetOpts(cmpDom.productVariantSelect, [], tL("cleanroom.option.select_product_variant", "Select product variant"), false);
  cmpDom.mainLayout.style.display = "none";
  cmpDom.bottomSection.style.display = "none";
  if (!fam) {
    cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.select_family_begin", "Select a product family to begin.");
    return;
  }
  const competitors = uniqueSorted(
    cmpState.impacts
      .filter(r =>
        cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
        cleanKeyText(field(r, "product_family")) === cleanKeyText(fam))
      .map(r => field(r, "producttype_comparable"))
  );
  cmpSetOpts(cmpDom.competitorSelect, competitors, tL("cleanroom.option.select_competitor", "Select competitor"), true);
  cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.choose_competitor", `${fam} — choose a competitor.`, { fam });
}

function onCmpCompetitorChange() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  cmpSetOpts(cmpDom.productVariantSelect, [], tL("cleanroom.option.select_product_variant", "Select product variant"), false);
  cmpDom.mainLayout.style.display = "none";
  cmpDom.bottomSection.style.display = "none";
  if (!comp) return;
  const variants = uniqueSorted(
    cmpState.impacts
      .filter(r =>
        cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
        cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
        cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp))
      .map(r => field(r, "productvariant_comparable"))
  );
  cmpSetOpts(cmpDom.productVariantSelect, variants, tL("cleanroom.option.select_product_variant", "Select product variant"), true);
  cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.choose_variant", `${comp} — choose a product variant.`, { comp });
}

function cmpGetScenarios(impactRow) {
  return [1, 2, 3].map(id => {
    const name = field(impactRow, `Scenario ${id}`);
    if (!name) return null;
    return { id, name, emoji: "" };
  }).filter(Boolean);
}

function cmpResetExpansion() {
  cmpState.expandedProductStage = false;
  cmpState.expandedConstruction = false;
  cmpState.expandedEndOfLife = false;
  cmpState.expandedBenefits = false;
}
/* ════════════════════════════════════════════════════════════════════
   COMPETITOR — B.6-B: Variant selection + result tiles
   ════════════════════════════════════════════════════════════════════ */

function onCmpVariantChange() {
  const fam = cmpDom.productFamilySelect.value;
  const comp = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  if (!variant) return;

  cmpResetExpansion();
  cmpState.activeModules = null;

  const impact = cmpState.impacts.find(r =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "producttype_comparable")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );

  const product = cmpState.products.find(r =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(comp) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );

  const epd = cmpState.epds.find(r =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(comp)
  );

  if (!impact) {
    cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.no_impact_variant", "No impact data found for this variant.");
    return;
  }

  cmpState.impact = impact;
  const scenarios = cmpGetScenarios(impact);
  cmpState.scenarios = scenarios;
  cmpState.selectedScenarios = scenarios.map(s => s.id);
  cmpState.chartView = "modules";
  cmpState.chartDisplayMode = "values";
  document.querySelectorAll("[data-cmp-view]").forEach(b =>
    b.classList.toggle("active", b.dataset.cmpView === "modules"));

  cmpDom.selectionSummary.textContent = tL("cleanroom.cmp.loaded", `Loaded: ${comp} — ${variant}`, { comp, variant });
  cmpDom.selectedCompetitor.textContent = comp;
  cmpDom.selectedVariant.textContent = variant;
  cmpDom.issueDateValue.textContent = field(epd, "issuedate") || field(epd, "Issue date") || "—";
  cmpDom.validToValue.textContent = field(epd, "validto") || field(epd, "Valid to") || "—";

  // Product image (from competitor_epd.csv 'image' column, in ../competitor/)
  const img = field(epd, "image");
  cmpDom.productImage.style.display = "none";
  cmpDom.productImagePlaceholder.style.display = "grid";
  if (img) {
    cmpDom.productImage.onload = () => {
      cmpDom.productImage.style.display = "block";
      cmpDom.productImagePlaceholder.style.display = "none";
    };
    cmpDom.productImage.onerror = () => {
      cmpDom.productImage.style.display = "none";
      cmpDom.productImagePlaceholder.style.display = "grid";
    };
    cmpDom.productImage.src = buildPath("..", "competitor", img);
  } else {
    cmpDom.productImage.removeAttribute("src");
  }

  // Technical data
  cmpDom.technicalGrid.classList.remove("empty-grid");
  cmpDom.technicalGrid.className = "metrics-grid";
  cmpDom.technicalGrid.innerHTML = [
    { label: "Layer thickness (mm)", value: product ? (field(product, "Layer thickness") || field(product, "layerthickness")) : "—" },
    { label: "Density (kg/m³)", value: product ? (field(product, "Density") || field(product, "density")) : "—" },
    { label: "Declared unit (kg/m²)", value: product ? (field(product, "declared unit") || field(product, "declaredunit")) : "—" }
  ].map(i => `
    <div class="metric-box"><div>
      <span class="metric-label">${i.label}</span>
      <div class="metric-value">${i.value || "—"}</div>
    </div></div>`).join("");

  cmpRenderScenarios(scenarios);
  cmpDom.mainLayout.style.display = "grid";
  cmpDom.bottomSection.style.display = "block";

  // Enable Export PDF (wired in B.4); keep disabled for now
  if (dom.exportPdfBtn) {
    dom.exportPdfBtn.classList.remove("disabled");
    dom.exportPdfBtn.setAttribute("aria-disabled", "false");
  }

  cmpRenderResults(impact, scenarios);
}

function cmpRenderScenarios(scenarios) {
  cmpDom.scenarioList.classList.remove("empty-grid");
  cmpDom.scenarioList.innerHTML = scenarios.map(s => {
    const active = cmpState.selectedScenarios.includes(s.id);
    return `<div class="scenario-info-card ${active ? "selected" : ""}">
      <div class="scenario-title-row"><div class="scenario-name">${escapeHtml(s.name)}</div></div>
    </div>`;
  }).join("");

  cmpDom.scenarioPicker.innerHTML = scenarios.map(s => {
    const active = cmpState.selectedScenarios.includes(s.id);
    return `<button type="button" class="scenario-filter-btn ${active ? "active" : ""}" data-cmp-scenario-id="${s.id}">
      ${escapeHtml(s.name)}
    </button>`;
  }).join("");

  cmpDom.scenarioPicker.querySelectorAll("[data-cmp-scenario-id]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.cmpScenarioId);
      const set = new Set(cmpState.selectedScenarios);
      if (set.has(id)) { if (set.size === 1) return; set.delete(id); }
      else set.add(id);
      cmpState.selectedScenarios = scenarios.map(s => s.id).filter(i => set.has(i));
      cmpDom.scenarioPicker.querySelectorAll("[data-cmp-scenario-id]").forEach(b =>
        b.classList.toggle("active", set.has(Number(b.dataset.cmpScenarioId))));
      cmpRenderResults(cmpState.impact, scenarios);
    });
  });
}

function cmpRenderResults(impact, scenarios) {
  if (!impact) {
    cmpDom.resultsLifecycleGrid.className = "results-lifecycle-grid empty-grid";
    cmpDom.resultsLifecycleGrid.innerHTML = `<div class="dash-empty">${tL("cleanroom.empty.no_impact_data", "No impact data found.")}</div>`;
    return;
  }
  const selected = scenarios.filter(s => cmpState.selectedScenarios.includes(s.id));
  const parts = [];

  parts.push(cmpExpandableTile({
    area: "area-a13", tone: "tone-production", codeClass: "code-production", code: "A1-A3",
    title: tL("impact.stage.a1a3", "Product stage"), value: toNumber(field(impact, "A1-A3")),
    desc: tL("impact.desc.a1a3", "Raw materials, transport and manufacturing."),
    expanded: cmpState.expandedProductStage, toggleTarget: "productStage"
  }));

  if (cmpState.expandedConstruction) {
    parts.push(cmpSingleTile(CMP_MODULES[1], impact));
    parts.push(cmpSingleTile(CMP_MODULES[2], impact));
  } else {
    parts.push(cmpExpandableTile({
      area: "area-construction", tone: "tone-construction", codeClass: "code-construction", code: "A4-A5",
      title: tL("impact.group.construction", "Construction stage"),
      value: sumValues([field(impact, "A4"), field(impact, "A5")]),
      desc: "Transport to site and installation.",
      expanded: false, toggleTarget: "construction"
    }));
  }

  if (cmpState.expandedEndOfLife) {
    CMP_EOL_MODULES.forEach(m => parts.push(cmpScenarioTile(m, impact, selected)));
  } else {
    parts.push(cmpEolTile(impact, selected));
  }

  parts.push(cmpBenefitsTile(impact, selected));
  parts.push(cmpTotalTile(impact, selected));

  cmpDom.resultsLifecycleGrid.className = `results-lifecycle-grid ${cmpGridMode()}`;
  cmpDom.resultsLifecycleGrid.innerHTML = parts.join("");
  cmpBindToggles(impact, scenarios);

  // Chart rendering comes in B.6-D
  if (typeof cmpRenderChart === "function") cmpRenderChart(impact, selected);
}

function cmpGridMode() {
  if (cmpState.expandedConstruction && cmpState.expandedEndOfLife) return "mode-both-expanded";
  if (cmpState.expandedConstruction && !cmpState.expandedEndOfLife) return "mode-construction-expanded";
  if (!cmpState.expandedConstruction && cmpState.expandedEndOfLife) return "mode-eol-expanded";
  return "mode-collapsed";
}

function cmpBindToggles(impact, scenarios) {
  cmpDom.resultsLifecycleGrid.querySelectorAll("[data-toggle-target]").forEach(el => {
    el.addEventListener("click", () => {
      const t = el.dataset.toggleTarget;
      if (t === "productStage") cmpState.expandedProductStage = !cmpState.expandedProductStage;
      else if (t === "construction") cmpState.expandedConstruction = !cmpState.expandedConstruction;
      else if (t === "endOfLife") cmpState.expandedEndOfLife = !cmpState.expandedEndOfLife;
      else if (t === "benefits") cmpState.expandedBenefits = !cmpState.expandedBenefits;
      cmpRenderResults(impact, scenarios);
    });
  });
}

function cmpExpandableTile({ area, tone, codeClass, code, title, value, desc, expanded, toggleTarget }) {
  return `<div class="result-tile ${area} ${tone} toggle-tile ${expanded ? "is-open" : ""}" data-toggle-target="${toggleTarget}">
    <div class="result-head"><div><h4 class="result-title">${title}</h4></div><span class="result-code ${codeClass}">${code}</span></div>
    <div class="single-value">${formatMetric(value)}</div>
    <div class="tile-detail ${expanded ? "show" : ""}"><p class="result-desc detail-desc">${desc}</p></div>
  </div>`;
}

function cmpSingleTile(module, impact) {
  return `<div class="result-tile ${module.area} ${module.tone} tile-appearing">
    <div class="result-head"><div><h4 class="result-title">${tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title)}</h4><p class="result-desc">${tL("impact.desc." + L10N_STAGE_KEY[module.code], module.desc)}</p></div><span class="result-code ${module.codeClass}">${module.code}</span></div>
    <div class="single-value">${formatMetric(toNumber(field(impact, module.key)))}</div>
  </div>`;
}

function cmpValueLines(rows) {
  const maxAbs = Math.max(...rows.map(r => Math.abs(r.value ?? 0)), 1);
  return rows.length ? rows.map(row => {
    const w = (Math.abs(row.value ?? 0) / maxAbs) * 100;
    const type = (row.value ?? 0) >= 0 ? "positive" : "negative";
    return `<div class="compare-line">
      <div class="compare-meta"><span>${escapeHtml(row.name)}</span><strong>${formatMetric(row.value)}</strong></div>
      <div class="bar-track"><div class="bar-fill ${type}" style="--w:${w}"></div></div>
    </div>`;
  }).join("") : `<div class="dash-empty">${tL("cleanroom.empty.no_data", "No data")}</div>`;
}

function cmpEolTile(impact, selected) {
  const rows = selected.map(s => ({
    name: s.name,
    value: sumValues(["C1", "C2", "C3", "C4"].map(c => field(impact, cmpImpactCol(c, s.id))))
  })).filter(r => r.value !== null);
  return `<div class="result-tile area-eol tone-endlife toggle-tile" data-toggle-target="endOfLife">
    <div class="result-head"><div><h4 class="result-title">${tL("impact.group.endlife", "End of life stage")}</h4></div><span class="result-code code-endlife">C1-C4</span></div>
    <div class="compare-stack">${cmpValueLines(rows)}</div>
  </div>`;
}

function cmpBenefitsTile(impact, selected) {
  const rows = selected.map(s => ({
    name: s.name,
    value: toNumber(field(impact, cmpImpactCol("D", s.id)))
  })).filter(r => r.value !== null);
  return `<div class="result-tile area-d tone-benefits toggle-tile ${cmpState.expandedBenefits ? "is-open" : ""}" data-toggle-target="benefits">
    <div class="result-head"><div><h4 class="result-title">${tL("impact.benefit_d", "Benefits beyond life cycle stage")}</h4></div><span class="result-code code-benefits">D</span></div>
    <div class="compare-stack">${cmpValueLines(rows)}</div>
    <div class="tile-detail ${cmpState.expandedBenefits ? "show" : ""}"><p class="result-desc detail-desc">Potential benefits or loads beyond the system boundary.</p></div>
  </div>`;
}

function cmpScenarioTile(module, impact, selected) {
  const rows = selected.map(s => ({
    name: s.name,
    value: toNumber(field(impact, cmpImpactCol(module.base, s.id)))
  })).filter(r => r.value !== null);
  return `<div class="result-tile ${module.area} ${module.tone} tile-appearing">
    <div class="result-head"><div><h4 class="result-title">${tL("impact.stage." + L10N_STAGE_KEY[module.code], module.title)}</h4><p class="result-desc">${tL("impact.desc." + L10N_STAGE_KEY[module.code], module.desc)}</p></div><span class="result-code ${module.codeClass}">${module.code}</span></div>
    <div class="compare-stack">${cmpValueLines(rows)}</div>
  </div>`;
}

function cmpTotalTile(impact, selected) {
  const cards = selected.map(s => {
    const v = toNumber(field(impact, cmpImpactCol("(A1-C4)", s.id)));
    return `<div class="total-card"><span>${escapeHtml(s.name)}</span><strong>${formatMetric(v)}</strong></div>`;
  }).join("");
  return `<div class="result-tile area-total tone-total">
    <div class="result-head"><div><h4 class="result-title">${tL("cleanroom.total.title", "A1-C4 Total")} (kg CO₂eq/m²)</h4><p class="result-desc">${tL("cleanroom.total.desc_cmp", "Combined result up to end of life for selected scenarios.")}</p></div><span class="result-code code-total">A1-C4</span></div>
    <div class="total-grid">${cards || `<div class="dash-empty">${tL("cleanroom.empty.no_total", "No total values available.")}</div>`}</div>
  </div>`;
}
/* ════════════════════════════════════════════════════════════════════
   B.6-C — BODEN CHART ENGINE (shared: Lindner + Competitor)
   Scenario palette, exploding pies, donut rings.
   ════════════════════════════════════════════════════════════════════ */

/* Scenario colors — ONE source of truth (matches CSS series-0/1) */
const SCENARIO_COLORS = [
  { solid: "#044459", grad: "linear-gradient(180deg, #044459, #1A8FA8)" },
  { solid: "#E40428", grad: "linear-gradient(180deg, #AE0C1E, #E40428)" },
  { solid: "#23B9D6", grad: "linear-gradient(180deg, #1A8FA8, #23B9D6)" }
];

const DONUT_ACCENT = [
  { fill: "#044459", track: "rgba(4,68,89,0.14)" },
  { fill: "#E40428", track: "rgba(228,4,40,0.14)" },
  { fill: "#23B9D6", track: "rgba(35,185,214,0.14)" }
];

/* ─── DONUT RING ─── */
function buildDonutRingSvg(pct, fillColor, trackColor, size, stroke) {
  const r = (size - stroke) / 2;
  const cx = size / 2, cy = size / 2;
  const circ = 2 * Math.PI * r;
  const clamp = Math.min(Math.max(pct, 0), 100);
  const dash = `${(clamp / 100) * circ} ${circ}`;
  return `
    <svg class="donut-ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${trackColor}" stroke-width="${stroke}" class="donut-ring-track"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${fillColor}" stroke-width="${stroke}"
        stroke-linecap="round" stroke-dasharray="${dash}" stroke-dashoffset="0"
        transform="rotate(-90 ${cx} ${cy})" class="donut-ring-slice"><title>${clamp.toFixed(1)}%</title></circle>
    </svg>`;
}

function _renderDonutRingsSavedBase(selectedScenarios, getA1c4Val, getDVal) {
  if (!selectedScenarios.length) return `<div class="dash-empty">${tL("cleanroom.empty.no_data_dot", "No data.")}</div>`;
  const SIZE = 160, STROKE = 22;
  const cards = selectedScenarios.map((s, i) => {
    const a1c4 = getA1c4Val(s);
    const d = getDVal(s);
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
            <span class="donut-ring-centre-sub">${tL("cleanroom.chart.saved", "SAVED")}</span>
          </div>
        </div>
        <div class="donut-ring-legend">
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:${ac.fill}"></span>
            <span class="donut-ring-legend-name">Net Carbon</span>
            <span class="donut-ring-legend-val">${formatMetric(net)}</span>
          </div>
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:${ac.fill};opacity:0.3;border:1px solid ${ac.fill}"></span>
            <span class="donut-ring-legend-name">A1-C4 base</span>
            <span class="donut-ring-legend-val">${formatMetric(a1c4)}</span>
          </div>
          <div class="donut-ring-legend-item">
            <span class="donut-ring-legend-dot" style="background:#23B9D6"></span>
            <span class="donut-ring-legend-name">Module D</span>
            <span class="donut-ring-legend-val">${formatMetric(d)}</span>
          </div>
        </div>
      </div>`;
  }).join("");
  return `
    <div class="donut-ring-row">${cards}</div>
    <div class="donut-ring-note">${tL("cleanroom.chart.donut_note", "Ring shows % of A1-C4 burden avoided by Module D (higher = better scenario). Net Carbon = A1-C4 + D · Values in kg CO\u2082eq / m\u00B2.")}</div>`;
}

/* ─── MODULE PIE ─── */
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
    { key: "A1-A3", label: tL("impact.stage.a1a3", "Product stage") },
    { key: "A4", label: tL("impact.stage.a4", "Transport to site") },
    { key: "A5", label: tL("impact.stage.a5", "Installation") },
    { key: "C1", label: "Deconstruction" },
    { key: "C2", label: tL("impact.stage.c2_eol", "Transport (EoL)") },
    { key: "C3", label: tL("impact.stage.c3", "Waste processing") },
    { key: "C4", label: tL("impact.stage.c4", "Disposal") }
  ];
  return `
    <div class="pie-legend">
      <div class="pie-legend-title">${tL("cleanroom.chart.lifecycle_stages", "Lifecycle Stages")}</div>
      <div class="pie-legend-grid">
        ${items.map(item => `
          <div class="pie-legend-item">
            <span class="pie-legend-swatch" style="background:${MOD_PIE_COLOURS[item.key]}"></span>
            <div class="pie-legend-text">
              <span class="pie-legend-code">${item.key}</span>
              <span class="pie-legend-label">${item.label}</span>
            </div>
          </div>`).join("")}
      </div>
    </div>`;
}

function buildExplodingPie(rawVals, total, a1c4Val, cardId) {
  const SIZE = 220, STROKE = 38, GAP = 2.5, EXPLODE = 10;
  const r = (SIZE - STROKE) / 2, cx = SIZE / 2, cy = SIZE / 2, ir = r - STROKE;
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
    const x1o = cx + r * Math.cos(startA), y1o = cy + r * Math.sin(startA);
    const x2o = cx + r * Math.cos(endA), y2o = cy + r * Math.sin(endA);
    const x1i = cx + ir * Math.cos(endA), y1i = cy + ir * Math.sin(endA);
    const x2i = cx + ir * Math.cos(startA), y2i = cy + ir * Math.sin(startA);
    const large = sweep > Math.PI ? 1 : 0;
    const path = `M ${x1o} ${y1o} A ${r} ${r} 0 ${large} 1 ${x2o} ${y2o} L ${x1i} ${y1i} A ${ir} ${ir} 0 ${large} 0 ${x2i} ${y2i} Z`;
    const dx = Math.cos(midAngle) * EXPLODE, dy = Math.sin(midAngle) * EXPLODE;
    const tipR = r + EXPLODE + 18;
    const tipX = cx + tipR * Math.cos(midAngle), tipY = cy + tipR * Math.sin(midAngle);
    return { key, pct, path, midAngle, dx, dy, tipX, tipY, colour: MOD_PIE_COLOURS[key] };
  }).filter(Boolean);

  const sliceSvg = slices.map(sl => `
    <g class="xpie-slice-g" data-card="${cardId}" data-key="${sl.key}" data-pct="${sl.pct}"
       data-label="${escapeHtml(MOD_PIE_LABELS[sl.key])}" data-dx="${sl.dx.toFixed(2)}" data-dy="${sl.dy.toFixed(2)}"
       data-tipx="${sl.tipX.toFixed(1)}" data-tipy="${sl.tipY.toFixed(1)}" style="cursor:pointer;">
      <path d="${sl.path}" fill="transparent" stroke="transparent" stroke-width="${EXPLODE * 2 + 12}"
            stroke-linejoin="round" class="xpie-hover-zone" pointer-events="all"/>
      <path d="${sl.path}" fill="${sl.colour}" class="xpie-path" opacity="0.93" pointer-events="none"/>
    </g>`).join("");

  const tooltipSvg = `
    <g id="${cardId}-tip" style="display:none;" pointer-events="none">
      <rect id="${cardId}-tip-bg" x="0" y="0" width="60" height="22" rx="11" fill="rgba(22,28,50,0.92)" class="xpie-tip-bg"/>
      <text id="${cardId}-tip-txt" x="30" y="15" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" class="xpie-tip-txt"></text>
    </g>`;

  return `
    <svg class="xpie-svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" overflow="visible">
      <defs><filter id="${cardId}-sh"><feDropShadow dx="0" dy="3" stdDeviation="6" flood-color="rgba(0,0,0,0.2)"/></filter></defs>
      <g filter="url(#${cardId}-sh)">${sliceSvg}</g>
      ${tooltipSvg}
      <text id="${cardId}-cval" x="${cx}" y="${cy - 7}" text-anchor="middle" font-size="13" font-weight="800" fill="#ffffff">${formatMetric(a1c4Val)}</text>
      <text id="${cardId}-csub" x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="7.5" font-weight="600" fill="rgba(255,255,255,0.55)">kg CO\u2082eq/m\u00B2</text>
      <text id="${cardId}-hmod" x="${cx}" y="${cy - 9}" text-anchor="middle" font-size="8" font-weight="700" fill="rgba(255,255,255,0.55)" style="display:none;"></text>
      <text id="${cardId}-hpct" x="${cx}" y="${cy + 10}" text-anchor="middle" font-size="18" font-weight="800" fill="#ffffff" style="display:none;"></text>
    </svg>`;
}

function _bindExplodingPie(container) {
  container.querySelectorAll(".xpie-slice-g").forEach(g => {
    const cardId = g.dataset.card, key = g.dataset.key, pct = g.dataset.pct, label = g.dataset.label;
    const dx = parseFloat(g.dataset.dx), dy = parseFloat(g.dataset.dy);
    const tipX = parseFloat(g.dataset.tipx), tipY = parseFloat(g.dataset.tipy);
    const colour = MOD_PIE_COLOURS[key] || "#c0001a";
    const cval = document.getElementById(`${cardId}-cval`);
    const csub = document.getElementById(`${cardId}-csub`);
    const hmod = document.getElementById(`${cardId}-hmod`);
    const hpct = document.getElementById(`${cardId}-hpct`);
    const tipG = document.getElementById(`${cardId}-tip`);
    const tipBg = document.getElementById(`${cardId}-tip-bg`);
    const tipTxt = document.getElementById(`${cardId}-tip-txt`);
    const enter = () => {
      const vp = g.querySelector(".xpie-path");
      if (vp) { vp.style.transform = `translate(${dx}px,${dy}px)`; vp.style.filter = `brightness(1.15) drop-shadow(0 4px 12px rgba(0,0,0,0.32))`; vp.style.opacity = "1"; }
      container.querySelectorAll(`.xpie-slice-g[data-card="${cardId}"]`).forEach(o => { if (o !== g) { const op = o.querySelector(".xpie-path"); if (op) op.style.opacity = "0.22"; } });
      if (cval) cval.style.display = "none";
      if (csub) csub.style.display = "none";
      if (hmod) { hmod.textContent = label; hmod.style.display = "block"; }
      if (hpct) { hpct.textContent = pct + "%"; hpct.setAttribute("fill", colour); hpct.style.display = "block"; }
      if (tipG && tipBg && tipTxt) {
        const text = pct + "%", tW = Math.max(text.length * 8 + 16, 44), tH = 22;
        const tx = Math.min(Math.max(tipX - tW / 2, 2), 218 - tW), ty = Math.min(Math.max(tipY - tH / 2, 2), 218 - tH);
        tipBg.setAttribute("x", tx); tipBg.setAttribute("y", ty); tipBg.setAttribute("width", tW); tipBg.setAttribute("height", tH); tipBg.setAttribute("fill", colour);
        tipTxt.setAttribute("x", tx + tW / 2); tipTxt.setAttribute("y", ty + tH - 6); tipTxt.textContent = text;
        tipG.style.display = "block";
      }
    };
    const leave = () => {
      const vp = g.querySelector(".xpie-path");
      if (vp) { vp.style.transform = ""; vp.style.filter = ""; vp.style.opacity = "0.93"; }
      container.querySelectorAll(`.xpie-slice-g[data-card="${cardId}"]`).forEach(o => { if (o !== g) { const op = o.querySelector(".xpie-path"); if (op) op.style.opacity = "0.93"; } });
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

/* Generic pie renderer — takes a value accessor so it works for both sides */
function _renderModulePieChartsBase(selectedScenarios, idPrefix, getVal) {
  if (!selectedScenarios.length) return `<div class="dash-empty">${tL("cleanroom.empty.no_data_dot", "No data.")}</div>`;
  const cards = selectedScenarios.map((s, sIdx) => {
    const rawVals = {};
    MOD_PIE_KEYS.forEach(key => {
      const raw = getVal(key, s);
      rawVals[key] = raw !== null ? Math.abs(raw) : 0;
    });
    const total = Object.values(rawVals).reduce((a, b) => a + b, 0);
    const a1c4Val = getVal("(A1-C4)", s);
    const cardId = `${idPrefix}-${sIdx}-${Math.random().toString(36).slice(2, 7)}`;
    if (total === 0) return `
      <div class="xpie-card"><div class="xpie-scenario">${escapeHtml(s.name)}</div>
        <div class="dash-empty" style="min-height:80px">${tL("cleanroom.empty.no_data", "No data")}</div></div>`;
    return `
      <div class="xpie-card"><div class="xpie-scenario">${escapeHtml(s.name)}</div>
        <div class="xpie-svg-wrap">${buildExplodingPie(rawVals, total, a1c4Val, cardId)}</div></div>`;
  }).join("");
  return `
    ${buildPieLegend()}
    <div class="xpie-row">${cards}</div>
    <div class="mod-pie-note">${tL("cleanroom.chart.pie_note", "Each pie = A1-C4 lifecycle total (100%). Module D excluded. Hover a slice for details.")}</div>`;
}
function cmpRenderChart(impact, selected) {
  const chart = cmpDom.mainBarChart;
  if (!chart) return;
  if (!impact) {
    chart.className = "module-bar-chart empty-grid";
    chart.innerHTML = `<div class="dash-empty">${tL("cleanroom.empty.no_graph_data", "No graph data available.")}</div>`;
    return;
  }
  if (!cmpState.chartView) cmpState.chartView = "modules";
  if (!cmpState.chartDisplayMode) cmpState.chartDisplayMode = "values";

  // Competitor value accessor (suffix format)
  const getVal = (key, s) => toNumber(field(impact, cmpImpactCol(key, s.id)));

  const dispToggle = `
    <div class="chart-disp-toggle">
      <button class="chart-disp-btn ${cmpState.chartDisplayMode === "values" ? "active" : ""}" data-cmp-disp="values">Values</button>
      <button class="chart-disp-btn ${cmpState.chartDisplayMode === "percent" ? "active" : ""}" data-cmp-disp="percent">%</button>
    </div>`;

  if (cmpState.chartView === "modules") {
    const eolMap = { C1: "Deconstruction", C2: "Transport", C3: "Waste processing", C4: "Disposal" };
    const allGroups = [];
    allGroups.push({ key: "A1-A3", label: "A1-A3", sub: tL("impact.stage.a1a3", "Product stage"), tone: "production",
      bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A1-A3")), seriesIndex: i })).filter(b => b.value !== null) });
    allGroups.push({ key: "A4", label: "A4", sub: tL("impact.stage.a4", "Transport to site"), tone: "construction",
      bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A4")), seriesIndex: i })).filter(b => b.value !== null) });
    allGroups.push({ key: "A5", label: "A5", sub: tL("impact.stage.a5", "Installation"), tone: "construction",
      bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A5")), seriesIndex: i })).filter(b => b.value !== null) });
    ["C1", "C2", "C3", "C4"].forEach(base => allGroups.push({ key: base, label: base, sub: eolMap[base], tone: "endlife",
      bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, cmpImpactCol(base, s.id))), seriesIndex: i })).filter(b => b.value !== null) }));
    allGroups.push({ key: "D", label: "D", sub: tL("impact.benefit_d_short", "Benefits beyond"), tone: "benefits",
      bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, cmpImpactCol("D", s.id))), seriesIndex: i })).filter(b => b.value !== null) });
    const groups0 = allGroups.filter(g => g.bars.length > 0);

    const modPills = groups0.map(g => `
      <button class="chart-mod-btn cmp-mod-btn ${!cmpState.activeModules || cmpState.activeModules.has(g.key) ? "active" : ""}"
        data-mod-key="${g.key}" title="${g.sub}">${g.label}</button>`).join("");

    if (cmpState.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${_renderModulePieChartsBase(selected, "cxpie", getVal)}`;
      _bindExplodingPie(chart);
      return;
    }

    const groups = cmpState.activeModules ? groups0.filter(g => cmpState.activeModules.has(g.key)) : groups0;
    if (!groups.length) {
      chart.className = "module-bar-chart empty-grid";
      chart.innerHTML = `<div class="dash-empty">${tL("cleanroom.empty.no_graph_data", "No graph data available.")}</div>`;
      return;
    }
    const scale = getChartScale(groups);
    chart.className = "module-bar-chart";
    chart.innerHTML = `
      <div class="chart-controls-row"><div class="chart-mod-selector">${modPills}</div>${dispToggle}</div>
      ${renderModuleChartLegend(selected)}
      <div class="module-chart-canvas">
        <div class="module-chart-plot">
          ${groups.map((g, i) => createModuleChartGroup(g, scale, i)).join("")}
        </div>
        <div class="module-chart-note">${tL("cleanroom.chart.note_filter", "Click module buttons above to filter.")}</div>
      </div>`;
  } else if (cmpState.chartView === "a1c4") {
    if (cmpState.chartDisplayMode === "percent") {
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${renderModuleChartLegend(selected)}
        ${_renderDonutRingsSavedBase(selected,
          s => toNumber(field(impact, cmpImpactCol("(A1-C4)", s.id))),
          s => toNumber(field(impact, cmpImpactCol("D", s.id))))}`;
    } else {
      const a1c4Group = { key: "A1-C4", label: "A1-C4", sub: tL("impact.total", "Total"), tone: "total",
        bars: selected.map((s, i) => ({ label: s.name, seriesIndex: i, value: toNumber(field(impact, cmpImpactCol("(A1-C4)", s.id))) })).filter(b => b.value !== null) };
      const dGroup = { key: "D", label: "D", sub: tL("impact.benefit_module_d", "Benefit (Module D)"), tone: "benefits",
        bars: selected.map((s, i) => ({ label: s.name, seriesIndex: i, value: toNumber(field(impact, cmpImpactCol("D", s.id))) })).filter(b => b.value !== null) };
      const netGroup = { key: "Net", label: tL("impact.net_carbon", "Net Carbon"), sub: tL("impact.a1c4_plus_d", "A1-C4 + D"), tone: "total",
        bars: selected.map((s, i) => {
          const a = toNumber(field(impact, cmpImpactCol("(A1-C4)", s.id)));
          const d = toNumber(field(impact, cmpImpactCol("D", s.id)));
          const net = sumValues([a !== null ? String(a) : null, d !== null ? String(d) : null]);
          return { label: s.name, seriesIndex: i, value: net };
        }).filter(b => b.value !== null) };
      const groups = [a1c4Group, dGroup, netGroup].filter(g => g.bars.length > 0);
      const scale = getChartScale(groups);
      chart.className = "module-bar-chart";
      chart.innerHTML = `
        <div class="chart-controls-row"><div></div>${dispToggle}</div>
        ${renderModuleChartLegend(selected)}
        <div class="module-chart-canvas">
          <div class="module-chart-plot chart-plot-wide">
            ${groups.map((g, i) => createModuleChartGroup(g, scale, i)).join("")}
          </div>
          <div class="module-chart-note">A1-C4 total · Module D benefit · Net Carbon per scenario.</div>
        </div>`;
    }
  }
}
/* ─── Chart control handlers (both sides) ─── */
document.addEventListener("click", e => {
  // Lindner view toggle (Modules / A1-C4)
  const viewBtn = e.target.closest(".chart-view-btn:not([data-cmp-view])");
  if (viewBtn && viewBtn.dataset.view) {
    const v = viewBtn.dataset.view;
    if (v !== state.chartView) {
      state.chartView = v; state.activeModules = null;
      document.querySelectorAll(".chart-view-btn:not([data-cmp-view])").forEach(b => b.classList.toggle("active", b.dataset.view === v));
      const record = findSelectedProductRecord();
      if (record) renderModuleBarChart(record, getAvailableScenarios().filter(s => state.selectedScenarios.includes(s.id)));
    }
    return;
  }
  // Lindner display toggle (Values / %)
  const dispBtn = e.target.closest(".chart-disp-btn[data-disp]");
  if (dispBtn) {
    const m = dispBtn.dataset.disp;
    if (m !== state.chartDisplayMode) {
      state.chartDisplayMode = m;
      const record = findSelectedProductRecord();
      if (record) renderModuleBarChart(record, getAvailableScenarios().filter(s => state.selectedScenarios.includes(s.id)));
    }
    return;
  }
  // Lindner module pills
  const modBtn = e.target.closest(".chart-mod-btn:not(.cmp-mod-btn)");
  if (modBtn) {
    const key = modBtn.dataset.modKey;
    if (!state.activeModules) state.activeModules = new Set([...document.querySelectorAll(".chart-mod-btn:not(.cmp-mod-btn)")].map(b => b.dataset.modKey));
    if (state.activeModules.has(key)) { if (state.activeModules.size > 1) state.activeModules.delete(key); }
    else state.activeModules.add(key);
    const record = findSelectedProductRecord();
    if (record) renderModuleBarChart(record, getAvailableScenarios().filter(s => state.selectedScenarios.includes(s.id)));
    return;
  }

  // Competitor view toggle
  const cViewBtn = e.target.closest("[data-cmp-view]");
  if (cViewBtn) {
    const v = cViewBtn.dataset.cmpView;
    if (v !== cmpState.chartView) {
      cmpState.chartView = v; cmpState.activeModules = null;
      document.querySelectorAll("[data-cmp-view]").forEach(b => b.classList.toggle("active", b.dataset.cmpView === v));
      if (cmpState.impact) cmpRenderChart(cmpState.impact, cmpState.scenarios.filter(s => cmpState.selectedScenarios.includes(s.id)));
    }
    return;
  }
  // Competitor display toggle
  const cDispBtn = e.target.closest("[data-cmp-disp]");
  if (cDispBtn) {
    const m = cDispBtn.dataset.cmpDisp;
    if (m !== cmpState.chartDisplayMode) {
      cmpState.chartDisplayMode = m;
      if (cmpState.impact) cmpRenderChart(cmpState.impact, cmpState.scenarios.filter(s => cmpState.selectedScenarios.includes(s.id)));
    }
    return;
  }
  // Competitor module pills
  const cModBtn = e.target.closest(".cmp-mod-btn");
  if (cModBtn) {
    const key = cModBtn.dataset.modKey;
    if (!cmpState.activeModules) cmpState.activeModules = new Set([...document.querySelectorAll(".cmp-mod-btn")].map(b => b.dataset.modKey));
    if (cmpState.activeModules.has(key)) { if (cmpState.activeModules.size > 1) cmpState.activeModules.delete(key); }
    else cmpState.activeModules.add(key);
    if (cmpState.impact) cmpRenderChart(cmpState.impact, cmpState.scenarios.filter(s => cmpState.selectedScenarios.includes(s.id)));
    return;
  }
});
/* ─── INFO LOOKUPS ─── */
function getScenarioInfoRow(productType, position) {
  // Matched by position, not scenario_name - scenario_name is the one
  // column scenario_info_<lang>.csv translates (e.g. "Reuse" vs
  // "Wiederverwendung" for the same scenario), so it can never be a safe
  // lookup key across languages. position is the identity products.csv
  // actually establishes (Scenario 1/Scenario 2 columns) and is the same
  // matching key co2-admin's CSV import already uses for this file.
  return state.scenarioInfo.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    String(field(r, "position")) === String(position)
  );
}
function getScenarioInfo(productType, position) {
  const row = getScenarioInfoRow(productType, position);
  return row ? field(row, "description") : null;
}
function getModuleInfo(productType, module) {
  const row = state.moduleInfo.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === cleanKeyText(module)
  );
  return row ? (field(row, "description_general") || null) : null;
}
function getModuleScenarioDesc(productType, module, sIndex) {
  const row = state.moduleInfo.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === cleanKeyText(module)
  );
  if (!row) return null;
  return field(row, `description_s${sIndex}`) || null;
}
function getModuleSubInfo(productType) {
  const row = state.moduleInfo.find(r =>
    cleanKeyText(field(r, "producttype")) === cleanKeyText(productType) &&
    cleanKeyText(field(r, "module")) === "a1-a3"
  );
  if (!row) return null;
  const a1 = field(row, "description_a1"), a2 = field(row, "description_a2"), a3 = field(row, "description_a3");
  if (!a1 && !a2 && !a3) return null;
  return { a1, a2, a3 };
}

/* ─── INFO POPUP ─── */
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
          <button class="info-popup-close" aria-label="Close">\u00D7</button>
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
  requestAnimationFrame(() => overlay.classList.add("open"));
}
function closeInfoPopup() {
  const overlay = document.getElementById("infoPopupOverlay");
  if (overlay) overlay.classList.remove("open");
}
document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("info-popup-overlay")) closeInfoPopup();
  if (e.target.closest && e.target.closest(".info-popup-close")) closeInfoPopup();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") closeInfoPopup(); });

function infoBtn(module, title) {
  return `<button class="tile-info-btn" data-module="${module}" data-title="${escapeHtml(title)}" aria-label="More info">
    <svg viewBox="0 0 20 20" fill="none" width="15" height="15"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><text x="10" y="14.5" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" font-family="Helvetica,Arial,sans-serif">i</text></svg>
  </button>`;
}
/* ─── Lindner products PDF (clean-room) ─── */
async function exportPdf() {
  if (!window.LindnerPDF) {
    alert("PDF engine not loaded. Check that pdf-engine scripts are included in index.html.");
    return;
  }
  const record = findSelectedProductRecord();
  if (!record) return;
  const scenarios = getAvailableScenarios();
  const selected = scenarios.filter(s => state.selectedScenarios.includes(s.id));
  if (!selected.length) return;

  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const family = field(record, "Produktfamilie");
  const prodType = field(record, "Produkttyp");
  const gewicht = field(record, "Gewicht");

  await window.LindnerPDF.export({
    today,
    issueD: "20.08.2025",
    validD: "19.08.2030",
    titleLine1: prodType,
    titleLine2: family,
    floorType: family,
    techItems: [
      ["Product family", family || "--"],
      ["Product type", prodType || "--"],
      ["Weight (kg/m\u00B2)", (gewicht || "--").replace(/×/g, "x")]
    ],
    selected,
    impact: record,
    // Clean Room accessors: A1-A3/A4/A5 scenario-independent; C1-C4/D per scenario
    getA1c4:   s => getScenarioTotalA1C4(record, s.id),
    getD:      s => getScenarioModuleValue(record, "D", s.id),
    getModule: (col, s) => {
      if (col === "A1-A3" || col === "A4" || col === "A5") return toNumber(field(record, col));
      return getScenarioModuleValue(record, col, s.id);
    },
    getFixed:  col => toNumber(field(record, col)),
    buildModGroups: () => buildModuleChartGroups(record, selected),
    getScenarioDesc: s => getScenarioInfo(prodType, s.id) || "",
    filename: `CarbonReport_${(prodType || "product").replace(/\s+/g, "_")}_${today.replace(/\s/g, "")}.pdf`
  });
}
/* ─── Competitor PDF (clean-room) ─── */
async function exportCmpPdf() {
  if (!window.LindnerPDF) {
    alert("PDF engine not loaded. Check that pdf-engine scripts are included in index.html.");
    return;
  }
  const impact = cmpState.impact;
  const selected = (cmpState.scenarios || []).filter(s => cmpState.selectedScenarios.includes(s.id));
  if (!impact || !selected.length) return;

  const competitor = cmpDom.competitorSelect.value;
  const variant = cmpDom.productVariantSelect.value;
  const fam = cmpDom.productFamilySelect.value;
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  const epd = cmpState.epds.find(r =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(competitor)
  );
  const product = cmpState.products.find(r =>
    cleanKeyText(field(r, "division")) === cleanKeyText(CMP_DIVISION) &&
    cleanKeyText(field(r, "product_family")) === cleanKeyText(fam) &&
    cleanKeyText(field(r, "competitor")) === cleanKeyText(competitor) &&
    cleanKeyText(field(r, "productvariant_comparable")) === cleanKeyText(variant)
  );

  await window.LindnerPDF.export({
    today,
    issueD: field(epd, "issuedate") || field(epd, "Issue date") || "--",
    validD: field(epd, "validto") || field(epd, "Valid to") || "--",
    titleLine1: competitor,
    titleLine2: variant,
    floorType: fam,
    techItems: [
      ["Division", CMP_DIVISION],
      ["Product family", fam || "--"],
      ["Competitor", competitor || "--"],
      ["Layer thickness", (product ? (field(product, "layerthickness") || field(product, "Layer thickness")) : "--") + " mm"],
      ["Density", (product ? (field(product, "density") || field(product, "Density")) : "--") + " kg/m\u00B3"],
      ["Declared unit", (product ? (field(product, "declaredunit") || field(product, "declared unit")) : "--") + " kg/m\u00B2"]
    ],
    selected,
    impact,
    getA1c4:   s => toNumber(field(impact, cmpImpactCol("(A1-C4)", s.id))),
    getD:      s => toNumber(field(impact, cmpImpactCol("D", s.id))),
    getModule: (col, s) => toNumber(field(impact, cmpImpactCol(col, s.id))),
    getFixed:  col => toNumber(field(impact, col)),
    buildModGroups: () => {
      const grps = [];
      const em = { C1: "Deconstruction", C2: "Transport", C3: "Waste proc.", C4: "Disposal" };
      grps.push({ key: "A1-A3", label: "A1-A3", sub: "Product stage", tone: "production",
        bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A1-A3")), seriesIndex: i })).filter(b => b.value !== null) });
      grps.push({ key: "A4", label: "A4", sub: "Transport", tone: "construction",
        bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A4")), seriesIndex: i })).filter(b => b.value !== null) });
      grps.push({ key: "A5", label: "A5", sub: "Installation", tone: "construction",
        bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, "A5")), seriesIndex: i })).filter(b => b.value !== null) });
      ["C1", "C2", "C3", "C4"].forEach(base => grps.push({ key: base, label: base, sub: em[base], tone: "endlife",
        bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, cmpImpactCol(base, s.id))), seriesIndex: i })).filter(b => b.value !== null) }));
      grps.push({ key: "D", label: "D", sub: "Benefits", tone: "benefits",
        bars: selected.map((s, i) => ({ label: s.name, value: toNumber(field(impact, cmpImpactCol("D", s.id))), seriesIndex: i })).filter(b => b.value !== null) });
      return grps.filter(g => g.bars.length > 0);
    },
    getScenarioDesc: () => "",
    filename: `CarbonReport_Competitor_${(competitor || "comp").replace(/\s+/g, "_")}_${today.replace(/\s/g, "")}.pdf`
  });
}
/* ════════════════════════════════════════════════════════════════════
   ARIA CONTEXT BUILDER — Clean Room
   ════════════════════════════════════════════════════════════════════ */
function buildCleanRoomAriaContext() {
  const ctx = { page: 'Clean Room (clean-room)', mode: 'Lindner Products' };

  // Competitor mode?
  const isCmp = document.getElementById('competitorTabBtn')?.getAttribute('aria-pressed') === 'true';
  if (isCmp && cmpState?.impact) {
    ctx.mode = 'Competitor Analysis';
    ctx.competitor = cmpDom?.competitorSelect?.value;
    ctx.productFamily = cmpDom?.productFamilySelect?.value;
    ctx.variant = cmpDom?.productVariantSelect?.value;
    ctx.fixedModules = {
      'A1-A3': field(cmpState.impact, 'A1-A3'),
      'A4': field(cmpState.impact, 'A4'),
      'A5': field(cmpState.impact, 'A5')
    };
    if (cmpState.scenarios) {
      ctx.scenarios = cmpState.scenarios.map(s => {
        const a = toNumber(field(cmpState.impact, cmpImpactCol('(A1-C4)', s.id)));
        const d = toNumber(field(cmpState.impact, cmpImpactCol('D', s.id)));
        return {
          name: s.name,
          a1c4: a?.toFixed(2),
          moduleD: d?.toFixed(2),
          net: (a !== null && d !== null) ? (a + d).toFixed(2) : null
        };
      });
    }
    return ctx;
  }

  // Lindner products mode
  const record = findSelectedProductRecord();
  if (!record) {
    ctx.userState = 'No product selected yet. User needs to pick a product family, product type, and weight.';
    return ctx;
  }

  const scenarios = getAvailableScenarios();
  const selected = scenarios.filter(s => state.selectedScenarios.includes(s.id));
  const prodType = field(record, 'Produkttyp');

  ctx.product = {
    family: field(record, 'Produktfamilie'),
    type: prodType,
    weight: field(record, 'Gewicht')
  };
  ctx.epd = { issueDate: '20.08.2025', validTo: '19.08.2030' };

  // A1-A3/A4/A5 scenario-independent; C1-C4/D per scenario
  ctx.fixedModules = {
    'A1-A3': field(record, 'A1-A3'),
    'A4': field(record, 'A4'),
    'A5': field(record, 'A5')
  };
  ctx.selectedScenarios = selected.map(s => {
    const a = getScenarioTotalA1C4(record, s.id);
    const d = getScenarioModuleValue(record, 'D', s.id);
    return {
      name: s.name,
      C1: getScenarioModuleValue(record, 'C1', s.id),
      C2: getScenarioModuleValue(record, 'C2', s.id),
      C3: getScenarioModuleValue(record, 'C3', s.id),
      C4: getScenarioModuleValue(record, 'C4', s.id),
      D: d,
      a1c4Total: a !== null ? a.toFixed(2) : null,
      netCarbon: (a !== null && d !== null) ? (a + d).toFixed(2) : null
    };
  });

  // Scenario descriptions from CSV
  if (state.scenarioInfo?.length) {
    ctx.scenarioDescriptions = {};
    scenarios.forEach(s => {
      const desc = getScenarioInfo(prodType, s.id);
      if (desc) ctx.scenarioDescriptions[s.name] = desc;
    });
  }

  // Domain note (from EPD) so ARIA explains data correctly
  ctx.note = 'A1-A3, A4, A5 are scenario-independent (same value for both scenarios). C1-C4 and D differ per scenario. A1-A3 is the dominant stage (~19.1 kg CO2eq for the 7.16 kg/m² reference product). C1 = 0. C3 = fleece/coating incineration with no Module D credit. Scenario 0 (Recycling) = 95% recycled + 5% landfill; Scenario 1 (Reuse) = 80% reused + 20% recycling.';

  return ctx;
}

/* ─── Competitor toggle button (top-left action bar) ─── */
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
    if (toggleLabel) toggleLabel.textContent = on ? tL("cleanroom.cmp.hide_competitor", "Hide Competitor") : tL("common.actions.competitor_analysis", "Competitor Analysis");
    if (switcher) switcher.style.display = on ? "" : "none";
    if (cmpTab) cmpTab.style.display = on ? "" : "none";
    // If turning OFF while competitor panel is open, switch back to Lindner
    if (!on && document.getElementById("competitorTabBtn")?.getAttribute("aria-pressed") === "true") {
      toggleCompetitorPanel(false);
    }
  }

  toggleBtn.addEventListener("click", () => setCompetitorEnabled(!competitorEnabled));
})();