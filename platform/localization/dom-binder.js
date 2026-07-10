// platform/localization/dom-binder.js
// Declarative binding between the runtime and static DOM.
// Sweeps annotated elements and fills them from t(). Re-applies on every
// language change so switching is instant and reload-free.
//
// Supported annotations:
//   <el data-i18n="key">                       -> textContent
//   <el data-i18n-attr="placeholder:key; title:key2"> -> attributes (tooltips etc.)
//   <el data-i18n-html="key">                   -> innerHTML (rich/whitelisted text)
//
// Stage 2: switching mechanism only. It is INERT until a page (a) imports it
// and (b) annotates elements. No existing markup is annotated, so no UI changes.

/**
 * @param {string} spec e.g. "placeholder:form.name; title:form.hint"
 * @returns {[string,string][]}
 */
function parseAttrSpec(spec) {
  return String(spec)
    .split(";")
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const i = pair.indexOf(":");
      return i === -1 ? null : [pair.slice(0, i).trim(), pair.slice(i + 1).trim()];
    })
    .filter(Boolean);
}

export class DomBinder {
  /**
   * @param {import("./core.js").LocalizationRuntime} runtime
   * @param {object} [opts]
   * @param {Document|Element} [opts.doc] scope root (default: document)
   */
  constructor(runtime, opts = {}) {
    this.rt = runtime;
    this.doc = opts.doc || (typeof document !== "undefined" ? document : null);
    this._off = null;
  }

  /**
   * Apply translations to a subtree. Safe to call repeatedly.
   * @param {Document|Element} [root]
   */
  apply(root = this.doc) {
    if (!root || typeof root.querySelectorAll !== "function") return;

    root.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = this.rt.t(key);
    });

    root.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      for (const [attr, key] of parseAttrSpec(el.getAttribute("data-i18n-attr"))) {
        el.setAttribute(attr, this.rt.t(key));
      }
    });

    root.querySelectorAll("[data-i18n-html]").forEach((el) => {
      const key = el.getAttribute("data-i18n-html");
      if (key) el.innerHTML = this.rt.t(key);
    });
  }

  /**
   * Apply now and re-apply on every "ready"/"change". Returns an unbind fn.
   * @returns {() => void}
   */
  bind() {
    this.apply();
    const handler = () => this.apply();
    const offReady = this.rt.on("ready", handler);
    const offChange = this.rt.on("change", handler);
    this._off = () => {
      offReady();
      offChange();
    };
    return this._off;
  }

  /** Stop re-applying on language changes. */
  unbind() {
    if (this._off) this._off();
    this._off = null;
  }
}
