// platform/core/context.js
// Uniform fields confirmed byte-identical across boden/wall/stutzen/
// competitor's own `state` objects. Raw per-module CSV data stays
// module-private and is never hoisted here.

/**
 * @typedef {Object} PlatformContext
 * @property {"light"|"dark"} theme
 * @property {string[]} selectedScenarios
 * @property {boolean} expandedProductStage
 * @property {boolean} expandedConstruction
 * @property {boolean} expandedEndOfLife
 * @property {boolean} expandedBenefits
 */

/** @returns {PlatformContext} */
export function createContext() {
  return {
    theme: "light",
    selectedScenarios: [],
    expandedProductStage: false,
    expandedConstruction: false,
    expandedEndOfLife: false,
    expandedBenefits: false,
  };
}
