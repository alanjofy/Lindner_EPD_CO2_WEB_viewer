// platform/localization/catalog-loader.js
// Lazy loader + in-memory cache for message catalogs.
// A catalog is a flat { "namespace.key": "text" } JSON file per {namespace, language}.
// Missing files resolve to {} (fail-soft) so a not-yet-translated namespace
// never breaks the platform. Stage 1: infrastructure only; catalogs ship empty.

export class CatalogLoader {
  /**
   * @param {object} opts
   * @param {string} opts.basePath   e.g. "platform/localization/messages"
   * @param {boolean} [opts.debug]
   */
  constructor({ basePath, debug = false }) {
    this.basePath = basePath.replace(/\/+$/, "");
    this.debug = debug;
    /** @type {Map<string, Record<string,string>>} key: `${namespace}:${lang}` */
    this._cache = new Map();
    /** @type {Map<string, Promise<Record<string,string>>>} in-flight dedupe */
    this._inflight = new Map();
  }

  _url(namespace, lang) {
    const dir = namespace === "global" ? "global" : `modules`;
    const file = namespace === "global" ? lang : `${namespace}.${lang}`;
    return `${this.basePath}/${dir}/${file}.json`;
  }

  /**
   * Load a single {namespace, language} catalog. Cached + deduped.
   * @param {string} namespace
   * @param {string} lang
   * @returns {Promise<Record<string,string>>}
   */
  async load(namespace, lang) {
    const cacheKey = `${namespace}:${lang}`;
    if (this._cache.has(cacheKey)) return this._cache.get(cacheKey);
    if (this._inflight.has(cacheKey)) return this._inflight.get(cacheKey);

    const p = this._fetch(namespace, lang)
      .then((dict) => {
        this._cache.set(cacheKey, dict);
        this._inflight.delete(cacheKey);
        return dict;
      })
      .catch((err) => {
        this._inflight.delete(cacheKey);
        if (this.debug) console.warn(`[l10n] catalog load failed ${cacheKey}:`, err);
        this._cache.set(cacheKey, {});
        return {};
      });

    this._inflight.set(cacheKey, p);
    return p;
  }

  async _fetch(namespace, lang) {
    const url = this._url(namespace, lang);
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) {
      // 404 == namespace not translated for this lang yet -> empty, not fatal.
      if (res.status === 404) return {};
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    const json = await res.json();
    return json && typeof json === "object" ? json : {};
  }

  /**
   * Load a namespace across a fallback chain and flatten into one lookup,
   * where earlier languages in the chain win.
   * @param {string} namespace
   * @param {string[]} chain e.g. ["de"] or ["en","de"]
   * @returns {Promise<Record<string,string>>}
   */
  async loadChain(namespace, chain) {
    const dicts = await Promise.all(chain.map((l) => this.load(namespace, l)));
    // Build so chain[0] (most specific) overrides later fallbacks.
    const merged = {};
    for (let i = dicts.length - 1; i >= 0; i--) Object.assign(merged, dicts[i]);
    return merged;
  }

  /** Drop cache (e.g. when hot-reloading translations in dev). */
  clear() {
    this._cache.clear();
    this._inflight.clear();
  }
}
