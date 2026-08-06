// platform/core/platform.js
// Platform Core. Generic only - no module-specific logic belongs here.
// Lifecycle mirrors platform/localization/boot.js's idempotent
// single-flight pattern; bus reuses platform/localization/event-bus.js
// verbatim rather than duplicating it.

import { EventBus } from "../localization/event-bus.js";
import { ModuleRegistry } from "./module-registry.js";
import { ServiceContainer } from "./service-container.js";
import { createContext } from "./context.js";

export { EventBus } from "../localization/event-bus.js";
export { ModuleRegistry } from "./module-registry.js";
export { ServiceContainer } from "./service-container.js";
export { createContext } from "./context.js";

class Platform {
  constructor() {
    this.bus = new EventBus();
    this.registry = new ModuleRegistry();
    this.services = new ServiceContainer();
    this.context = createContext();
    this._ready = false;
    this._initPromise = null;
  }

  /**
   * Idempotent. Concurrent callers share the same in-flight init.
   * @returns {Promise<void>}
   */
  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._init();
    return this._initPromise;
  }

  async _init() {
    // REGISTER: adapters/services already added themselves via
    // this.registry.add()/this.services.register() before init() runs.
    // Services are lazy by design (ServiceContainer#get instantiates on
    // first use) so there is no separate eager INIT_SERVICES pass.

    // INIT_MODULES
    for (const adapter of this.registry.all()) {
      await adapter.init();
    }

    this._ready = true;
    this.bus.emit("platform:ready");
  }

  get ready() {
    return this._ready;
  }
}

export const platform = new Platform();
