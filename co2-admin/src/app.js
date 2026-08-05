/* co2-admin — Dashboard (read-only) and Product Families (full CRUD).
   Every other nav item beyond these two is still a routing placeholder.
   No CSV migration, no publishing, no Product Types yet.

   Auth: relies entirely on the browser's native Basic Auth prompt
   (triggered by the first 401 with WWW-Authenticate) — same pattern
   Service Hub's own admin already uses, no custom login form. */

const NAV = [
  { group: "Overview", items: [
    { id: "dashboard", label: "Dashboard", real: true },
  ]},
  { group: "Catalog", items: [
    { id: "families", label: "Product Families", real: true },
    { id: "types", label: "Product Types", real: true },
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
    { id: "validation", label: "Validation & Publish", real: true },
    { id: "csvManager", label: "CSV Manager", real: true },
    { id: "versions", label: "Version History", real: true },
  ]},
];

// Clean Room is this project's pilot module (smallest dataset, already
// hand-verified) — the default selection, not a hardcoded restriction:
// the module switcher and every module-scoped API call below are fully
// general, nothing is special-cased to this one id.
const DEFAULT_MODULE_ID = "clean-room";

const state = {
  route: "dashboard",
  modules: [],
  selectedModuleId: DEFAULT_MODULE_ID,
  health: null,
  families: [],
  familyFormMode: null, // null | "new" | { editingId }
  typeFamilies: [], // families of the selected module, for the Types page's family picker
  selectedFamilyId: null,
  types: [],
  typeFormMode: null, // null | "new" | { editingId }
  selectedTypeId: null,
  scenarios: [],
  moduleDescriptions: [],
  selectedCsvFile: "products.csv",
  csvView: null, // {filename, header, rows} | null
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
    state.selectedModuleId = dom.moduleSelect.value;
    renderModuleSwitch();
    if (state.route === "families") renderFamilies();
    if (state.route === "types") { state.selectedFamilyId = null; renderTypes(); }
    if (state.route === "validation") renderValidation();
    if (state.route === "csvManager") renderCsvManager();
    if (state.route === "versions") renderVersionHistory();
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
  state.familyFormMode = null;
  state.typeFormMode = null;
  dom.sideNav.querySelectorAll("[data-route]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.route === routeId);
  });
  const item = NAV.flatMap((s) => s.items).find((i) => i.id === routeId);
  dom.crumbs.innerHTML = `CO&#8322; Compass Admin / <b>${escapeHtml(item ? item.label : routeId)}</b>`;

  if (routeId === "dashboard") {
    renderDashboard();
  } else if (routeId === "families") {
    renderFamilies();
  } else if (routeId === "types") {
    renderTypes();
  } else if (routeId === "scenarios") {
    renderScenarios();
  } else if (routeId === "moduleDescriptions") {
    renderModuleDescriptions();
  } else if (routeId === "typeMedia") {
    renderTypeMedia();
  } else if (routeId === "validation") {
    renderValidation();
  } else if (routeId === "csvManager") {
    renderCsvManager();
  } else if (routeId === "versions") {
    renderVersionHistory();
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

async function authedFetch(path, options) {
  // No custom Authorization header is set here: the browser attaches the
  // credentials it already cached from the native Basic Auth prompt to
  // every same-origin request automatically once challenged once.
  const res = await fetch(path, options);
  let body = null;
  const text = await res.text();
  if (text) {
    try { body = JSON.parse(text); } catch { body = null; }
  }
  if (!res.ok) {
    const message = (body && body.error) || `${path} -> ${res.status}`;
    throw new Error(message);
  }
  return body;
}

function postJson(path, payload) {
  return authedFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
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
  if (state.route === "families") renderFamilies();
  if (state.route === "types") renderTypes();
}

function renderModuleSwitch() {
  if (state.modules === null) {
    dom.moduleSwitchLabel.textContent = "Modules unavailable";
    dom.moduleSelect.innerHTML = "";
    return;
  }
  if (!state.modules.find((m) => m.id === state.selectedModuleId) && state.modules.length) {
    state.selectedModuleId = state.modules[0].id;
  }
  const selected = state.modules.find((m) => m.id === state.selectedModuleId);
  dom.moduleSwitchLabel.textContent = selected ? selected.name : "No modules configured";
  dom.moduleSelect.innerHTML = state.modules
    .map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === state.selectedModuleId ? "selected" : ""}>${escapeHtml(m.name)}</option>`)
    .join("");
}

/* ============================== Dashboard ============================== */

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

/* ========================== Product Families ============================ */

async function renderFamilies() {
  const moduleId = state.selectedModuleId;
  dom.content.innerHTML = `
    <div class="panel" id="familyFormPanel" style="display:none;"></div>
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Product Families — ${escapeHtml(moduleId || "")}</span>
        <button type="button" class="app-btn primary" id="newFamilyBtn" style="cursor:pointer;">+ New Family</button>
      </div>
      <div id="familyTableWrap"><div class="empty-panel">Loading…</div></div>
    </div>
  `;
  document.getElementById("newFamilyBtn").addEventListener("click", () => {
    state.familyFormMode = "new";
    renderFamilyForm();
  });

  try {
    state.families = await authedFetch(`/api/product-families?module_id=${encodeURIComponent(moduleId)}`);
  } catch (err) {
    document.getElementById("familyTableWrap").innerHTML =
      `<div class="empty-panel">Could not load families: ${escapeHtml(err.message)}</div>`;
    console.error(err);
    return;
  }
  renderFamilyTable();
}

function renderFamilyTable() {
  const wrap = document.getElementById("familyTableWrap");
  if (!wrap) return;
  if (!state.families.length) {
    wrap.innerHTML = `<div class="empty-panel">No product families yet for this module. Use "New Family" to add one.</div>`;
    return;
  }
  wrap.innerHTML = `
    <table class="module-table">
      <thead><tr><th>Slug</th><th>Display Name</th><th>Status</th><th>Updated</th><th></th></tr></thead>
      <tbody>
        ${state.families.map((f) => `
          <tr>
            <td><code>${escapeHtml(f.slug)}</code></td>
            <td>${escapeHtml(f.display_name)}</td>
            <td><span class="pill ${f.status === "published" ? "declared" : "modeled"}">${escapeHtml(f.status)}</span></td>
            <td>${escapeHtml(f.updated_by || "—")}, ${formatTimestamp(f.updated_at)}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="app-btn" data-edit="${f.id}" style="cursor:pointer;">Edit</button>
              <button type="button" class="app-btn" data-delete="${f.id}" style="cursor:pointer; color:var(--bad);">Delete</button>
            </td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  wrap.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.familyFormMode = { editingId: Number(btn.dataset.edit) };
      renderFamilyForm();
    });
  });
  wrap.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => onDeleteFamily(Number(btn.dataset.delete)));
  });
}

function renderFamilyForm() {
  const panel = document.getElementById("familyFormPanel");
  if (!panel || !state.familyFormMode) {
    if (panel) panel.style.display = "none";
    return;
  }
  const editing = typeof state.familyFormMode === "object";
  const existing = editing ? state.families.find((f) => f.id === state.familyFormMode.editingId) : null;

  panel.style.display = "block";
  panel.innerHTML = `
    <div class="panel-head">${editing ? "Edit Family" : "New Family"}</div>
    <form id="familyForm" style="padding:16px; display:grid; gap:12px; grid-template-columns:1fr 1fr;">
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Slug
        <input name="slug" required value="${escapeAttr(existing ? existing.slug : "")}"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Display Name
        <input name="display_name" required value="${escapeAttr(existing ? existing.display_name : "")}"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Status
        <select name="status" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          <option value="draft" ${(!existing || existing.status === "draft") ? "selected" : ""}>Draft</option>
          <option value="published" ${(existing && existing.status === "published") ? "selected" : ""}>Published</option>
        </select>
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Image filename ${editing ? "" : "(set after creating)"}
        <input name="image_filename" ${editing ? "" : "disabled"} placeholder="e.g. multicleanlvt437.png"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <div style="display:flex; align-items:flex-end; gap:8px;">
        <button type="submit" class="app-btn primary" style="cursor:pointer;">${editing ? "Save" : "Create"}</button>
        <button type="button" class="app-btn" id="cancelFamilyForm" style="cursor:pointer;">Cancel</button>
      </div>
      <div id="familyFormError" style="grid-column:1 / -1; color:var(--bad); font-size:12.5px;"></div>
    </form>
  `;
  document.getElementById("cancelFamilyForm").addEventListener("click", () => {
    state.familyFormMode = null;
    renderFamilyForm();
  });
  document.getElementById("familyForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const payload = {
      slug: form.get("slug"),
      display_name: form.get("display_name"),
      status: form.get("status"),
    };
    if (!editing) payload.module_id = state.selectedModuleId;
    onSaveFamily(editing ? state.familyFormMode.editingId : null, payload, form.get("image_filename"));
  });
}

async function onSaveFamily(editingId, payload, imageFilename) {
  const errorEl = document.getElementById("familyFormError");
  try {
    if (editingId) {
      await postJson(`/api/product-families/${editingId}/edit`, payload);
      if (imageFilename && imageFilename.trim()) {
        await postJson(`/api/product-families/${editingId}/image`, { filename: imageFilename.trim() });
      }
    } else {
      await postJson("/api/product-families", payload);
    }
  } catch (err) {
    if (errorEl) errorEl.textContent = err.message;
    console.error(err);
    return;
  }
  state.familyFormMode = null;
  await renderFamilies();
}

async function onDeleteFamily(id) {
  const family = state.families.find((f) => f.id === id);
  const label = family ? family.display_name : `#${id}`;
  if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return;
  try {
    await postJson(`/api/product-families/${id}/delete`, {});
  } catch (err) {
    window.alert(`Could not delete: ${err.message}`);
    console.error(err);
    return;
  }
  await renderFamilies();
}

/* =========================== Product Types =============================== */

async function renderTypes() {
  const moduleId = state.selectedModuleId;
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head">Family</div>
      <div style="padding:16px;"><select id="typeFamilySelect" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px; min-width:260px;"></select></div>
    </div>
    <div class="panel" id="typeFormPanel" style="display:none;"></div>
    <div class="panel" id="typeListPanel" style="display:none;">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span id="typeListTitle">Product Types</span>
        <button type="button" class="app-btn primary" id="newTypeBtn" style="cursor:pointer;">+ New Product Type</button>
      </div>
      <div id="typeTableWrap"><div class="empty-panel">Loading…</div></div>
    </div>
  `;

  try {
    state.typeFamilies = await authedFetch(`/api/product-families?module_id=${encodeURIComponent(moduleId)}`);
  } catch (err) {
    dom.content.innerHTML = `<div class="panel"><div class="empty-panel">Could not load families: ${escapeHtml(err.message)}</div></div>`;
    console.error(err);
    return;
  }

  const familySelect = document.getElementById("typeFamilySelect");
  if (!state.typeFamilies.length) {
    familySelect.innerHTML = `<option value="">No families in this module yet</option>`;
    document.getElementById("typeListPanel").style.display = "none";
    return;
  }
  if (!state.typeFamilies.find((f) => f.id === state.selectedFamilyId)) {
    state.selectedFamilyId = state.typeFamilies[0].id;
  }
  familySelect.innerHTML = state.typeFamilies
    .map((f) => `<option value="${f.id}" ${f.id === state.selectedFamilyId ? "selected" : ""}>${escapeHtml(f.display_name)}</option>`)
    .join("");
  familySelect.addEventListener("change", () => {
    state.selectedFamilyId = Number(familySelect.value);
    state.typeFormMode = null;
    loadTypesForFamily();
  });

  document.getElementById("typeListPanel").style.display = "block";
  document.getElementById("newTypeBtn").addEventListener("click", () => {
    state.typeFormMode = "new";
    renderTypeForm();
  });

  await loadTypesForFamily();
}

async function loadTypesForFamily() {
  const family = state.typeFamilies.find((f) => f.id === state.selectedFamilyId);
  document.getElementById("typeListTitle").textContent =
    `Product Types — ${family ? family.display_name : ""}`;
  try {
    state.types = await authedFetch(`/api/product-types?family_id=${state.selectedFamilyId}`);
  } catch (err) {
    document.getElementById("typeTableWrap").innerHTML =
      `<div class="empty-panel">Could not load product types: ${escapeHtml(err.message)}</div>`;
    console.error(err);
    return;
  }
  renderTypeTable();
}

function renderTypeTable() {
  const wrap = document.getElementById("typeTableWrap");
  if (!wrap) return;
  if (!state.types.length) {
    wrap.innerHTML = `<div class="empty-panel">No product types yet for this family. Use "New Product Type" to add one.</div>`;
    return;
  }
  wrap.innerHTML = `
    <table class="module-table">
      <thead><tr><th>Slug</th><th>Variant</th><th>Weight</th><th>Status</th><th>Updated</th><th></th></tr></thead>
      <tbody>
        ${state.types.map((t) => `
          <tr>
            <td><code>${escapeHtml(t.slug)}</code></td>
            <td>${t.variant ? escapeHtml(t.variant) : "—"}</td>
            <td>${escapeHtml(formatWeight(t))}</td>
            <td><span class="pill ${t.status === "published" ? "declared" : "modeled"}">${escapeHtml(t.status)}</span></td>
            <td>${escapeHtml(t.updated_by || "—")}, ${formatTimestamp(t.updated_at)}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="app-btn" data-scenarios="${t.id}" style="cursor:pointer;">Scenarios</button>
              <button type="button" class="app-btn" data-descriptions="${t.id}" style="cursor:pointer;">Descriptions</button>
              <button type="button" class="app-btn" data-media="${t.id}" style="cursor:pointer;">Media</button>
              <button type="button" class="app-btn" data-edit="${t.id}" style="cursor:pointer;">Edit</button>
              <button type="button" class="app-btn" data-delete="${t.id}" style="cursor:pointer; color:var(--bad);">Delete</button>
            </td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  wrap.querySelectorAll("[data-scenarios]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedTypeId = Number(btn.dataset.scenarios);
      setRoute("scenarios");
    });
  });
  wrap.querySelectorAll("[data-descriptions]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedTypeId = Number(btn.dataset.descriptions);
      setRoute("moduleDescriptions");
    });
  });
  wrap.querySelectorAll("[data-media]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedTypeId = Number(btn.dataset.media);
      setRoute("typeMedia");
    });
  });
  wrap.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.typeFormMode = { editingId: Number(btn.dataset.edit) };
      renderTypeForm();
    });
  });
  wrap.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => onDeleteType(Number(btn.dataset.delete)));
  });
}

function formatWeight(t) {
  if (t.weight_value == null) return "—";
  const num = t.weight_display || String(t.weight_value);
  if (t.dimension_note) return `${num} (${t.dimension_note})`;
  if (t.weight_unit && t.weight_unit !== "kg") return `${num} (${t.weight_unit})`;
  return num;
}

function weightText(t) {
  if (!t || t.weight_value == null) return "";
  const num = t.weight_display || String(t.weight_value);
  const paren = t.dimension_note || (t.weight_unit && t.weight_unit !== "kg" ? t.weight_unit : "");
  return paren ? `${num} (${paren})` : num;
}

function renderTypeForm() {
  const panel = document.getElementById("typeFormPanel");
  if (!panel || !state.typeFormMode) {
    if (panel) panel.style.display = "none";
    return;
  }
  const editing = typeof state.typeFormMode === "object";
  const existing = editing ? state.types.find((t) => t.id === state.typeFormMode.editingId) : null;

  panel.style.display = "block";
  panel.innerHTML = `
    <div class="panel-head">${editing ? "Edit Product Type" : "New Product Type"}</div>
    <form id="typeForm" style="padding:16px; display:grid; gap:12px; grid-template-columns:1fr 1fr;">
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Slug
        <input name="slug" required value="${escapeAttr(existing ? existing.slug : "")}"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Variant (optional - only needed when a module has multiple variants per type, e.g. Boden)
        <input name="variant" value="${escapeAttr(existing ? existing.variant || "" : "")}"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Weight (as in Gewicht column, e.g. "34.69 (1000x500)")
        <input name="weight_text" value="${escapeAttr(weightText(existing))}" placeholder="34.69 (1000x500)"
          style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Status
        <select name="status" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          <option value="draft" ${(!existing || existing.status === "draft") ? "selected" : ""}>Draft</option>
          <option value="published" ${(existing && existing.status === "published") ? "selected" : ""}>Published</option>
        </select>
      </label>
      <div style="display:flex; align-items:flex-end; gap:8px;">
        <button type="submit" class="app-btn primary" style="cursor:pointer;">${editing ? "Save" : "Create"}</button>
        <button type="button" class="app-btn" id="cancelTypeForm" style="cursor:pointer;">Cancel</button>
      </div>
      <div id="typeFormError" style="grid-column:1 / -1; color:var(--bad); font-size:12.5px;"></div>
    </form>
  `;
  document.getElementById("cancelTypeForm").addEventListener("click", () => {
    state.typeFormMode = null;
    renderTypeForm();
  });
  document.getElementById("typeForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const payload = {
      slug: form.get("slug"),
      variant: form.get("variant"),
      weight_text: form.get("weight_text"),
      status: form.get("status"),
    };
    if (!editing) payload.family_id = state.selectedFamilyId;
    onSaveType(editing ? state.typeFormMode.editingId : null, payload);
  });
}

async function onSaveType(editingId, payload) {
  const errorEl = document.getElementById("typeFormError");
  try {
    if (editingId) {
      await postJson(`/api/product-types/${editingId}/edit`, payload);
    } else {
      await postJson("/api/product-types", payload);
    }
  } catch (err) {
    if (errorEl) errorEl.textContent = err.message;
    console.error(err);
    return;
  }
  state.typeFormMode = null;
  await loadTypesForFamily();
  renderTypeForm();
}

async function onDeleteType(id) {
  const type = state.types.find((t) => t.id === id);
  const label = type ? type.slug : `#${id}`;
  if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return;
  try {
    await postJson(`/api/product-types/${id}/delete`, {});
  } catch (err) {
    window.alert(`Could not delete: ${err.message}`);
    console.error(err);
    return;
  }
  await loadTypesForFamily();
}

/* ==================== Scenarios & Impacts (per Product Type) ============= */

const EN15804_MODULES = ["A1-A3", "A4", "A5", "C1", "C2", "C3", "C4", "D"];

async function renderScenarios() {
  const type = state.types.find((t) => t.id === state.selectedTypeId);
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Scenarios &amp; Impacts — <code>${escapeHtml(type ? type.slug : `#${state.selectedTypeId}`)}</code></span>
        <div>
          <button type="button" class="app-btn" id="backToTypesBtn" style="cursor:pointer;">&larr; Product Types</button>
          <button type="button" class="app-btn primary" id="newScenarioBtn" style="cursor:pointer;">+ New Scenario</button>
        </div>
      </div>
      <div id="scenarioFormWrap"></div>
      <div id="scenarioCards"><div class="empty-panel">Loading…</div></div>
    </div>
  `;
  document.getElementById("backToTypesBtn").addEventListener("click", () => setRoute("types"));
  document.getElementById("newScenarioBtn").addEventListener("click", () => renderNewScenarioForm());

  try {
    state.scenarios = await authedFetch(`/api/scenarios?product_type_id=${state.selectedTypeId}`);
  } catch (err) {
    document.getElementById("scenarioCards").innerHTML =
      `<div class="empty-panel">Could not load scenarios: ${escapeHtml(err.message)}</div>`;
    console.error(err);
    return;
  }
  renderScenarioCards();
}

function renderNewScenarioForm() {
  const wrap = document.getElementById("scenarioFormWrap");
  if (!wrap) return;
  const usedPositions = state.scenarios.map((s) => s.position);
  const free = [1, 2, 3].filter((p) => !usedPositions.includes(p));
  if (!free.length) {
    wrap.innerHTML = `<div class="empty-panel" style="margin:0 16px 16px;">All 3 scenario positions are already used for this product type.</div>`;
    return;
  }
  wrap.innerHTML = `
    <form id="newScenarioForm" style="padding:0 16px 16px; display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Position
        <select name="position" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          ${free.map((p) => `<option value="${p}">${p}</option>`).join("")}
        </select>
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Name
        <input name="name" required placeholder="e.g. Recycling" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
      </label>
      <button type="submit" class="app-btn primary" style="cursor:pointer;">Create</button>
      <button type="button" class="app-btn" id="cancelNewScenario" style="cursor:pointer;">Cancel</button>
      <div id="newScenarioError" style="width:100%; color:var(--bad); font-size:12.5px;"></div>
    </form>
  `;
  document.getElementById("cancelNewScenario").addEventListener("click", () => { wrap.innerHTML = ""; });
  document.getElementById("newScenarioForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const errorEl = document.getElementById("newScenarioError");
    try {
      await postJson("/api/scenarios", {
        product_type_id: state.selectedTypeId,
        position: Number(form.get("position")),
        name: form.get("name"),
        status: "draft",
      });
    } catch (err) {
      errorEl.textContent = err.message;
      return;
    }
    wrap.innerHTML = "";
    state.scenarios = await authedFetch(`/api/scenarios?product_type_id=${state.selectedTypeId}`);
    renderScenarioCards();
  });
}

function renderScenarioCards() {
  const wrap = document.getElementById("scenarioCards");
  if (!wrap) return;
  if (!state.scenarios.length) {
    wrap.innerHTML = `<div class="empty-panel">No scenarios yet for this product type. Use "New Scenario" to add one.</div>`;
    return;
  }
  wrap.innerHTML = state.scenarios.map((s) => `
    <form class="scenario-card" data-scenario-id="${s.id}" style="border-top:1px solid var(--rule); padding:16px; display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Position ${s.position}
          <input name="name" required value="${escapeAttr(s.name)}"
            style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px; min-width:180px;">
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Status
          <select name="status" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
            <option value="draft" ${s.status === "draft" ? "selected" : ""}>Draft</option>
            <option value="published" ${s.status === "published" ? "selected" : ""}>Published</option>
          </select>
        </label>
        <button type="submit" class="app-btn primary" style="cursor:pointer;">Save</button>
        <button type="button" class="app-btn" data-delete-scenario="${s.id}" style="cursor:pointer; color:var(--bad);">Delete</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(8, 1fr); gap:8px;">
        ${EN15804_MODULES.map((m) => `
          <label style="display:flex; flex-direction:column; gap:4px; font-size:10.5px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            ${m}
            <input name="impact_${m}" type="number" step="any" value="${s.impacts[m] != null ? s.impacts[m] : ""}"
              style="border:1px solid var(--rule); border-radius:6px; padding:6px 7px; font-size:13px;">
          </label>
        `).join("")}
      </div>
      <div style="display:grid; gap:10px; grid-template-columns:1fr 1fr;">
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Scenario Name (EN) <span style="font-weight:400; text-transform:none; color:var(--ink-soft);">— blank uses the Position ${s.position} name above</span>
          <input name="name_en" value="${escapeAttr(s.i18n.en.name || "")}"
            style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Scenario Name (DE) <span style="font-weight:400; text-transform:none; color:var(--ink-soft);">— e.g. "Wiederverwendung"</span>
          <input name="name_de" value="${escapeAttr(s.i18n.de.name || "")}"
            style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Description (EN)
          <textarea name="description_en" rows="2"
            style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px; font-family:inherit; resize:vertical;">${escapeHtml(s.i18n.en.description || "")}</textarea>
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
          Description (DE)
          <textarea name="description_de" rows="2"
            style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px; font-family:inherit; resize:vertical;">${escapeHtml(s.i18n.de.description || "")}</textarea>
        </label>
      </div>
      <div class="scenario-error" style="color:var(--bad); font-size:12.5px;"></div>
    </form>
  `).join("");

  wrap.querySelectorAll(".scenario-card").forEach((card) => {
    const scenarioId = Number(card.dataset.scenarioId);
    card.addEventListener("submit", (e) => {
      e.preventDefault();
      onSaveScenario(scenarioId, card);
    });
  });
  wrap.querySelectorAll("[data-delete-scenario]").forEach((btn) => {
    btn.addEventListener("click", () => onDeleteScenario(Number(btn.dataset.deleteScenario)));
  });
}

async function onSaveScenario(scenarioId, card) {
  const errorEl = card.querySelector(".scenario-error");
  const form = new FormData(card);
  const impacts = {};
  EN15804_MODULES.forEach((m) => {
    const raw = form.get(`impact_${m}`);
    impacts[m] = raw === "" || raw === null ? null : Number(raw);
  });
  try {
    await postJson(`/api/scenarios/${scenarioId}/edit`, { name: form.get("name"), status: form.get("status") });
    await postJson(`/api/scenarios/${scenarioId}/impacts`, impacts);
    await postJson(`/api/scenarios/${scenarioId}/description`, {
      en: { name: form.get("name_en") || null, description: form.get("description_en") || null },
      de: { name: form.get("name_de") || null, description: form.get("description_de") || null },
    });
  } catch (err) {
    errorEl.textContent = err.message;
    console.error(err);
    return;
  }
  errorEl.textContent = "";
  state.scenarios = await authedFetch(`/api/scenarios?product_type_id=${state.selectedTypeId}`);
  renderScenarioCards();
}

async function onDeleteScenario(id) {
  const scenario = state.scenarios.find((s) => s.id === id);
  const label = scenario ? scenario.name : `#${id}`;
  if (!window.confirm(`Delete scenario "${label}" and all its impact values? This cannot be undone.`)) return;
  try {
    await postJson(`/api/scenarios/${id}/delete`, {});
  } catch (err) {
    window.alert(`Could not delete: ${err.message}`);
    console.error(err);
    return;
  }
  state.scenarios = await authedFetch(`/api/scenarios?product_type_id=${state.selectedTypeId}`);
  renderScenarioCards();
}

/* =============== Module Descriptions (per Product Type) =================== */

const MODULE_DESCRIPTION_FIELDS = ["general", "a1", "a2", "a3", "s1", "s2", "s3"];

async function renderModuleDescriptions() {
  const type = state.types.find((t) => t.id === state.selectedTypeId);
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Module Descriptions — <code>${escapeHtml(type ? type.slug : `#${state.selectedTypeId}`)}</code></span>
        <button type="button" class="app-btn" id="backToTypesBtn2" style="cursor:pointer;">&larr; Product Types</button>
      </div>
      <div id="moduleDescAddWrap"></div>
      <div id="moduleDescCards"><div class="empty-panel">Loading…</div></div>
    </div>
  `;
  document.getElementById("backToTypesBtn2").addEventListener("click", () => setRoute("types"));

  try {
    state.moduleDescriptions = await authedFetch(`/api/module-descriptions?product_type_id=${state.selectedTypeId}`);
  } catch (err) {
    document.getElementById("moduleDescCards").innerHTML =
      `<div class="empty-panel">Could not load module descriptions: ${escapeHtml(err.message)}</div>`;
    console.error(err);
    return;
  }
  renderModuleDescAdd();
  renderModuleDescCards();
}

function renderModuleDescAdd() {
  const wrap = document.getElementById("moduleDescAddWrap");
  if (!wrap) return;
  const used = state.moduleDescriptions.map((m) => m.module_code);
  const free = EN15804_MODULES.filter((m) => !used.includes(m));
  if (!free.length) {
    wrap.innerHTML = "";
    return;
  }
  wrap.innerHTML = `
    <div style="padding:16px; display:flex; gap:8px; align-items:flex-end;">
      <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Add module
        <select id="moduleDescAddSelect" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          ${free.map((m) => `<option value="${m}">${m}</option>`).join("")}
        </select>
      </label>
      <button type="button" class="app-btn primary" id="moduleDescAddBtn" style="cursor:pointer;">+ Add</button>
    </div>
  `;
  document.getElementById("moduleDescAddBtn").addEventListener("click", async () => {
    const moduleCode = document.getElementById("moduleDescAddSelect").value;
    try {
      await postJson("/api/module-descriptions", { product_type_id: state.selectedTypeId, module_code: moduleCode });
    } catch (err) {
      window.alert(`Could not add: ${err.message}`);
      return;
    }
    state.moduleDescriptions = await authedFetch(`/api/module-descriptions?product_type_id=${state.selectedTypeId}`);
    renderModuleDescAdd();
    renderModuleDescCards();
  });
}

function renderModuleDescCards() {
  const wrap = document.getElementById("moduleDescCards");
  if (!wrap) return;
  if (!state.moduleDescriptions.length) {
    wrap.innerHTML = `<div class="empty-panel">No module descriptions yet for this product type.</div>`;
    return;
  }
  wrap.innerHTML = state.moduleDescriptions.map((m) => `
    <form class="module-desc-card" data-id="${m.id}" style="border-top:1px solid var(--rule); padding:16px; display:flex; flex-direction:column; gap:10px;">
      <div style="display:flex; align-items:center; justify-content:space-between;">
        <b>${escapeHtml(m.module_code)}</b>
        <div>
          <button type="submit" class="app-btn primary" style="cursor:pointer;">Save</button>
          <button type="button" class="app-btn" data-delete-desc="${m.id}" style="cursor:pointer; color:var(--bad);">Delete</button>
        </div>
      </div>
      <div style="display:grid; gap:10px; grid-template-columns:1fr 1fr;">
        ${["en", "de"].map((lang) => `
          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">${lang.toUpperCase()}</div>
            ${MODULE_DESCRIPTION_FIELDS.map((f) => `
              <label style="display:flex; flex-direction:column; gap:4px; font-size:10.5px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
                ${f}
                <textarea name="${lang}_${f}" rows="2"
                  style="border:1px solid var(--rule); border-radius:6px; padding:6px 7px; font-size:12.5px; font-family:inherit; resize:vertical;">${escapeHtml(m.i18n[lang][f] || "")}</textarea>
              </label>
            `).join("")}
          </div>
        `).join("")}
      </div>
      <div class="module-desc-error" style="color:var(--bad); font-size:12.5px;"></div>
    </form>
  `).join("");

  wrap.querySelectorAll(".module-desc-card").forEach((card) => {
    const id = Number(card.dataset.id);
    card.addEventListener("submit", (e) => {
      e.preventDefault();
      onSaveModuleDescription(id, card);
    });
  });
  wrap.querySelectorAll("[data-delete-desc]").forEach((btn) => {
    btn.addEventListener("click", () => onDeleteModuleDescription(Number(btn.dataset.deleteDesc)));
  });
}

async function onSaveModuleDescription(id, card) {
  const errorEl = card.querySelector(".module-desc-error");
  const form = new FormData(card);
  const payload = { en: {}, de: {} };
  ["en", "de"].forEach((lang) => {
    MODULE_DESCRIPTION_FIELDS.forEach((f) => {
      payload[lang][f] = form.get(`${lang}_${f}`) || null;
    });
  });
  try {
    await postJson(`/api/module-descriptions/${id}/content`, payload);
  } catch (err) {
    errorEl.textContent = err.message;
    console.error(err);
    return;
  }
  errorEl.textContent = "";
}

async function onDeleteModuleDescription(id) {
  const entry = state.moduleDescriptions.find((m) => m.id === id);
  const label = entry ? entry.module_code : `#${id}`;
  if (!window.confirm(`Delete the "${label}" description? This cannot be undone.`)) return;
  try {
    await postJson(`/api/module-descriptions/${id}/delete`, {});
  } catch (err) {
    window.alert(`Could not delete: ${err.message}`);
    console.error(err);
    return;
  }
  state.moduleDescriptions = await authedFetch(`/api/module-descriptions?product_type_id=${state.selectedTypeId}`);
  renderModuleDescAdd();
  renderModuleDescCards();
}

/* ==================== Media & EPD (per Product Type) ====================== */

async function renderTypeMedia() {
  const type = state.types.find((t) => t.id === state.selectedTypeId);
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Media &amp; EPD — <code>${escapeHtml(type ? type.slug : `#${state.selectedTypeId}`)}</code></span>
        <button type="button" class="app-btn" id="backToTypesBtn3" style="cursor:pointer;">&larr; Product Types</button>
      </div>
      <div style="padding:16px; border-bottom:1px solid var(--rule);">
        <div style="font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700; margin-bottom:6px;">Current image</div>
        <div id="typeImageCurrent" style="margin-bottom:10px;">—</div>
        <form id="typeImageForm" style="display:flex; gap:8px; align-items:flex-end;">
          <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            Image filename (must already exist in the module folder)
            <input name="filename" placeholder="e.g. multicleanlvt437.png" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px; min-width:280px;">
          </label>
          <button type="submit" class="app-btn primary" style="cursor:pointer;">Set Image</button>
        </form>
        <div id="typeImageError" style="color:var(--bad); font-size:12.5px; margin-top:6px;"></div>
      </div>
      <div style="padding:16px; display:flex; align-items:center; justify-content:space-between;">
        <div style="font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">Linked EPD documents</div>
      </div>
      <div id="typeEpdTableWrap"><div class="empty-panel">Loading…</div></div>
      <div style="padding:16px; border-top:1px solid var(--rule);">
        <form id="typeEpdForm" style="display:grid; gap:10px; grid-template-columns:1fr 1fr;">
          <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            PDF filename (in the module's EPD subfolder)
            <input name="filename" required placeholder="e.g. lca-nb-b-163-....pdf" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            EPD number
            <input name="epd_number" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            Issuing program
            <input name="issuing_program" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          </label>
          <label style="display:flex; flex-direction:column; gap:4px; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
            Issue date
            <input name="issue_date" type="date" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
          </label>
          <div style="display:flex; align-items:flex-end;">
            <button type="submit" class="app-btn primary" style="cursor:pointer;">+ Link EPD</button>
          </div>
          <div id="typeEpdError" style="grid-column:1 / -1; color:var(--bad); font-size:12.5px;"></div>
        </form>
      </div>
    </div>
  `;
  document.getElementById("backToTypesBtn3").addEventListener("click", () => setRoute("types"));

  document.getElementById("typeImageCurrent").textContent = type && type.image_asset_id
    ? `Asset #${type.image_asset_id}` : "No image set.";

  document.getElementById("typeImageForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const filename = new FormData(e.target).get("filename");
    const errorEl = document.getElementById("typeImageError");
    try {
      const updated = await postJson(`/api/product-types/${state.selectedTypeId}/image`, { filename });
      const idx = state.types.findIndex((t) => t.id === state.selectedTypeId);
      if (idx >= 0) state.types[idx] = updated;
      document.getElementById("typeImageCurrent").textContent = `Asset #${updated.image_asset_id} (${escapeHtml(filename)})`;
      errorEl.textContent = "";
    } catch (err) {
      errorEl.textContent = err.message;
    }
  });

  document.getElementById("typeEpdForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const errorEl = document.getElementById("typeEpdError");
    try {
      await postJson(`/api/product-types/${state.selectedTypeId}/epd`, {
        filename: form.get("filename"),
        epd_number: form.get("epd_number"),
        issuing_program: form.get("issuing_program"),
        issue_date: form.get("issue_date"),
      });
    } catch (err) {
      errorEl.textContent = err.message;
      return;
    }
    errorEl.textContent = "";
    e.target.reset();
    await loadTypeEpds();
  });

  await loadTypeEpds();
}

async function loadTypeEpds() {
  const wrap = document.getElementById("typeEpdTableWrap");
  let epds;
  try {
    epds = await authedFetch(`/api/product-types/${state.selectedTypeId}/epd`);
  } catch (err) {
    wrap.innerHTML = `<div class="empty-panel">Could not load EPDs: ${escapeHtml(err.message)}</div>`;
    return;
  }
  if (!epds.length) {
    wrap.innerHTML = `<div class="empty-panel">No EPD documents linked yet.</div>`;
    return;
  }
  wrap.innerHTML = `
    <table class="module-table">
      <thead><tr><th>EPD Number</th><th>Program</th><th>Issued</th><th>File</th><th></th></tr></thead>
      <tbody>
        ${epds.map((e) => `
          <tr>
            <td>${escapeHtml(e.epd_number || "—")}</td>
            <td>${escapeHtml(e.issuing_program || "—")}</td>
            <td>${escapeHtml(e.issue_date || "—")}</td>
            <td><code>${escapeHtml(e.filename)}</code></td>
            <td><button type="button" class="app-btn" data-unlink-epd="${e.id}" style="cursor:pointer; color:var(--bad);">Unlink</button></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  wrap.querySelectorAll("[data-unlink-epd]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await postJson(`/api/product-types/${state.selectedTypeId}/epd/${btn.dataset.unlinkEpd}/unlink`, {});
      } catch (err) {
        window.alert(`Could not unlink: ${err.message}`);
        return;
      }
      await loadTypeEpds();
    });
  });
}

/* ============================ CSV Manager ================================= */

// Mirrors backend publish.GENERATED_CSV_NAMES (no shared-constant
// mechanism across the Python/JS boundary — same duplication already
// accepted for EN15804_MODULES between db.py/publish.py and this file).
// The legacy unsuffixed scenario_info.csv/module_info.csv are gone -
// every generated file is uploadable now, no exclusion list needed.
// Each module's generated CSV filenames can differ completely (Clean
// Room's 6-file shape isn't universal - see publish.py's MODULE_FILE_BUILDERS)
// - GET /api/modules includes csv_names per module so this reads the real
// list for whichever module is currently selected instead of a fixed one.
function csvNamesForSelectedModule() {
  const module = state.modules.find((m) => m.id === state.selectedModuleId);
  return (module && module.csv_names) || [];
}

// The full pipeline this page represents, in order - shown as a fixed
// legend so it's always visible which stage comes next, per stage 7 of
// the Clean Room finalization spec ("users should always understand
// where data currently lives"). SQLite has no separate UI state of its
// own here (it's the database everything else reads from/writes to);
// Preview/Publish/Revision History are deliberate links into the
// Validation & Publish / Version History pages rather than a second
// copy of those buttons - one implementation, not two.
const CSV_PIPELINE_STAGES = [
  "Published CSV", "Uploaded CSV", "Compare", "Import", "SQLite", "Preview", "Publish",
];

async function renderCsvManager() {
  const moduleId = state.selectedModuleId;
  const moduleCsvNames = csvNamesForSelectedModule();
  if (!moduleCsvNames.includes(state.selectedCsvFile)) {
    state.selectedCsvFile = moduleCsvNames[0] || "";
  }
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
        <span>CSV Manager — ${escapeHtml(moduleId || "")}</span>
        <div style="display:flex; gap:8px; align-items:center;">
          <select id="csvFileSelect" style="border:1px solid var(--rule); border-radius:6px; padding:7px 9px; font-size:13px;">
            ${csvNamesForSelectedModule().map((f) => `<option value="${f}" ${f === state.selectedCsvFile ? "selected" : ""}>${f}</option>`).join("")}
          </select>
          <button type="button" class="app-btn" id="csvDownloadBtn" style="cursor:pointer;">Download</button>
        </div>
      </div>
      <div style="padding:10px 16px; border-bottom:1px solid var(--rule); display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-family:ui-monospace,monospace; font-size:11.5px; color:var(--ink-soft);">
        ${CSV_PIPELINE_STAGES.map((s, i) => `
          <span style="padding:3px 8px; border-radius:5px; background:var(--mono-bg, rgba(127,127,127,.12));">${escapeHtml(s)}</span>
          ${i < CSV_PIPELINE_STAGES.length - 1 ? '<span aria-hidden="true">→</span>' : ""}
        `).join("")}
        <span style="margin-left:auto; display:flex; gap:8px;">
          <a href="#" id="csvGotoValidation" style="font-size:12px;">Preview / Publish →</a>
          <a href="#" id="csvGotoVersions" style="font-size:12px;">Revision History →</a>
        </span>
      </div>
      <div style="padding:10px 16px 0; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
        Published CSV (live in ${escapeHtml((state.modules.find((m) => m.id === moduleId) || {}).output_path || "")})
      </div>
      <div id="csvViewWrap"><div class="empty-panel">Loading…</div></div>
      <div id="csvUploadWrap"></div>
    </div>
  `;
  document.getElementById("csvGotoValidation").addEventListener("click", (e) => { e.preventDefault(); setRoute("validation"); });
  document.getElementById("csvGotoVersions").addEventListener("click", (e) => { e.preventDefault(); setRoute("versions"); });
  document.getElementById("csvFileSelect").addEventListener("change", (e) => {
    state.selectedCsvFile = e.target.value;
    loadCsvView();
    renderCsvUploadPanel();
  });
  document.getElementById("csvDownloadBtn").addEventListener("click", () => {
    window.open(`/api/modules/${encodeURIComponent(moduleId)}/csv/${encodeURIComponent(state.selectedCsvFile)}?download=1`, "_blank");
  });
  renderCsvUploadPanel();
  await loadCsvView();
}

function renderCsvUploadPanel() {
  const wrap = document.getElementById("csvUploadWrap");
  if (!wrap) return;
  if (!csvNamesForSelectedModule().includes(state.selectedCsvFile)) {
    wrap.innerHTML = `<div class="empty-panel">"${escapeHtml(state.selectedCsvFile)}" is a compatibility mirror of the "_en" file — upload to that file instead.</div>`;
    return;
  }
  wrap.innerHTML = `
    <div style="padding:16px; border-top:1px solid var(--rule); display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
      <input type="file" id="csvUploadInput" accept=".csv" style="font-size:13px;">
      <button type="button" class="app-btn primary" id="csvUploadBtn" style="cursor:pointer;">Upload &amp; Validate</button>
      <button type="button" class="app-btn" id="csvCompareBtn" style="cursor:pointer;">Compare Changes</button>
      <span id="csvUploadResult" style="font-size:13px;"></span>
    </div>
    <div id="csvStagedWrap"></div>
    <div id="csvCompareWrap"></div>
  `;
  document.getElementById("csvUploadBtn").addEventListener("click", onUploadCsv);
  document.getElementById("csvCompareBtn").addEventListener("click", onCompareCsv);
  loadStagedCsvView(); // show whatever's already staged, e.g. after navigating back to this page
}

async function loadStagedCsvView() {
  const wrap = document.getElementById("csvStagedWrap");
  if (!wrap) return;
  let staged;
  try {
    staged = await authedFetch(`/api/modules/${encodeURIComponent(state.selectedModuleId)}/csv/${encodeURIComponent(state.selectedCsvFile)}/staged`);
  } catch {
    wrap.innerHTML = ""; // nothing staged yet - not an error, just nothing to show
    return;
  }
  wrap.innerHTML = `
    <div style="padding:12px 16px 0; font-size:11px; text-transform:uppercase; color:var(--ink-soft); font-weight:700;">
      Staged upload (not yet imported)
    </div>
  `;
  const tableWrap = document.createElement("div");
  wrap.appendChild(tableWrap);
  renderCsvTable(tableWrap, staged);
}

async function onCompareCsv() {
  const wrap = document.getElementById("csvCompareWrap");
  wrap.innerHTML = `<div class="empty-panel">Comparing…</div>`;
  let result;
  try {
    result = await authedFetch(`/api/modules/${encodeURIComponent(state.selectedModuleId)}/csv/${encodeURIComponent(state.selectedCsvFile)}/compare`);
  } catch (err) {
    wrap.innerHTML = `<div class="empty-panel">${escapeHtml(err.message)}</div>`;
    return;
  }
  if (!result.findings.length) {
    wrap.innerHTML = `<div class="empty-panel">No differences — the uploaded file matches what the database would currently publish.</div>`;
    return;
  }
  wrap.innerHTML = `
    <div style="padding:0 16px 16px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
      <span style="font-size:13px; color:var(--ink-soft);">
        ${result.new_count} new, ${result.changed_count} changed, ${result.unmatched_count} in the database but missing from the upload (not deleted — remove those explicitly if intended).
      </span>
      <button type="button" class="app-btn primary" id="csvImportBtn" style="cursor:pointer;">Import into Database</button>
    </div>
    <div id="csvImportResult" style="padding:0 16px 16px; font-size:13px;"></div>
    <table class="module-table">
      <thead><tr><th>Type</th><th>Row</th><th>Detail</th></tr></thead>
      <tbody>
        ${result.findings.map((f) => `
          <tr>
            <td><span class="pill ${f.type === "new_row" ? "declared" : f.type === "unmatched_existing_row" ? "modeled" : ""}">${escapeHtml(f.type.replace(/_/g, " "))}</span></td>
            <td><code>${escapeHtml(f.key.join(" / "))}</code></td>
            <td>${
              f.type === "changed_row"
                ? f.changes.map((c) => `<div><b>${escapeHtml(c.field)}</b>: <code>${escapeHtml(c.old)}</code> → <code>${escapeHtml(c.new)}</code></div>`).join("")
                : f.type === "new_row"
                ? "New row in the uploaded file."
                : "Exists in the database, not present in the uploaded file."
            }</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  document.getElementById("csvImportBtn").addEventListener("click", onImportCsv);
}

async function onImportCsv() {
  const resultEl = document.getElementById("csvImportResult");
  const filename = state.selectedCsvFile;
  if (!window.confirm(`Import "${filename}" into the database? This writes to admin.db (not the live CSVs — Preview/Publish are still separate steps).`)) return;
  resultEl.textContent = "Importing…";
  resultEl.style.color = "";
  try {
    const result = await postJson(`/api/modules/${encodeURIComponent(state.selectedModuleId)}/csv/${encodeURIComponent(filename)}/import`, {});
    const statLine = Object.entries(result.stats).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(", ");
    const warnLine = result.warnings.length ? ` — ${result.warnings.length} warning(s): ${result.warnings.join("; ")}` : "";
    resultEl.textContent = `Imported. ${statLine}${warnLine}`;
    resultEl.style.color = result.warnings.length ? "var(--warn, #8a5a12)" : "var(--ok, #1a7f37)";
  } catch (err) {
    resultEl.textContent = `Import failed: ${err.message}`;
    resultEl.style.color = "var(--bad)";
  }
}

async function onUploadCsv() {
  const input = document.getElementById("csvUploadInput");
  const resultEl = document.getElementById("csvUploadResult");
  const file = input.files[0];
  if (!file) {
    resultEl.textContent = "Choose a file first.";
    resultEl.style.color = "var(--bad)";
    return;
  }
  resultEl.textContent = "Uploading…";
  resultEl.style.color = "";
  try {
    const result = await authedFetch(
      `/api/modules/${encodeURIComponent(state.selectedModuleId)}/csv/${encodeURIComponent(state.selectedCsvFile)}/upload`,
      { method: "POST", body: file }
    );
    resultEl.textContent = `Staged: ${result.row_count} row(s), ${result.header.length} column(s). Use "Compare Changes" to see what it would change.`;
    resultEl.style.color = "var(--ok, #1a7f37)";
    document.getElementById("csvCompareWrap").innerHTML = "";
    await loadStagedCsvView();
  } catch (err) {
    resultEl.textContent = `Rejected: ${err.message}`;
    resultEl.style.color = "var(--bad)";
  }
}

async function loadCsvView() {
  const wrap = document.getElementById("csvViewWrap");
  wrap.innerHTML = `<div class="empty-panel">Loading…</div>`;
  try {
    state.csvView = await authedFetch(`/api/modules/${encodeURIComponent(state.selectedModuleId)}/csv/${encodeURIComponent(state.selectedCsvFile)}`);
  } catch (err) {
    wrap.innerHTML = `<div class="empty-panel">${escapeHtml(err.message)}</div>`;
    return;
  }
  renderCsvTable(wrap, state.csvView);
}

function renderCsvTable(wrap, data) {
  const { header, rows } = data;
  if (!rows.length) {
    wrap.innerHTML = `
      <table class="module-table">
        <thead><tr>${header.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
      </table>
      <div class="empty-panel">No rows.</div>
    `;
    return;
  }
  wrap.innerHTML = `
    <div style="overflow-x:auto;">
      <table class="module-table">
        <thead><tr>${header.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
        <tbody>
          ${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
    </div>
  `;
}

/* =========================== Version History =============================== */

async function renderVersionHistory() {
  const moduleId = state.selectedModuleId;
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head">Version History — ${escapeHtml(moduleId || "")}</div>
      <div id="revisionsWrap"><div class="empty-panel">Loading…</div></div>
    </div>
  `;
  const wrap = document.getElementById("revisionsWrap");
  let revisions;
  try {
    revisions = await authedFetch(`/api/modules/${encodeURIComponent(moduleId)}/revisions`);
  } catch (err) {
    wrap.innerHTML = `<div class="empty-panel">Could not load revisions: ${escapeHtml(err.message)}</div>`;
    return;
  }
  if (!revisions.length) {
    wrap.innerHTML = `<div class="empty-panel">No publishes yet for this module.</div>`;
    return;
  }
  wrap.innerHTML = `
    <table class="module-table">
      <thead><tr><th>Published</th><th>By</th><th>Summary</th></tr></thead>
      <tbody>
        ${revisions.map((r) => `
          <tr>
            <td style="white-space:nowrap;">${formatTimestamp(r.published_at)}</td>
            <td>${escapeHtml(r.published_by)}</td>
            <td>${escapeHtml(r.summary)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

/* ========================= Validation & Publish ============================ */

async function renderValidation() {
  const moduleId = state.selectedModuleId;
  dom.content.innerHTML = `
    <div class="panel">
      <div class="panel-head" style="display:flex; align-items:center; justify-content:space-between;">
        <span>Validation — ${escapeHtml(moduleId || "")}</span>
        <div>
          <button type="button" class="app-btn" id="recheckBtn" style="cursor:pointer;">Re-check</button>
          <button type="button" class="app-btn" id="previewBtn" style="cursor:pointer;">Preview</button>
          <button type="button" class="app-btn primary" id="publishBtn" style="cursor:pointer;">Publish</button>
        </div>
      </div>
      <div id="validationResult"><div class="empty-panel">Checking…</div></div>
      <div id="previewResult"></div>
      <div id="publishResult"></div>
    </div>
  `;
  document.getElementById("recheckBtn").addEventListener("click", runValidation);
  document.getElementById("previewBtn").addEventListener("click", () => runPreview(moduleId));
  document.getElementById("publishBtn").addEventListener("click", () => runPublish(moduleId));
  await runValidation();
}

async function runPreview(moduleId) {
  const resultEl = document.getElementById("previewResult");
  resultEl.innerHTML = `<div class="empty-panel" style="margin:16px;">Staging preview…</div>`;
  try {
    const result = await postJson(`/api/modules/${encodeURIComponent(moduleId)}/preview`, {});
    resultEl.innerHTML = `<div class="empty-panel" style="margin:16px;">Staged. <a href="${escapeAttr(result.preview_url)}" target="_blank" rel="noopener">Open preview in new tab</a> — this runs the real, unmodified frontend against the not-yet-published data.</div>`;
  } catch (err) {
    resultEl.innerHTML = `<div class="empty-panel" style="margin:16px; color:var(--bad);">Preview failed: ${escapeHtml(err.message)}</div>`;
    console.error(err);
  }
}

async function runValidation() {
  const resultEl = document.getElementById("validationResult");
  resultEl.innerHTML = `<div class="empty-panel">Checking…</div>`;
  let findings;
  try {
    findings = await authedFetch(`/api/modules/${encodeURIComponent(state.selectedModuleId)}/validate`);
  } catch (err) {
    resultEl.innerHTML = `<div class="empty-panel">Could not validate: ${escapeHtml(err.message)}</div>`;
    console.error(err);
    return;
  }
  renderValidationFindings(resultEl, findings);
}

function renderValidationFindings(el, findings) {
  if (!findings.length) {
    el.innerHTML = `<div class="empty-panel">No issues found.</div>`;
    return;
  }
  const severityClass = { error: "bad", warning: "modeled", info: "declared" };
  el.innerHTML = `
    <table class="module-table">
      <thead><tr><th>Severity</th><th>Code</th><th>Message</th></tr></thead>
      <tbody>
        ${findings.map((f) => `
          <tr>
            <td><span class="pill ${severityClass[f.severity] || ""}">${escapeHtml(f.severity)}</span></td>
            <td><code>${escapeHtml(f.code)}</code></td>
            <td>${escapeHtml(f.message)}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

async function runPublish(moduleId) {
  const resultEl = document.getElementById("publishResult");
  resultEl.innerHTML = `<div class="empty-panel" style="margin:16px;">Publishing…</div>`;
  try {
    const result = await postJson(`/api/modules/${encodeURIComponent(moduleId)}/publish`, {});
    resultEl.innerHTML = `<div class="empty-panel" style="margin:16px; color:var(--ok, #1a7f37);">Published: ${escapeHtml(result.summary)}</div>`;
  } catch (err) {
    resultEl.innerHTML = `<div class="empty-panel" style="margin:16px; color:var(--bad);">Publish failed: ${escapeHtml(err.message)}</div>`;
    console.error(err);
  }
  await runValidation();
}

/* =============================== helpers ================================ */

function formatTimestamp(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function escapeAttr(value) {
  return escapeHtml(value);
}
