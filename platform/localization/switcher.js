// platform/localization/switcher.js
// Accessible language-switcher widget. Renders one toggle button per supported
// language, wired to runtime.setLang(). Reflects the active language and stays
// in sync via the "change"/"ready" events.
//
// Accessibility: native <button>s (keyboard/focus for free), role="group" with
// aria-label, aria-pressed on the active button. Styling is left to the host
// via the class hooks below (no CSS shipped -> no visual footprint by default).
//
// Stage 2: switching only. Inert until a page imports it and mounts the element.

/**
 * @param {import("./core.js").LocalizationRuntime} runtime
 * @param {object} [opts]
 * @param {Document} [opts.doc]
 * @param {Record<string,string>} [opts.labels] e.g. { de:"DE", en:"EN" }
 * @param {string} [opts.ariaLabel]
 * @returns {{ el: Element, sync: () => void, buttons: Record<string,Element>, destroy: () => void }}
 */
export function createSwitcher(runtime, opts = {}) {
  const doc = opts.doc || (typeof document !== "undefined" ? document : null);
  if (!doc) throw new Error("[l10n] createSwitcher requires a document");

  const labels = opts.labels || {};
  const container = doc.createElement("div");
  container.className = "l10n-switcher";
  container.setAttribute("role", "group");
  container.setAttribute("aria-label", opts.ariaLabel || "Language selection");

  /** @type {Record<string,Element>} */
  const buttons = {};

  for (const code of runtime.supported) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "l10n-lang-btn";
    btn.dataset.lang = code;
    btn.textContent = labels[code] || code.toUpperCase();
    btn.setAttribute("lang", code);
    btn.addEventListener("click", () => runtime.setLang(code));
    container.appendChild(btn);
    buttons[code] = btn;
  }

  const sync = () => {
    const cur = runtime.lang;
    for (const [code, btn] of Object.entries(buttons)) {
      const active = code === cur;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  };

  sync();
  const offChange = runtime.on("change", sync);
  const offReady = runtime.on("ready", sync);

  const destroy = () => {
    offChange();
    offReady();
    if (container.parentNode) container.parentNode.removeChild(container);
  };

  return { el: container, sync, buttons, destroy };
}
