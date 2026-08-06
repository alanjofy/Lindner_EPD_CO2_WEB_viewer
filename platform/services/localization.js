// platform/services/localization.js
// Extracted from boden/wall/stutzen/competitor_script's own hand-rolled
// "translate with fallback + track dynamic text nodes" bridge, confirmed
// byte-identical across those 4 modules. This sits on TOP of the existing
// Localization Platform (platform/localization/*) - it does not
// reimplement L10n, DomBinder, boot(), or CO2Lang.activeLang(), all of
// which already exist and are already shared.
//
// ceiling/clean-room's tL() (interpolates the fallback string too) and
// other's tL() (same name, no fallback interpolation) are genuinely
// different behavior, not duplicates of this - not included here.
// raised-floor-system's inline tKey()/applyL10n() (no vars support) is
// also different and not included.

/**
 * @typedef {Object} L10nBridge
 * @property {(key: string, fallback: string) => string} tKey
 * @property {(key: string, vars: Record<string, unknown> | null, fallback: string) => string} tVars
 * @property {(el: Element | null, key: string, vars: Record<string, unknown> | null, fallback: string) => void} setDynText
 * @property {() => void} refreshDynamicText
 * @property {(el?: Element | Document) => void} applyL10n
 */

/**
 * @returns {L10nBridge}
 */
export function createL10nBridge() {
  const dynTextEls = new Set();

  function l10n() {
    return (typeof window !== "undefined" && window.L10n) || null;
  }

  function tKey(key, fallback) {
    const r = l10n();
    return (r && r.has(key)) ? r.t(key) : fallback;
  }

  function tVars(key, vars, fallback) {
    const r = l10n();
    return (r && r.has(key)) ? r.t(key, vars) : fallback;
  }

  function setDynText(el, key, vars, fallback) {
    if (!el) return;
    el.__l10nKey = key;
    el.__l10nVars = vars || null;
    el.__l10nFallback = fallback;
    dynTextEls.add(el);
    el.textContent = tVars(key, vars, fallback);
  }

  function refreshDynamicText() {
    dynTextEls.forEach((el) => {
      if (typeof document !== "undefined" && document.contains(el)) {
        el.textContent = tVars(el.__l10nKey, el.__l10nVars, el.__l10nFallback);
      } else {
        dynTextEls.delete(el);
      }
    });
  }

  function applyL10n(el) {
    const f = (typeof window !== "undefined") && window.__l10nApply;
    if (f) f(el || document);
  }

  return { tKey, tVars, setDynText, refreshDynamicText, applyL10n };
}

/**
 * The index.html-side wiring block, confirmed byte-identical (structurally)
 * across boden/wall/stutzen/competitor_index/raised-floor-system: expose
 * window.__l10nApply, re-run the module's window.__<id>OnLangChange hook on
 * every language change, apply any dynamic content that rendered before
 * boot resolved, then run the hook once immediately.
 *
 * @param {import("../localization/core.js").LocalizationRuntime} L10n
 * @param {import("../localization/dom-binder.js").DomBinder} binder
 * @param {string} moduleId e.g. "boden" - matches window.__<moduleId>OnLangChange
 */
export function wireDynamicReload(L10n, binder, moduleId) {
  const hookName = `__${moduleId}OnLangChange`;
  window.__l10nApply = (el) => binder.apply(el || document);
  L10n.on("change", () => { if (window[hookName]) window[hookName](); });
  binder.apply(document);
  if (window[hookName]) window[hookName]();
}
