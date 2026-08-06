// platform/core/service-container.js
// Generic lazy service lookup. Core never imports a service directly.

export class ServiceContainer {
  constructor() {
    /** @type {Map<string, () => any>} */
    this._factories = new Map();
    /** @type {Map<string, any>} */
    this._instances = new Map();
  }

  /**
   * @param {string} name
   * @param {() => any} factory
   */
  register(name, factory) {
    if (this._factories.has(name)) {
      throw new Error(`[platform] service "${name}" already registered`);
    }
    this._factories.set(name, factory);
  }

  /**
   * @param {string} name
   * @returns {any}
   */
  get(name) {
    if (this._instances.has(name)) return this._instances.get(name);
    const factory = this._factories.get(name);
    if (!factory) {
      throw new Error(`[platform] service "${name}" is not registered`);
    }
    const instance = factory();
    this._instances.set(name, instance);
    return instance;
  }

  /**
   * @param {string} name
   * @returns {boolean}
   */
  has(name) {
    return this._factories.has(name);
  }
}
