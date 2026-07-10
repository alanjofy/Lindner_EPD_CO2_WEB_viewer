// platform/localization/boot.js
// Shared application bootstrap for the Localization Platform — Stage 2.6.
//
// One entry point for every page. Depth-independent: config and message paths
// are resolved from THIS module's URL (import.meta.url), so a page at any folder
// depth uses the identical call with no relative-path tuning.
//
//   <script type="module">
//     import { boot } from "/platform/localization/boot.js";
//     boot();
//   </script>
//
// Idempotent: repeated calls return the same in-flight/finished result.
// Provider-ready: pass { providers: { theme, settings, auth } } — each optional
// object may expose an async init(ctx). Providers are NOT implemented here; this
// only reserves the seam so future cross-cutting concerns boot alongside locale.
//
// Does NOT translate UI, touch business logic, LCA, PDFs, CSVs, or charts.

import { L10n } from "./core.js";
import { createSwitcher } from "./switcher.js";

// Absolute, location-independent URLs derived from this file's location.
const BASE = new URL(".", import.meta.url);            // .../platform/localization/
const CONFIG_URL = new URL("config.json", BASE).href;
const MESSAGES_URL = new URL("messages", BASE).href;   // no trailing slash

const SWITCHER_CSS_ID = "l10n-switcher-css";
const SWITCHER_CSS = `
.l10n-switcher{position:fixed;top:18px;right:22px;z-index:1000;display:flex;gap:6px;
  font-family:"Montserrat",sans-serif;}
.l10n-lang-btn{appearance:none;border:1px solid rgba(255,255,255,0.45);
  background:rgba(255,255,255,0.08);color:rgba(255,255,255,0.85);
  font:600 12px/1 "Montserrat",sans-serif;letter-spacing:.06em;padding:6px 10px;
  border-radius:6px;cursor:pointer;transition:background .15s,color .15s;}
.l10n-lang-btn:hover{background:rgba(255,255,255,0.18);}
.l10n-lang-btn.active{background:rgba(255,255,255,0.9);color:#111;border-color:transparent;}
`;

/** @type {Promise<{L10n: typeof L10n, switcher: any}>|null} single-flight guard */
let _bootPromise = null;

function injectSwitcherCss(doc) {
  if (!doc || doc.getElementById(SWITCHER_CSS_ID)) return;
  const style = doc.createElement("style");
  style.id = SWITCHER_CSS_ID;
  style.textContent = SWITCHER_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

function resolveMount(doc, mount) {
  if (!doc) return null;
  if (mount && typeof mount === "object" && "appendChild" in mount) return mount;
  if (typeof mount === "string") return doc.querySelector(mount);
  // Default: a declared slot if present, else body.
  return doc.querySelector("[data-l10n-switcher]") || doc.body;
}

/**
 * Boot the platform. Safe to call once per page.
 * @param {object} [opts]
 * @param {boolean} [opts.detect] override config detection policy
 * @param {boolean} [opts.switcher=true] mount the language selector
 * @param {string|Element} [opts.mount] switcher mount (selector or element)
 * @param {Record<string,string>} [opts.labels] switcher labels (default DE/EN)
 * @param {string} [opts.ariaLabel]
 * @param {{theme?:{init?:Function}, settings?:{init?:Function}, auth?:{init?:Function}}} [opts.providers]
 * @returns {Promise<{L10n: typeof L10n, switcher: any}>}
 */
export function boot(opts = {}) {
  if (_bootPromise) return _bootPromise;
  _bootPromise = (async () => {
    const doc = typeof document !== "undefined" ? document : null;

    // 1. Config (single source of truth) with location-independent message path.
    const cfg = await (await fetch(CONFIG_URL, { cache: "no-cache" })).json();
    cfg.basePath = MESSAGES_URL;
    if (typeof opts.detect === "boolean") cfg.detect = opts.detect;

    // 2. Initialize the runtime (idempotent). Language manager, storage,
    //    formatters (lazy) are all set up inside init().
    await L10n.init(cfg);
    if (typeof window !== "undefined") window.L10n = L10n;

    // 3. Future cross-cutting providers — reserved seam, no implementations.
    const ctx = { L10n, config: cfg };
    for (const key of ["theme", "settings", "auth"]) {
      const p = opts.providers && opts.providers[key];
      if (p && typeof p.init === "function") await p.init(ctx);
    }

    // 4. Language selector (only visible affordance).
    let switcher = null;
    if (doc && opts.switcher !== false) {
      injectSwitcherCss(doc);
      switcher = createSwitcher(L10n, {
        labels: opts.labels || { de: "DE", en: "EN" },
        ariaLabel: opts.ariaLabel || "Sprache / Language",
      });
      const target = resolveMount(doc, opts.mount);
      if (target) target.appendChild(switcher.el);
    }

    return { L10n, switcher };
  })();
  return _bootPromise;
}

/** Test/teardown helper: allow re-boot (does not reset the runtime). */
export function _resetBoot() {
  _bootPromise = null;
}
