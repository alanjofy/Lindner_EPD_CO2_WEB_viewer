// platform/localization/storage.js
// Persistence provider for the active locale preference.
// Wraps localStorage with an in-memory fallback so the platform never
// throws in private-mode / storage-denied / non-browser contexts.
// Stage 1: infrastructure only.

export class StorageProvider {
  /**
   * @param {string} key storage key for the locale preference
   */
  constructor(key = "app.locale") {
    this.key = key;
    /** @type {Map<string,string>} in-memory fallback */
    this._mem = new Map();
    this._backend = this._detectBackend();
  }

  _detectBackend() {
    try {
      const ls = typeof window !== "undefined" && window.localStorage;
      if (!ls) return null;
      const probe = "__l10n_probe__";
      ls.setItem(probe, "1");
      ls.removeItem(probe);
      return ls;
    } catch {
      return null; // denied / unavailable -> use memory
    }
  }

  /**
   * @param {string} [key]
   * @returns {string|null}
   */
  get(key = this.key) {
    try {
      if (this._backend) return this._backend.getItem(key);
    } catch {
      /* fall through to memory */
    }
    return this._mem.has(key) ? this._mem.get(key) : null;
  }

  /**
   * @param {string} value
   * @param {string} [key]
   */
  set(value, key = this.key) {
    this._mem.set(key, value);
    try {
      if (this._backend) this._backend.setItem(key, value);
    } catch {
      /* memory already holds it */
    }
  }

  /** @param {string} [key] */
  remove(key = this.key) {
    this._mem.delete(key);
    try {
      if (this._backend) this._backend.removeItem(key);
    } catch {
      /* ignore */
    }
  }

  /** @returns {boolean} true when a real persistent backend is active */
  get persistent() {
    return this._backend != null;
  }
}
