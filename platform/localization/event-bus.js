// platform/localization/event-bus.js
// Minimal synchronous pub/sub used by the Localization Platform.
// Stage 1: infrastructure only. No UI is wired to this yet.

/**
 * @typedef {(payload: any) => void} Handler
 */

export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Handler>>} */
    this._handlers = new Map();
  }

  /**
   * Subscribe to an event.
   * @param {string} type
   * @param {Handler} handler
   * @returns {() => void} unsubscribe function
   */
  on(type, handler) {
    if (typeof handler !== "function") return () => {};
    let set = this._handlers.get(type);
    if (!set) {
      set = new Set();
      this._handlers.set(type, set);
    }
    set.add(handler);
    return () => this.off(type, handler);
  }

  /**
   * Subscribe once.
   * @param {string} type
   * @param {Handler} handler
   * @returns {() => void}
   */
  once(type, handler) {
    const off = this.on(type, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  /**
   * Unsubscribe.
   * @param {string} type
   * @param {Handler} handler
   */
  off(type, handler) {
    const set = this._handlers.get(type);
    if (set) set.delete(handler);
  }

  /**
   * Emit an event. Handler errors are isolated so one bad listener
   * cannot break the localization pipeline.
   * @param {string} type
   * @param {any} [payload]
   */
  emit(type, payload) {
    const set = this._handlers.get(type);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[l10n] listener for "${type}" threw:`, err);
      }
    }
  }

  /** Remove all handlers (test/teardown helper). */
  clear() {
    this._handlers.clear();
  }
}
