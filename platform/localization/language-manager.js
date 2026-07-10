// platform/localization/language-manager.js
// Resolves and validates the active language and its fallback chain.
// Detection ladder: stored preference -> navigator -> configured default.
// Stage 1: language dimension only. Full locale (region/units/direction)
// is a Stage 2+ concern; kept intentionally out of scope here.

export class LanguageManager {
  /**
   * @param {object} opts
   * @param {string} opts.def default language
   * @param {string[]} opts.supported
   * @param {Record<string,string[]>} opts.fallback per-language fallback chains
   * @param {import("./storage.js").StorageProvider} opts.storage
   * @param {boolean} [opts.detect] use navigator on first visit
   */
  constructor({ def, supported, fallback, storage, detect = true }) {
    this.default = def;
    this.supported = supported;
    this.fallback = fallback || {};
    this.storage = storage;
    this.detect = detect;
    this._lang = this._resolveInitial();
  }

  /** @returns {string} active language */
  get lang() {
    return this._lang;
  }

  /**
   * Fallback chain for the active (or given) language.
   * Always ends at the default so resolution can never dead-end.
   * @param {string} [lang]
   * @returns {string[]}
   */
  chain(lang = this._lang) {
    const configured = this.fallback[lang] || [lang];
    const chain = [...configured];
    if (!chain.includes(this.default)) chain.push(this.default);
    return chain;
  }

  /**
   * @param {string} lang
   * @returns {boolean}
   */
  isSupported(lang) {
    return this.supported.includes(lang);
  }

  /**
   * Set + persist the active language. Returns the normalized value actually
   * applied (unsupported input falls back to default).
   * @param {string} lang
   * @returns {string}
   */
  set(lang) {
    const next = this.isSupported(lang) ? lang : this.default;
    this._lang = next;
    this.storage.set(next);
    return next;
  }

  _resolveInitial() {
    const stored = this.storage.get();
    if (stored && this.isSupported(stored)) return stored;

    if (this.detect) {
      const detected = this._detect();
      if (detected) return detected;
    }
    return this.default;
  }

  _detect() {
    try {
      const navs =
        (typeof navigator !== "undefined" &&
          (navigator.languages || [navigator.language])) ||
        [];
      for (const raw of navs) {
        if (!raw) continue;
        const base = String(raw).toLowerCase().split("-")[0];
        if (this.isSupported(base)) return base;
      }
    } catch {
      /* ignore */
    }
    return null;
  }
}
