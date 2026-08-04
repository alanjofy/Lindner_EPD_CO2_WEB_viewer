// Competitor Engine — data layer for Competitor mode, separate from the
// Lindner Combination Engine (SYSTEM_COMPONENTS / combineImpacts in
// script.js, and window.FloorEngine / window.PedestalEngine) which this
// file does not modify or depend on structurally.
//
// competitor/floor_comparison_impacts.csv uses the identical column
// convention as boden/impacts.csv for BOTH the "Floor Panels" and
// "Floor Pedestals" divisions (A1-A3/A4/A5 fixed, C1-C4/D/(A1-C4)
// scenario-suffixed as base, base/1, base/2). window.FloorEngine's
// getImpact() is already a generic reader of that convention — nothing
// about it is Lindner-specific — so this engine reuses it verbatim
// instead of re-implementing the same column lookup for competitor rows.
(function (window) {
  function getImpact(row, scenarioId) {
    return window.FloorEngine.getImpact(row, scenarioId);
  }

  window.CompetitorEngine = { getImpact };
})(window);
