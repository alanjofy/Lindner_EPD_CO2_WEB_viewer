/* co2-admin — shell only. Routing placeholders for every module beyond
   Dashboard; Dashboard is the one real view, wired to /api/health and
   /api/modules only. No editing, no migration, no publishing yet.

   Auth: relies entirely on the browser's native Basic Auth prompt
   (triggered by the first 401 with WWW-Authenticate) — same pattern
   Service Hub's own admin already uses, no custom login form. */

const NAV = [
  { group: "Overview", items: [
    { id: "dashboard", label: "Dashboard", real: true },
  ]},
  { group: "Catalog", items: [
    { id: "families", label: "Product Families" },
    { id: "types", label: "Product Types" },
  ]},
  { group: "Content", items: [
    { id: "descriptions", label: "Descriptions" },
    { id: "localization", label: "Localization" },
  ]},
  { group: "Media & Documents", items: [
    { id: "epd", label: "EPD Management" },
    { id: "images", label: "Image Library" },
  ]},
  { group: "Intelligence", items: [
    { id: "aria", label: "AI Knowledge" },
    { id: "competitor", label: "Competitor Data" },
  ]},
  { group: "System", items: [
    { id: "validation", label: "Validation" },
    { id: "publishing", label: "Publishing" },
    { id: "versions", label: "Version History" },
  ]},
];

const state = {
  route: "dashboard",
  modules: [],
  health: null,
};

const dom = {};

document.addEventListener("DOMContentLoaded", () => {
  dom.sideNav = document.getElementById("sideNav");
  dom.content = document.getElementById("content");
  dom.crumbs = document.getElementById("crumbs");
  dom.moduleSwitchLabel = document.getElementById("moduleSwitchLabel");
  dom.moduleSelect = document.getElementById("moduleSelect");

  renderNav();
  dom.moduleSelect.addEventListener("change", () => {
    const m = state.modules.find((x) => x.id === dom.moduleSelect.value);
    dom.moduleSwitchLabel.textContent = m ? m.name : "All modules";
  });

  loadModules(); // populates the module switcher and the Dashboard's module table
  setRoute("dashboard");
});

function renderNav() {
  dom.sideNav.innerHTML = NAV.map((section) => `
    <div class="nav-group">
      <div class="nav-label">${escapeHtml(section.group)}</div>
      ${section.items.map((item) => `
        <button type="button" class="nav-item" data-route="${item.id}">
          <span class="dot"></span>${escapeHtml(item.label)}
        </button>
      `).join("")}
    </div>
  `).join("");

  dom.sideNav.querySelectorAll("[data-route]").forEach((btn) => {
    btn.addEventListener("click", () => setRoute(btn.dataset.route));
  });
}

function setRoute(routeId) {
  state.route = routeId;
  dom.sideNav.querySelectorAll("[data-route]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.route === routeId);
  });
  const item = NAV.flatMap((s) => s.items).find((i) => i.id === routeId);
  dom.crumbs.innerHTML = `CO&#8322; Compass Admin / <b>${escapeHtml(item ? item.label : routeId)}</b>`;

  if (routeId === "dashboard") {
    renderDashboard();
  } else {
    renderStub(item ? item.label : routeId);
  }
}

function renderStub(label) {
  dom.content.innerHTML = `
    <div class="stub">
      <b>${escapeHtml(label)}</b>
      Not implemented yet — routing placeholder only.
    </div>
  `;
}

async function authedFetch(path) {
  // No custom Authorization header is set here: the browser attaches the
  // credentials it already cached from the native Basic Auth prompt to
  // every same-origin request automatically once challenged once.
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

async function loadModules() {
  try {
    state.modules = await authedFetch("/api/modules");
  } catch (err) {
    state.modules = null; // distinct from [] (loaded, empty) — this means the call failed
    console.error(err);
  }
  renderModuleSwitch();
  if (state.route === "dashboard") renderDashboard();
}

function renderModuleSwitch() {
  if (state.modules === null) {
    dom.moduleSwitchLabel.textContent = "Modules unavailable";
    dom.moduleSelect.innerHTML = "";
    return;
  }
  dom.moduleSwitchLabel.textContent = state.modules.length
    ? state.modules[0].name
    : "No modules configured";
  dom.moduleSelect.innerHTML = state.modules
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`)
    .join("");
}

async function renderDashboard() {
  dom.content.innerHTML = `<div class="stat-row" id="statRow"></div><div class="panel" id="modulePanel"></div>`;
  const statRow = document.getElementById("statRow");
  const modulePanel = document.getElementById("modulePanel");

  statRow.innerHTML = `
    <div class="stat-tile"><div class="n" id="statHealth">…</div><div class="l">API Status</div></div>
    <div class="stat-tile"><div class="n" id="statModuleCount">…</div><div class="l">Modules Configured</div></div>
    <div class="stat-tile"><div class="n" id="statDeclared">…</div><div class="l">Declared (real EPD)</div></div>
    <div class="stat-tile"><div class="n" id="statModeled">…</div><div class="l">Modeled (not EPD-sourced)</div></div>
  `;

  try {
    state.health = await authedFetch("/api/health");
    const el = document.getElementById("statHealth");
    el.textContent = "OK";
    el.classList.add("ok");
  } catch (err) {
    const el = document.getElementById("statHealth");
    el.textContent = "Down";
    el.classList.add("bad");
    console.error(err);
  }

  if (state.modules === null) {
    document.getElementById("statModuleCount").textContent = "—";
    document.getElementById("statDeclared").textContent = "—";
    document.getElementById("statModeled").textContent = "—";
    modulePanel.innerHTML = `<div class="empty-panel">Could not load /api/modules.</div>`;
    return;
  }

  document.getElementById("statModuleCount").textContent = state.modules.length;
  document.getElementById("statDeclared").textContent =
    state.modules.filter((m) => m.data_source_type === "declared").length;
  document.getElementById("statModeled").textContent =
    state.modules.filter((m) => m.data_source_type === "modeled").length;

  modulePanel.innerHTML = `
    <div class="panel-head">Configured Modules</div>
    ${state.modules.length ? `
      <table class="module-table">
        <thead><tr><th>Module</th><th>Output Path</th><th>EPD Subfolder</th><th>Image Convention</th><th>Data Source</th></tr></thead>
        <tbody>
          ${state.modules.map((m) => `
            <tr>
              <td><b>${escapeHtml(m.name)}</b></td>
              <td><code>${escapeHtml(m.output_path)}</code></td>
              <td><code>${escapeHtml(m.epd_subfolder)}</code></td>
              <td>${escapeHtml(m.image_convention)}</td>
              <td><span class="pill ${m.data_source_type === "modeled" ? "modeled" : "declared"}">${escapeHtml(m.data_source_type)}</span></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    ` : `<div class="empty-panel">No modules configured.</div>`}
  `;
}

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}
