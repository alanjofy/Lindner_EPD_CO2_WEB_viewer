// Floor Engine — pure CSV-column lookup, extracted verbatim from boden/script.js.
// No behavior change: same header canonicalization, same scenario-column resolution
// convention (scenario 1 -> base column, scenario N -> "base/N-1"). Classic script
// (no import/export); attaches to window so both boden/script.js and any external
// consumer (e.g. the Raised Floor System combination page) can call it directly.
(function (window) {
  function normalizeText(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .replace(/\u00A0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function canonicalHeader(value) {
    return normalizeText(value).toLowerCase().replace(/\s+/g, "");
  }

  function field(record, key) {
    return record?.[canonicalHeader(key)] ?? "";
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function impactColumnForScenario(base, scenarioId) {
    if (scenarioId === 1) return base;
    return `${base}/${scenarioId - 1}`;
  }

  // FloorEngine is data-driven, not dataset-specific: A1-A3/A4/A5 have no
  // per-scenario column in any known impacts.csv (headers "A1-A3"/"A4"/"A5",
  // never "/1"/"/2") and are always fixed. C1, C2, C3, C4 and D are declared
  // scenario-dependent because at least one real product needs them to vary
  // (e.g. boden's LOOP/Floor-and-more have genuinely different C1 per
  // scenario) — do not move C1 to FIXED_KEYS without re-checking every
  // consumer's impacts.csv for counter-examples first.
  //
  // CSV authoring rule: if a scenario-dependent module doesn't actually
  // change for a given product, the CSV must explicitly repeat the base
  // value in that scenario's column (e.g. C1/1 = same number as C1) rather
  // than leaving it blank. Blank means "no data", not "same as base" —
  // impactColumnForScenario() has no implicit fallback, so a blank cell
  // resolves to null.
  const FIXED_KEYS = ["A1-A3", "A4", "A5"];
  const SCENARIO_KEYS = ["C1", "C2", "C3", "C4", "D"];

  function getImpact(impactRow, scenarioId) {
    const out = {};
    FIXED_KEYS.forEach((key) => {
      out[key] = toNumber(field(impactRow, key));
    });
    SCENARIO_KEYS.forEach((key) => {
      out[key] = toNumber(field(impactRow, impactColumnForScenario(key, scenarioId)));
    });
    out["A1-C4"] = toNumber(field(impactRow, impactColumnForScenario("(A1-C4)", scenarioId)));
    return out;
  }

  window.FloorEngine = { getImpact, toNumber, field, canonicalHeader, impactColumnForScenario };
})(window);
