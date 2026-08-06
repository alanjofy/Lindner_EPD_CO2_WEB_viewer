// platform/services/numeric.js
// Extracted verbatim (logic-identical) from boden/wall/ceiling/stutzen/
// clean-room/competitor/other/raised-floor-system's own toNumber/sumValues.
// formatMetric is intentionally NOT included here: its precision rules
// differ genuinely across modules (boden's 5-tier ladder vs ceiling/wall/
// clean-room's different 5-tier ladder vs competitor/other's 2-tier
// exponential-notation vs stutzen/raised-floor-system's flat toFixed(2)) -
// unifying it would silently change displayed number precision.

/**
 * @param {unknown} value
 * @returns {number | null}
 */
export function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * @param {unknown[]} values
 * @returns {number | null}
 */
export function sumValues(values) {
  const numbers = values
    .map((value) => (typeof value === "number" ? value : toNumber(value)))
    .filter((value) => value !== null);
  if (!numbers.length) return null;
  return numbers.reduce((sum, value) => sum + value, 0);
}
