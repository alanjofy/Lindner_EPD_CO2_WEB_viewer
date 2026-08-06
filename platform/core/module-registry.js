// platform/core/module-registry.js
// Generic module bookkeeping. Knows nothing about what a module is.

/**
 * @typedef {Object} ModuleAdapter
 * @property {string} id
 * @property {() => Promise<void>} init
 * @property {() => void} [onLangChange]
 * @property {() => object} [getState]
 * @property {() => Promise<void>} [exportPdf]
 */

export class ModuleRegistry {
  constructor() {
    /** @type {Map<string, ModuleAdapter>} */
    this._adapters = new Map();
  }

  /**
   * @param {string} id
   * @param {ModuleAdapter} adapter
   */
  add(id, adapter) {
    if (this._adapters.has(id)) {
      throw new Error(`[platform] module "${id}" already registered`);
    }
    this._adapters.set(id, adapter);
  }

  /**
   * @param {string} id
   * @returns {ModuleAdapter | undefined}
   */
  get(id) {
    return this._adapters.get(id);
  }

  /** @returns {ModuleAdapter[]} */
  all() {
    return [...this._adapters.values()];
  }
}
