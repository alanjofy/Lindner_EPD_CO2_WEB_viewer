// platform/services/comparison.js
// Extracted from boden/wall/ceiling/stutzen/clean-room's own competitor-
// comparison widget (the "cmp*"-prefixed functions). Only the pieces
// confirmed byte-identical AND stateless are here.
//
// cmpResetExpansion()/cmpGridMode() are also byte-identical across all 5
// but read/write each module's own cmpState global directly (zero-arg
// calls) - extracting them would require a cmpState parameter and
// touching every call site for a 4-line function, not worth the risk.
// Left in place, module-local.
//
// cmpGetScenarios/cmpValueLines/cmp*Tile/cmpRenderResults are genuinely
// different per module (boden shows a scenario emoji the others don't;
// empty-state handling and i18n-attribute completeness differ across all
// 5) - not included here, and not merged.

/**
 * EN15804 impact column name for a given scenario position.
 * Position 1 uses the base column name; positions 2/3 use the "/1"/"/2"
 * suffixed columns (matches impacts.csv's authoring convention).
 * @param {string} base e.g. "A1-A3", "C1", "(A1-C4)"
 * @param {number} id 1 | 2 | 3
 * @returns {string}
 */
export function cmpImpactCol(base, id) {
  return id === 1 ? base : `${base}/${id - 1}`;
}

/**
 * Repopulate a <select>'s options in place.
 * @param {HTMLSelectElement} sel
 * @param {string[]} items
 * @param {string} placeholder
 * @param {boolean} enabled
 */
export function cmpSetOpts(sel, items, placeholder, enabled) {
  sel.innerHTML = "";
  const blank = document.createElement("option");
  blank.value = "";
  blank.textContent = placeholder;
  sel.appendChild(blank);
  items.forEach((item) => {
    const o = document.createElement("option");
    o.value = o.textContent = item;
    sel.appendChild(o);
  });
  sel.disabled = !enabled;
}
