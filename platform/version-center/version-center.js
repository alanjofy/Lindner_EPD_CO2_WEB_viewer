// platform/version-center/version-center.js
// Renders the Version Center from the immutable release-JSON archive under
// data/. This module owns declared data (registry, releases, roadmap,
// about); runtime-probe.js owns observed/live data. Adding a release means
// adding a JSON file — this module never needs to change for that.

import { probeRuntime } from "./runtime-probe.js";

const DATA_BASE = new URL("data/", import.meta.url);
const APP_TAB_ORDER = ["co2-compass", "re-tool", "service-hub"];

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/** Pick the current-language string from a {en,de} pair, or pass a plain string through. Fail-soft. */
function tr(value, lang) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return value[lang] || value.en || Object.values(value)[0] || "";
}

async function fetchJson(url) {
  try {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null; // fail-soft — a missing/broken file degrades to "no data", never a crash
  }
}

async function loadLatestRelease(appId) {
  const dir = new URL(`releases/${appId}/`, DATA_BASE);
  const index = await fetchJson(new URL("index.json", dir));
  const versions = index && Array.isArray(index.versions) ? index.versions : [];
  if (!versions.length) return null;
  // Highest semver wins, not just "last in file" — resilient to out-of-order appends.
  const sorted = [...versions].sort((a, b) =>
    compareSemver(a.replace(/\.json$/, ""), b.replace(/\.json$/, ""))
  );
  const latestFile = sorted[sorted.length - 1];
  return fetchJson(new URL(latestFile, dir));
}

async function loadAllReleases(appId) {
  const dir = new URL(`releases/${appId}/`, DATA_BASE);
  const index = await fetchJson(new URL("index.json", dir));
  const versions = index && Array.isArray(index.versions) ? index.versions : [];
  const releases = await Promise.all(versions.map((f) => fetchJson(new URL(f, dir))));
  return releases.filter(Boolean);
}

function compareSemver(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

function statusLabel(rt, status) {
  return rt.t(`versioncenter.status.${status}`);
}

function statusPill(rt, status) {
  return `<span class="vc-pill ${esc(status)}">${esc(statusLabel(rt, status))}</span>`;
}

export class VersionCenter {
  /**
   * @param {import("../localization/core.js").LocalizationRuntime} rt
   * @param {Element} root
   */
  constructor(rt, root) {
    this.rt = rt;
    this.root = root;
    this.registry = null;
    this.about = null;
    this.roadmap = null;
    this.latest = {}; // appId -> latest release record
    this.allReleases = {}; // appId -> [release, ...]
    this.environments = null;
    this.live = null;
  }

  async init() {
    [this.registry, this.about, this.roadmap, this.environments] = await Promise.all([
      fetchJson(new URL("registry.json", DATA_BASE)),
      fetchJson(new URL("about.json", DATA_BASE)),
      fetchJson(new URL("roadmap.json", DATA_BASE)),
      fetchJson(new URL("environments.json", DATA_BASE)),
    ]);
    this.registry = this.registry || {};
    const ids = Object.keys(this.registry);
    await Promise.all(
      ids.map(async (id) => {
        this.latest[id] = await loadLatestRelease(id);
      })
    );

    this.buildShell();
    await this.refreshLive();
    this.renderOverview();
    this.renderApplications();
    await this.renderReleaseHistory();
    this.renderRoadmap();
    this.renderAbout();

    this.rt.register("version-center", () => this.rerenderText());
  }

  async refreshLive() {
    if (!this.registry || !this.environments) return;
    this.live = await probeRuntime({
      environments: this.environments,
      registry: this.registry,
      lang: this.rt.lang,
    });
    this.renderLive();
  }

  buildShell() {
    const rt = this.rt;
    this.root.innerHTML = `
      <div class="vc-live" id="vcLive"></div>
      <div class="vc-tabs" role="tablist" id="vcTabs">
        <button class="vc-tab" role="tab" data-tab="overview" data-i18n="versioncenter.tabs.overview">Overview</button>
        <button class="vc-tab" role="tab" data-tab="applications" data-i18n="versioncenter.tabs.applications">Applications</button>
        <button class="vc-tab" role="tab" data-tab="releases" data-i18n="versioncenter.tabs.releases">Release History</button>
        <button class="vc-tab" role="tab" data-tab="roadmap" data-i18n="versioncenter.tabs.roadmap">Roadmap</button>
        <button class="vc-tab" role="tab" data-tab="about" data-i18n="versioncenter.tabs.about">About</button>
      </div>
      <div class="vc-panels">
        <section class="vc-panel" data-panel="overview"></section>
        <section class="vc-panel" data-panel="applications"></section>
        <section class="vc-panel" data-panel="releases"></section>
        <section class="vc-panel" data-panel="roadmap"></section>
        <section class="vc-panel" data-panel="about"></section>
      </div>
    `;

    const tabs = this.root.querySelectorAll(".vc-tab");
    const panels = this.root.querySelectorAll(".vc-panel");
    const activate = (name) => {
      tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === name)));
      panels.forEach((p) => p.classList.toggle("active", p.dataset.panel === name));
    };
    tabs.forEach((t) => t.addEventListener("click", () => activate(t.dataset.tab)));
    activate("overview");

    // Apply i18n immediately for the shell we just injected (DomBinder re-applies
    // on language change, but the very first paint needs it too).
    this.root.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = rt.t(el.getAttribute("data-i18n"));
    });
  }

  renderLive() {
    const rt = this.rt;
    const el = this.root.querySelector("#vcLive");
    if (!el || !this.live) return;
    const lang = rt.lang;
    const envLabel = tr(this.live.environment, lang);

    const connItems = Object.entries(this.registry)
      .filter(([, app]) => app.healthCheckUrl !== undefined)
      .map(([id, app]) => {
        const name = app.name || id;
        if (app.healthCheckUrl == null) {
          return `<span class="vc-live-item"><span class="vc-dot na"></span>${esc(name)}: ${esc(rt.t("versioncenter.live.no_backend"))}</span>`;
        }
        const ok = this.live.connectivity[id];
        const cls = ok === true ? "ok" : ok === false ? "bad" : "na";
        const label = ok === true ? rt.t("versioncenter.live.reachable") : ok === false ? rt.t("versioncenter.live.unreachable") : rt.t("versioncenter.live.checking");
        return `<span class="vc-live-item"><span class="vc-dot ${cls}"></span>${esc(name)}: ${esc(label)}</span>`;
      })
      .join("");

    el.innerHTML = `
      <span class="vc-live-item"><span class="vc-dot ok"></span><b>${esc(rt.t("versioncenter.live.environment"))}:</b> ${esc(envLabel)}</span>
      <span class="vc-live-item"><b>${esc(rt.t("versioncenter.live.language"))}:</b> ${esc(lang.toUpperCase())}</span>
      ${connItems}
      <button class="vc-live-refresh" id="vcRefresh" type="button">${esc(rt.t("versioncenter.live.refresh"))}</button>
    `;
    const btn = el.querySelector("#vcRefresh");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      await this.refreshLive();
    });
  }

  renderOverview() {
    const rt = this.rt;
    const panel = this.root.querySelector('[data-panel="overview"]');
    const rel = this.latest.platform;
    if (!rel) {
      panel.innerHTML = `<p class="vc-empty">${esc(rt.t("versioncenter.load_error"))}</p>`;
      return;
    }
    const lang = rt.lang;
    panel.innerHTML = `
      <div class="vc-card">
        <div class="vc-overview-head">
          <h2>${esc(rt.t("versioncenter.overview.heading"))} · v${esc(rel.version)}</h2>
          ${statusPill(rt, rel.status)}
        </div>
        <p>${esc(tr(rel.description, lang))}</p>
        <dl class="vc-meta-grid">
          <div><dt>${esc(rt.t("versioncenter.overview.build_date"))}</dt><dd>${esc(rel.buildDate || "—")}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.overview.release_date"))}</dt><dd>${esc(rel.releaseDate || "—")}</dd></div>
        </dl>
      </div>
    `;
  }

  renderApplications() {
    const rt = this.rt;
    const panel = this.root.querySelector('[data-panel="applications"]');
    const lang = rt.lang;
    const ids = APP_TAB_ORDER.filter((id) => this.latest[id]);
    if (!ids.length) {
      panel.innerHTML = `<p class="vc-empty">${esc(rt.t("versioncenter.load_error"))}</p>`;
      return;
    }
    panel.innerHTML = `<div class="vc-app-grid">${ids.map((id) => this.appCardHtml(id, lang)).join("")}</div>`;

    panel.querySelectorAll(".vc-app-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const detail = panel.querySelector(`#vcDetail-${btn.dataset.id}`);
        const open = detail.classList.toggle("open");
        btn.textContent = open ? rt.t("versioncenter.actions.collapse") : rt.t("versioncenter.actions.expand");
      });
    });
  }

  appCardHtml(id, lang) {
    const rt = this.rt;
    const app = this.registry[id];
    const rel = this.latest[id];
    const list = (items) => `<ul>${(items || []).map((i) => `<li>${esc(tr(i, lang))}</li>`).join("")}</ul>`;
    const field = (labelKey, bodyHtml) => `
      <div class="vc-field">
        <h4>${esc(rt.t(labelKey))}</h4>
        ${bodyHtml}
      </div>`;

    const adminBlock = rel.adminFeatures
      ? field("versioncenter.fields.admin_features", list(rel.adminFeatures))
      : "";

    const plannedBlock = rel.plannedNextRelease
      ? field("versioncenter.fields.planned_next", `<p>v${esc(rel.plannedNextRelease.targetVersion)} — ${esc(tr(rel.plannedNextRelease.summary, lang))}</p>`)
      : "";

    return `
      <div class="vc-card">
        <div class="vc-app-card-head">
          <h3>${esc(app.name)}</h3>
          <span class="vc-app-version">v${esc(rel.version)}</span>
          ${statusPill(rt, rel.status)}
          <button class="vc-app-toggle" data-id="${esc(id)}" type="button">${esc(rt.t("versioncenter.actions.expand"))}</button>
        </div>
        <p class="vc-app-desc">${esc(tr(rel.description, lang))}</p>
        <div class="vc-app-detail" id="vcDetail-${esc(id)}">
          ${field("versioncenter.fields.major_features", list(rel.majorFeatures))}
          ${field("versioncenter.fields.architecture", `<p>${esc(tr(rel.architectureSummary, lang))}</p>`)}
          ${field("versioncenter.fields.user_features", list(rel.userFeatures))}
          ${adminBlock}
          ${field("versioncenter.fields.technical_highlights", list(rel.technicalHighlights))}
          ${field("versioncenter.fields.whats_new", list(rel.whatsNew))}
          ${field("versioncenter.fields.known_limitations", list(rel.knownLimitations))}
          ${plannedBlock}
        </div>
      </div>
    `;
  }

  async renderReleaseHistory() {
    const rt = this.rt;
    const lang = rt.lang;
    const panel = this.root.querySelector('[data-panel="releases"]');
    const ids = Object.keys(this.registry);
    const perApp = await Promise.all(ids.map((id) => loadAllReleases(id)));
    ids.forEach((id, i) => (this.allReleases[id] = perApp[i]));

    const rows = ids
      .flatMap((id) => this.allReleases[id].map((rel) => ({ id, rel })))
      .sort((a, b) => (b.rel.releaseDate || "").localeCompare(a.rel.releaseDate || ""));

    panel.innerHTML = `
      <div class="vc-card">
        <div class="vc-releases-toolbar">
          <select id="vcReleaseFilter">
            <option value="">${esc(rt.t("versioncenter.releases.filter_all"))}</option>
            ${ids.map((id) => `<option value="${esc(id)}">${esc(this.registry[id].name)}</option>`).join("")}
          </select>
        </div>
        <div id="vcReleaseRows">
          ${rows.length ? rows.map((r) => this.releaseRowHtml(r, lang)).join("") : `<p class="vc-empty">${esc(rt.t("versioncenter.releases.empty"))}</p>`}
        </div>
      </div>
    `;

    panel.querySelector("#vcReleaseFilter").addEventListener("change", (e) => {
      const filter = e.target.value;
      const filtered = filter ? rows.filter((r) => r.id === filter) : rows;
      panel.querySelector("#vcReleaseRows").innerHTML =
        filtered.length ? filtered.map((r) => this.releaseRowHtml(r, this.rt.lang)).join("") : `<p class="vc-empty">${esc(rt.t("versioncenter.releases.empty"))}</p>`;
    });
  }

  releaseRowHtml({ id, rel }, lang) {
    const rt = this.rt;
    const name = this.registry[id] ? this.registry[id].name : id;
    return `
      <div class="vc-release-row">
        <span class="vc-release-app">${esc(name)}</span>
        <span class="vc-release-ver">v${esc(rel.version)}</span>
        ${statusPill(rt, rel.status)}
        <span class="vc-release-date">${esc(rel.releaseDate || "")}</span>
      </div>
    `;
  }

  renderRoadmap() {
    const rt = this.rt;
    const lang = rt.lang;
    const panel = this.root.querySelector('[data-panel="roadmap"]');
    const roadmap = this.roadmap || {};
    const ids = Object.keys(this.registry).filter((id) => roadmap[id] && roadmap[id].length);
    if (!ids.length) {
      panel.innerHTML = `<div class="vc-card"><p class="vc-empty">${esc(rt.t("versioncenter.roadmap.empty"))}</p></div>`;
      return;
    }
    panel.innerHTML = `
      <div class="vc-card">
        ${ids
          .map(
            (id) => `
          <div class="vc-roadmap-group">
            <h3>${esc(this.registry[id].name)}</h3>
            ${roadmap[id]
              .map(
                (item) => `
              <div class="vc-roadmap-item">
                <div class="t">${esc(tr(item.title, lang))}</div>
                <div class="d">${esc(tr(item.detail, lang))}</div>
              </div>`
              )
              .join("")}
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  renderAbout() {
    const rt = this.rt;
    const lang = rt.lang;
    const panel = this.root.querySelector('[data-panel="about"]');
    const a = this.about;
    if (!a) {
      panel.innerHTML = `<div class="vc-card"><p class="vc-empty">${esc(rt.t("versioncenter.load_error"))}</p></div>`;
      return;
    }
    panel.innerHTML = `
      <div class="vc-card">
        <p class="vc-about-desc">${esc(tr(a.description, lang))}</p>
        <dl class="vc-about-grid">
          <div><dt>${esc(rt.t("versioncenter.about.technologies"))}</dt><dd><ul>${(a.technologies || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul></dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.languages"))}</dt><dd>${(a.languages || []).map((l) => l.toUpperCase()).join(" · ")}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.backend"))}</dt><dd>${esc(tr(a.backend, lang))}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.database"))}</dt><dd>${esc(tr(a.database, lang))}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.deployment"))}</dt><dd>${esc(tr(a.deployment, lang))}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.department"))}</dt><dd>${esc(tr(a.department, lang))}</dd></div>
          <div><dt>${esc(rt.t("versioncenter.about.copyright"))}</dt><dd>${esc(a.copyright || "")}</dd></div>
        </dl>
      </div>
    `;
  }

  /** Re-render everything that has translatable content, on language change. */
  rerenderText() {
    this.root.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = this.rt.t(el.getAttribute("data-i18n"));
    });
    this.renderLive();
    this.renderOverview();
    this.renderApplications();
    this.renderRoadmap();
    this.renderAbout();
    const filterSelect = this.root.querySelector("#vcReleaseFilter");
    if (filterSelect && filterSelect.firstElementChild) {
      filterSelect.firstElementChild.textContent = this.rt.t("versioncenter.releases.filter_all");
    }
    const filterVal = filterSelect?.value || "";
    const rows = Object.keys(this.registry)
      .flatMap((id) => (this.allReleases[id] || []).map((rel) => ({ id, rel })))
      .filter((r) => !filterVal || r.id === filterVal)
      .sort((a, b) => (b.rel.releaseDate || "").localeCompare(a.rel.releaseDate || ""));
    const rowsEl = this.root.querySelector("#vcReleaseRows");
    if (rowsEl) {
      rowsEl.innerHTML = rows.length
        ? rows.map((r) => this.releaseRowHtml(r, this.rt.lang)).join("")
        : `<p class="vc-empty">${esc(this.rt.t("versioncenter.releases.empty"))}</p>`;
    }
  }
}
