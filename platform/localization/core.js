// platform/localization/core.js
// Localization Platform runtime — Stage 1 foundation.
//
// Orchestrates: config -> storage -> language manager -> event bus -> catalog loader,
// and exposes the public API surface. This stage delivers the INFRASTRUCTURE ONLY:
//   - t()            text resolution with fallback chain + {var} interpolation
//   - setLang()      async language switch (loads catalogs, emits "change")
//   - on()/register  subscription + dynamic re-render hooks
//   - loadNamespace  lazy module-catalog loading
//
// Explicitly OUT OF SCOPE for Stage 1 (Stage 2+):
//   number/date/unit/currency formatters, chart/PDF/CSV adapters, RTL/direction,
//   preference-service/ERP providers. Placeholders are NOT stubbed to avoid
//   implying capability that isn't there.
//
// IMPORTANT: importing this module has ZERO effect until init() is called.
// Nothing in the existing app imports it, so runtime behavior is unchanged.

import { EventBus } from "./event-bus.js";
import { StorageProvider } from "./storage.js";
import { CatalogLoader } from "./catalog-loader.js";
import { LanguageManager } from "./language-manager.js";
import { Formatters } from "./formatters.js";

const INTERP = /\{(\w+)\}/g;

export class LocalizationRuntime {
  constructor() {
    this._ready = false;
    this._config = null;
    this.bus = new EventBus();
    /** @type {StorageProvider|null} */
    this.storage = null;
    /** @type {CatalogLoader|null} */
    this.loader = null;
    /** @type {LanguageManager|null} */
    this.langManager = null;
    /** merged lookup for current language: { "ns.key": "text" } */
    this._messages = {};
    /** loaded namespaces for current language */
    this._loadedNs = new Set();
    /** @type {Map<string, () => void>} module re-render hooks */
    this._renderers = new Map();
    /** @type {Formatters|null} lazy locale-aware formatters (Stage 3) */
    this._fmt = null;
  }

  /**
   * Initialize the platform.
   * @param {object} config parsed config.json (or overrides)
   * @returns {Promise<LocalizationRuntime>}
   */
  async init(config) {
    if (this._ready) return this;
    this._config = config;
    this._debug = !!config.debug;

    this.storage = new StorageProvider(config.storageKey);
    this.loader = new CatalogLoader({ basePath: config.basePath, debug: this._debug });
    this.langManager = new LanguageManager({
      def: config.default,
      supported: config.supported,
      fallback: config.fallback,
      storage: this.storage,
      detect: config.detect,
    });

    // Load the baseline namespaces (e.g. "global") for the resolved language.
    await this._loadAll(config.namespaces || ["global"]);
    this._loadedNs = new Set(config.namespaces || ["global"]);
    this._ready = true;
    this.bus.emit("ready", { lang: this.lang });
    return this;
  }

  get ready() {
    return this._ready;
  }

  /** @returns {string} active language */
  get lang() {
    return this.langManager ? this.langManager.lang : this._config?.default;
  }

  /** @returns {string[]} */
  get supported() {
    return this._config ? this._config.supported : [];
  }

  /**
   * Resolve a message key. Fail-soft: unknown key returns the key itself.
   * @param {string} key   e.g. "global.common.export"
   * @param {Record<string, string|number>} [vars]
   * @returns {string}
   */
  t(key, vars) {
    let msg = this._messages[key];
    if (msg == null) {
      if (this._debug) console.warn(`[l10n] missing key: ${key} (${this.lang})`);
      msg = key; // visible, greppable, never throws
    }
    if (vars) {
      msg = msg.replace(INTERP, (m, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m
      );
    }
    return msg;
  }

  /** True if a key exists in the current merged catalog. */
  has(key) {
    return Object.prototype.hasOwnProperty.call(this._messages, key);
  }

  // ---- locale-aware formatters (Stage 3) ---------------------------------
  // Lazily built, bound to the live active language. Display-only wrappers
  // over Intl; they never mutate or convert values.

  /** @returns {Formatters} */
  get formatters() {
    if (!this._fmt) {
      this._fmt = new Formatters(() => this.lang, {
        currency: this._config?.currency,
        fallbackLocale: this._config?.default,
      });
    }
    return this._fmt;
  }

  /** @see Formatters#number */
  n(value, options, locale) {
    return this.formatters.number(value, options, locale);
  }
  /** @see Formatters#currency */
  cur(value, currency, options, locale) {
    return this.formatters.currency(value, currency, options, locale);
  }
  /** @see Formatters#percent */
  pct(value, options, locale) {
    return this.formatters.percent(value, options, locale);
  }
  /** @see Formatters#unit */
  u(value, unit, options, locale) {
    return this.formatters.unit(value, unit, options, locale);
  }
  /** @see Formatters#date */
  d(value, options, locale) {
    return this.formatters.date(value, options, locale);
  }
  /** @see Formatters#time */
  time(value, options, locale) {
    return this.formatters.time(value, options, locale);
  }
  /** @see Formatters#relativeTime */
  rel(value, unit, options, locale) {
    return this.formatters.relativeTime(value, unit, options, locale);
  }
  /** @see Formatters#list */
  list(items, options, locale) {
    return this.formatters.list(items, options, locale);
  }
  /** @see Formatters#plural */
  plural(value, options, locale) {
    return this.formatters.plural(value, options, locale);
  }

  /**
   * Lazy-load a module namespace for the current language.
   * @param {string} namespace
   */
  async loadNamespace(namespace) {
    if (this._loadedNs.has(namespace)) return;
    const chain = this.langManager.chain();
    const dict = await this.loader.loadChain(namespace, chain);
    Object.assign(this._messages, dict);
    this._loadedNs.add(namespace);
  }

  /**
   * Switch language: reload every loaded namespace in the new language,
   * then notify subscribers + registered renderers. No page reload.
   * @param {string} lang
   * @returns {Promise<string>} applied language
   */
  async setLang(lang) {
    const applied = this.langManager.set(lang);
    await this._loadAll([...this._loadedNs]);
    this._applyDirection(applied);
    this._runRenderers();
    this.bus.emit("change", { lang: applied });
    return applied;
  }

  /**
   * Subscribe to platform events ("ready" | "change").
   * @param {string} type
   * @param {(payload:any)=>void} handler
   * @returns {() => void} unsubscribe
   */
  on(type, handler) {
    return this.bus.on(type, handler);
  }

  /**
   * Register a module's re-render callback, invoked on every language change
   * so dynamically-built DOM can refresh. Returns an unregister function.
   * @param {string} id module id
   * @param {() => void} rerender
   * @returns {() => void}
   */
  register(id, rerender) {
    if (typeof rerender === "function") this._renderers.set(id, rerender);
    return () => this._renderers.delete(id);
  }

  // ---- internals -------------------------------------------------------

  async _loadAll(namespaces) {
    const chain = this.langManager.chain();
    const dicts = await Promise.all(
      namespaces.map((ns) => this.loader.loadChain(ns, chain))
    );
    const merged = {};
    for (const d of dicts) Object.assign(merged, d);
    this._messages = merged;
  }

  _applyDirection(lang) {
    // Stage 1 supports only LTR languages (de, en). Direction is a full
    // Stage 2+ locale concern; we set lang for a11y but do not manage dir here.
    try {
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.setAttribute("lang", lang);
      }
    } catch {
      /* non-browser */
    }
  }

  _runRenderers() {
    for (const [id, fn] of this._renderers) {
      try {
        fn();
      } catch (err) {
        console.error(`[l10n] renderer "${id}" threw:`, err);
      }
    }
  }
}

// Shared singleton (uninitialized until init()/bootstrap()).
// Declared before bootstrap so the two never diverge.
export const L10n = new LocalizationRuntime();

/**
 * Convenience bootstrap: fetch config.json, initialize the shared singleton,
 * expose it as window.L10n. Idempotent (init() no-ops when already ready).
 * NOT auto-invoked — a page must call this explicitly (Stage 2 wiring).
 * @param {string} [configUrl]
 * @returns {Promise<LocalizationRuntime>}
 */
export async function bootstrap(configUrl = "platform/localization/config.json") {
  const res = await fetch(configUrl, { cache: "no-cache" });
  const config = await res.json();
  await L10n.init(config);
  if (typeof window !== "undefined") window.L10n = L10n;
  return L10n;
}
