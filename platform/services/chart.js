// platform/services/chart.js
// Extracted from boden/wall/ceiling/stutzen/clean-room/other/competitor/
// raised-floor-system's own custom CSS bar-chart engine (no Chart.js/
// canvas anywhere in this codebase). Only pieces confirmed byte-identical
// AND free of per-module rendering divergence are here.
//
// buildModuleChartGroups/createModuleChartGroup/createModuleChartBar are
// NOT included: diffed all 8 pairwise (whitespace-normalized) and no two
// buildModuleChartGroups bodies match - different product categories have
// different applicable EN15804 modules, a real domain difference, not
// duplication. createModuleChartBar also diverges: boden supports a
// percent-mode display and an always-visible value-label wall's version
// doesn't have, plus a genuine value===0 edge-case difference in the CSS
// `bottom` calculation. Forcing either onto the other would change output.

/**
 * Fixed 3-slot scenario color palette. Byte-identical across boden/wall/
 * stutzen/other/raised-floor-system (ceiling/clean-room also declare this
 * but never actually read it - their own getLegendDotStyle hardcodes 2
 * colors directly instead, matching their 2-scenario-max data model).
 */
export const SCENARIO_COLORS = [
  { solid: "#044459", grad: "linear-gradient(180deg, #044459, #1A8FA8)" },
  { solid: "#E40428", grad: "linear-gradient(180deg, #AE0C1E, #E40428)" },
  { solid: "#23B9D6", grad: "linear-gradient(180deg, #1A8FA8, #23B9D6)" },
];

/**
 * Axis scaling for the module bar chart: padded positive/negative maxima
 * and the zero-line position as a percentage of the plot height.
 * @param {{bars: {value: number|null}[]}[]} groups
 * @returns {{maxPositive:number, maxNegative:number, positiveZone:number, negativeZone:number, zeroBottom:number}}
 */
export function getChartScale(groups) {
  const values = groups.flatMap((group) => group.bars.map((bar) => bar.value)).filter((value) => value !== null);
  const positives = values.filter((value) => value > 0);
  const negatives = values.filter((value) => value < 0).map((value) => Math.abs(value));
  const rawMaxPositive = positives.length ? Math.max(...positives) : 0;
  const rawMaxNegative = negatives.length ? Math.max(...negatives) : 0;
  const paddingFactor = 1.08;
  const maxPositive = rawMaxPositive * paddingFactor;
  const maxNegative = rawMaxNegative * paddingFactor;
  if (rawMaxPositive === 0 && rawMaxNegative === 0) {
    return { maxPositive: 1, maxNegative: 0, positiveZone: 100, negativeZone: 0, zeroBottom: 0 };
  }
  if (rawMaxNegative === 0) {
    return { maxPositive: maxPositive || 1, maxNegative: 0, positiveZone: 100, negativeZone: 0, zeroBottom: 0 };
  }
  if (rawMaxPositive === 0) {
    return { maxPositive: 0, maxNegative: maxNegative || 1, positiveZone: 0, negativeZone: 100, zeroBottom: 100 };
  }
  const total = maxPositive + maxNegative;
  const positiveZone = (maxPositive / total) * 100;
  const negativeZone = (maxNegative / total) * 100;
  return { maxPositive, maxNegative, positiveZone, negativeZone, zeroBottom: negativeZone };
}

/**
 * CSS background for a legend dot, by scenario position (0-based).
 * Matches CSS series-0/series-1/series-2 (steel/red/cyan).
 * @param {number} index
 * @returns {string}
 */
export function getLegendDotStyle(index) {
  return `background: ${(SCENARIO_COLORS[index] || SCENARIO_COLORS[0]).grad};`;
}

/**
 * @param {{name: string}[]} selectedScenarios
 * @returns {string}
 */
export function renderModuleChartLegend(selectedScenarios) {
  if (!selectedScenarios.length) return "";
  return `
    <div class="module-chart-legend">
      ${selectedScenarios.map((scenario, index) => `
        <div class="module-legend-chip">
          <span class="module-legend-dot" style="${getLegendDotStyle(index)}"></span>
          <span>${escapeHtml(scenario.name)}</span>
        </div>`).join("")}
    </div>`;
}
